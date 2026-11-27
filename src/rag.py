"""RAG orchestration: guardrails -> retrieval -> grounding check -> generation -> telemetry."""
import re, time
from . import config as C, guardrails, llm, observability as obs
from .retriever import Retriever

_ret = None
NOT_FOUND = ("I couldn't find that in the Student Handbook 2026-27. Could you rephrase it or add a few more details? "
             "I can help with exams, library, fees, hostels, the academic calendar, programmes and university "
             "rules. For anything else, please contact the Registrar / Dean's office / Student Welfare.")


def retriever():
    global _ret
    if _ret is None:
        _ret = Retriever()
    return _ret


def _standalone(q: str, history) -> str:
    """Resolve short/elliptical follow-ups ('on what date', 'and for PG?') into a standalone question
    by attaching the previous user question, so retrieval AND the (small) model both see the full intent."""
    prev = [h["content"] for h in (history or []) if h.get("role") == "user"]
    if not prev:
        return q
    last = prev[-1]
    short = len(q.split()) <= 8
    linked = re.match(r"(?i)(and|also|what about|how about|then|so|it|that|this|those|they)\b", q.strip())
    if short or (linked and len(q.split()) <= 12):
        return f"{last.strip().rstrip('?')} - {q.strip()}"
    return q


def answer(question: str, history=None, model=None) -> dict:
    t0 = time.time()
    ok, reply, q, pii = guardrails.check_input(question)
    if not ok:
        iid = obs.log_interaction({"q": question[:200], "answered": False, "model": "guardrail", "latency_ms": 1,
                                   "retrieval_ms": 0, "top_score": 0.0, "pii": False})
        return {"id": iid, "answer": reply, "sources": [], "model": "guardrail", "latency_ms": 1}
    sq = _standalone(q, history)
    t1 = time.time()
    chunks, best = retriever().search(sq)
    ret_ms = (time.time() - t1) * 1000
    answered, used, usage = False, "none", {}
    if best < C.MIN_SCORE or not chunks:
        text = NOT_FOUND
    else:
        text, used, usage = llm.generate(sq, chunks, history, model)
        if text and re.match(r"(?i)\s*(sorry,?\s*)?i (could not|couldn't|can't|cannot) find", text):
            text = ""  # model declined: treat as unanswered so no misleading sources are shown
        answered = bool(text)
        text = text or NOT_FOUND
    sources = [{"n": i, "section": c["section"], "page": c["page"], "score": c["score"],
                "snippet": c["text"][:240] + ("…" if len(c["text"]) > 240 else "")}
               for i, c in enumerate(chunks, 1)] if answered else []
    lat = (time.time() - t0) * 1000
    iid = obs.log_interaction({"q": q[:300], "answered": answered, "model": used, "latency_ms": round(lat),
                               "retrieval_ms": round(ret_ms), "top_score": round(best, 3), "pii": pii,
                               "tokens": usage.get("tokens", 0), "pages": [s["page"] for s in sources],
                               "q_words": len(q.split()), "answer_words": len(text.split()),
                               "n_sources": len(sources), "followup": sq != q})
    return {"id": iid, "answer": text, "sources": sources, "model": used, "latency_ms": round(lat)}
