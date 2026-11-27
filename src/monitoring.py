"""Evidently monitoring: data/prediction drift + data-quality report over the live interaction log.

reference = older traffic (or logs/reference.jsonl if you pinned one), current = most recent traffic.
CLI:  python -m src.monitoring            (writes logs/evidently/report.html + drift.json, logs to MLflow)
API:  GET /api/monitoring/drift   GET /monitoring/report
"""
import json, time
import pandas as pd
from . import config as C

OUT = C.LOG_DIR / "evidently"
NUM = ["latency_ms", "retrieval_ms", "top_score", "tokens", "q_words", "answer_words", "n_sources"]
CAT = ["answered", "model", "pii", "followup"]
MIN_ROWS = 20


def load_df(path=None) -> pd.DataFrame:
    p = path or C.LOG_DIR / "interactions.jsonl"
    if not p.exists():
        return pd.DataFrame()
    rows = [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()]
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    pages = df["pages"] if "pages" in df else pd.Series([None] * len(df))
    backfill = {"q_words": df["q"].fillna("").str.split().str.len(), "answer_words": 0,
                "n_sources": pages.map(lambda x: len(x) if isinstance(x, list) else 0),
                "followup": False, "tokens": 0, "pii": False}
    for c, default in backfill.items():
        df[c] = default if c not in df else df[c].fillna(default if not isinstance(default, pd.Series) else 0)
    for c in CAT:
        df[c] = df[c].astype(str)
    return df.sort_values("ts").reset_index(drop=True)


def split(df: pd.DataFrame, window: int = 100):
    ref_path = C.LOG_DIR / "reference.jsonl"
    if ref_path.exists():
        return load_df(ref_path), df.tail(window)
    half = max(len(df) // 2, 1)
    return df.iloc[:half], df.iloc[half:].tail(window)


def build_report(window: int = 100) -> dict:
    from evidently import Report, Dataset, DataDefinition
    from evidently.presets import DataDriftPreset, DataSummaryPreset
    df = load_df()
    if len(df) < 2 * MIN_ROWS:
        return {"status": "insufficient_data", "rows": len(df), "needed": 2 * MIN_ROWS}
    ref, cur = split(df, window)
    dd = DataDefinition(numerical_columns=NUM, categorical_columns=CAT, text_columns=["q"])
    mk = lambda d: Dataset.from_pandas(d[NUM + CAT + ["q"]], data_definition=dd)
    snap = Report([DataDriftPreset(), DataSummaryPreset()]).run(mk(cur), mk(ref))
    OUT.mkdir(parents=True, exist_ok=True)
    snap.save_html(str(OUT / "report.html"))
    raw = snap.dict()
    drift = _summarise(raw, len(ref), len(cur))
    (OUT / "drift.json").write_text(json.dumps(drift, indent=2), encoding="utf-8")
    _to_mlflow(drift)
    return drift


def _summarise(raw: dict, n_ref: int, n_cur: int) -> dict:
    out = {"status": "ok", "ts": time.time(), "reference_rows": n_ref, "current_rows": n_cur,
           "drifted_columns": None, "drift_share": None, "columns": {}}
    for m in raw.get("metrics", []):
        name, val = str(m.get("metric_name", m.get("metric_id", ""))), m.get("value")
        if name.startswith("DriftedColumnsCount") and isinstance(val, dict):
            out["drifted_columns"], out["drift_share"] = val.get("count"), val.get("share")
        elif name.startswith("ValueDrift") and isinstance(val, (int, float)):
            col = (m.get("config") or {}).get("column", name)
            thr = (m.get("config") or {}).get("threshold")
            out["columns"][col] = {"score": round(float(val), 4), "threshold": thr,
                                   "drifted": bool(thr is not None and _is_drift(name, float(val), thr))}
    out["alert"] = bool(out["drift_share"] and out["drift_share"] >= 0.5)
    return out


def _is_drift(name, score, thr):  # p-value tests drift when score < thr; distance tests when score > thr
    return score < thr if "p_value" in name or "p-value" in name else score > thr


def _to_mlflow(d: dict):
    try:
        from .observability import _mlflow
        ml = _mlflow()
        with ml.start_run(run_name="monitoring", tags={"kind": "evidently_drift"}):
            if d.get("drift_share") is not None:
                ml.log_metrics({"drift_share": d["drift_share"], "drifted_columns": d["drifted_columns"] or 0})
            ml.log_artifact(str(OUT / "report.html"))
    except Exception:
        pass


def pin_reference():
    """Freeze current log as the reference baseline for future drift checks."""
    src = C.LOG_DIR / "interactions.jsonl"
    (C.LOG_DIR / "reference.jsonl").write_text(src.read_text(encoding="utf-8"), encoding="utf-8")


if __name__ == "__main__":
    import sys
    if "--pin" in sys.argv:
        pin_reference(); print("reference pinned")
    else:
        print(json.dumps(build_report(), indent=2))
