# CHRIST Student Helpdesk (RAG + LLMOps)

A chatbot that answers student questions from the **CHRIST Student Handbook 2026-27** and cites the pages it used. It is built to run on a laptop CPU with small local language models, with an LLMOps workflow around them: experiment tracking, evaluation, drift monitoring and user feedback.

## Features

- **Cited answers:** each answer lists the handbook sections and pages it was given.
- **Hybrid search:** meaning-based search (MiniLM + Chroma) combined with keyword search (BM25).
- **Choice of model:** switch between three local models in the sidebar. Cloud models are optional and off by default.
- **Follow-up questions:** "on what date" is read together with the previous question.
- **Guardrails:** blocks common prompt-injection phrases, redacts personal data, handles small talk, and says so when the handbook has no answer.
- **Model Comparison page:** scores, speed and token use, plus every model's answer to each benchmark question.
- **Monitoring:** Evidently drift and data-quality reports, MLflow tracking and thumbs up/down feedback.

## How it works

```
Handbook PDF ─► ingest (PyMuPDF: clean, tag section and page, chunk 900/150 chars) ─► Chroma index

Question ─► guardrails ─► follow-up resolution ─► hybrid search (dense + BM25, rank fusion)
         ─► relevance threshold ─► language model ─► answer + sources
         ─► logs (JSONL, MLflow) ─► feedback and Evidently monitoring
```

## Quick start

You need Python 3.11 and the handbook PDF, which is **not included** in this repository.

```bash
pip install -r requirements.txt
pip install llama-cpp-python          # needed for the local models

# Place the PDF at data/handbook_20260724011902.pdf (or set PDF_PATH)
python -m src.ingest                  # build the search index
bash download_models.sh               # optional: about 2.4 GB, resumable (use Git Bash on Windows)

python -m uvicorn src.server:app --port 8000
```

Open <http://localhost:8000>. The first start can take a minute while the embedding model loads.

On Windows, `.\run.ps1` builds the index if it is missing and then starts the server.

Optional chat avatars go in `web/photo.png` (user) and `web/photo2.png` (bot). The interface hides them if they are missing.

## How answers are generated

| Setup | What writes the answer |
|---|---|
| Local models downloaded (default) | The model selected in the sidebar |
| No local models, cloud disabled | Extractive mode: quotes the most relevant handbook sentences |
| `ENABLE_CLOUD=1` and `GROQ_API_KEY` | Groq is added to the model list |
| `ENABLE_CLOUD=1`, request without a model | The provider set by `LLM_PROVIDER` (Groq, Gemini or OpenAI-compatible) |

If a model fails to load or a cloud call fails, the app falls back to extractive mode and labels the answer `extractive(fallback:…)`.

| Local model | Download size |
|---|---|
| Qwen2.5 0.5B | 491 MB |
| Llama 3.2 1B | 808 MB |
| Qwen2.5 1.5B | 1117 MB |

All three are 4-bit quantised (GGUF) and run through llama.cpp.

## Configuration

Copy `.env.example` to `.env` to change settings. `.env` is ignored by git; never commit it.

| Variable | Default | Purpose |
|---|---|---|
| `PDF_PATH` | `data/handbook_20260724011902.pdf` | Source document |
| `EMBED_MODEL` | `sentence-transformers/all-MiniLM-L6-v2` | Embedding model |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | `900` / `150` | Chunking, in characters |
| `TOP_K` / `CANDIDATES` | `5` / `20` | Passages returned / candidates per search method |
| `MIN_SCORE` | `0.22` | Below this similarity the bot answers "not found" |
| `LOCAL_TOP_K` | `3` | Passages given to a local model |
| `LOCAL_CTX` / `LOCAL_MAX_TOKENS` | `3072` / `300` | Local model context and answer limits |
| `ENABLE_CLOUD` | unset | Set to `1` to allow cloud models |
| `MLFLOW_TRACKING_URI` | `sqlite:///mlflow.db` | Where runs are recorded |

After changing the PDF, embedding model or chunking, run `python -m src.ingest` again and re-run the evaluation. The prompt and its version (`PROMPT_VERSION`) are in `src/config.py`.

## Model benchmark

20 handbook questions and 3 trick questions whose answers are not in the handbook. Every model gets the same retrieved passages and prompt (v1.2). Run on one laptop CPU on 2026-11-18.

