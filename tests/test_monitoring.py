import json
import pandas as pd
from src import monitoring


def test_load_df_backfills_old_records(tmp_path):
    p = tmp_path / "i.jsonl"
    rec = {"q": "a b c", "answered": True, "model": "x", "latency_ms": 5, "retrieval_ms": 1,
           "top_score": 0.5, "pii": False, "pages": [1, 2], "ts": 1}
    p.write_text(json.dumps(rec) + "\n", encoding="utf-8")
    df = monitoring.load_df(p)
    assert df.loc[0, "q_words"] == 3 and df.loc[0, "n_sources"] == 2


def test_insufficient_data(monkeypatch):
    monkeypatch.setattr(monitoring, "load_df", lambda *a: pd.DataFrame({"x": range(5)}))
    assert monitoring.build_report()["status"] == "insufficient_data"