| Metric | Qwen2.5 0.5B | Llama 3.2 1B | Qwen2.5 1.5B |
|---|---|---|---|
| Fact accuracy | **95%** | 85% | **95%** |
| Faithfulness to the handbook | 97% | 92% | **100%** |
| Cites a source | 5% | **80%** | 40% |
| Correctly declines trick questions | 67% | **100%** | **100%** |
| Answers with invented numbers (lower is better) | 5% | 25% | **0%** |
| Average time per answer | **1.6 s** | 5.1 s | 3.6 s |
| Overall score | 66% | **89%** | 84% |

**Reading the results:** Llama 3.2 1B leads the overall score mainly because it cites sources more often. The score averages fact accuracy, faithfulness, citation rate and correct declines, and ignores invented numbers, where Qwen2.5 1.5B does best. The test set is small (one answerable question is worth 5 points), so treat small gaps as noise.

```bash
python -m eval.compare_models                  # all downloaded models
python -m eval.compare_models qwen2.5-1.5b     # one model; results are merged
```

## Evaluation and tests

```bash
python -m pytest -q tests      # unit and smoke tests (needs the index)
python -m eval.run_eval        # retrieval gate: exits with an error if hit@5 < 0.8
```

`run_eval` reports hit@k, mean reciprocal rank, citation rate, refusal of out-of-scope questions and retrieval time. The retrieval baseline on the 20 golden questions is **hit@5 0.95, MRR 0.85**.

The evaluation also generates answers, so it is slow with local models, and its requests appear in the monitoring log.

## Monitoring

| What | How |
|---|---|
| Live counters | `GET /api/metrics`: request count, answer rate, p50/p95 latency (since the last restart) and feedback totals |
| Request log | `logs/interactions.jsonl`; feedback in `logs/feedback.jsonl` |
| Experiment tracking | `mlflow ui --backend-store-uri sqlite:///mlflow.db` |
| Drift report | `python -m src.monitoring`, or the **Monitoring (Evidently)** link in the sidebar |

The Evidently report compares recent requests with a reference window on latency, retrieval time and score, token use, question and answer length, source count, answered rate, model mix, personal-data and follow-up flags, and the question text.

- It needs at least **40 logged requests**.
- The reference is the older half of the log. To freeze a baseline, run `python -m src.monitoring --pin`, then collect new traffic before comparing.
- It raises `alert: true` when at least half of the columns have drifted.
- The report is written to `logs/evidently/report.html`, and the drift share is logged to MLflow.

## API

| Method and path | Purpose |
|---|---|
| `POST /api/chat` | `{"message": "...", "history": [], "model": "qwen2.5-1.5b"}` (`history` and `model` are optional) |
| `POST /api/feedback` | `{"id": "...", "vote": "up"}` or `"down"` |
| `GET /api/health` | Status, chunk count, embedding model, prompt version |
| `GET /api/models` | Models available to the interface |
| `GET /api/compare` | Saved benchmark results |
| `GET /api/metrics` | Live counters |
| `GET /api/monitoring/drift?window=100` | Evidently drift summary (JSON) |
| `GET /monitoring/report?refresh=true` | Evidently HTML report |

Interactive API documentation is at `/docs`.

## Project structure

```
src/
  config.py          settings, handbook sections, prompt
  ingest.py          PDF -> chunks -> Chroma
  retriever.py       hybrid search
  guardrails.py      input checks and small talk
  llm.py             local, cloud and extractive answering
  rag.py             request pipeline and follow-up handling
  observability.py   logs, MLflow, feedback
  monitoring.py      Evidently drift report
  server.py          FastAPI app
eval/                golden set, benchmark questions, metrics, results
tests/               pytest
web/                 chat interface and comparison page
```

## Docker and CI

The `Dockerfile` builds the search index into the image, so the PDF must be present when building.

> **Before building:** add a `.dockerignore` that excludes `.env`, `models/` and `logs/`. Without it, `COPY . .` puts your API keys and model files into the image.

The image does not install `llama-cpp-python`, so it cannot run local models as it stands.

GitHub Actions runs ingestion, tests and the evaluation gate on every push and pull request. It **fails until the handbook PDF is made available** to the runner.

## Known limitations

- A short new question can be mistaken for a follow-up. **New chat** clears the history.
- Small local models can answer incorrectly or leave out citations. Verify important details with the university.
- `test_grounded_answer_and_refusal` can fail when Qwen2.5 0.5B is the default model.
- `/api/health` reports the provider implied by your API keys, even when cloud models are disabled.
- There is no authentication or rate limiting. This is a prototype.
