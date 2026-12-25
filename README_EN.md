<div align="center">

![IC-RAG Workbench Banner](docs/assets/banner.jpg)

# IC-RAG Workbench

**Tri-Runtime Semiconductor & IC Engineering RAG Workbench (GitHub Pages Static Web + Cloudflare Workers BYOK + Local Python)**

[![Launch Web App](https://img.shields.io/badge/Launch_App-GitHub_Pages-f97316?style=flat-square&logo=githubpages&logoColor=white)](https://faertong123.github.io/ic-rag-workbench/)
[![CI](https://github.com/faertong123/ic-rag-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/faertong123/ic-rag-workbench/actions/workflows/ci.yml)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-f97316.svg)](LICENSE)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)

**[→ Launch Web App](https://faertong123.github.io/ic-rag-workbench/)** · **[简体中文](README.md)** · **[Architecture](docs/ARCHITECTURE.md)** · **[Cloudflare Deploy](docs/CLOUDFLARE_DEPLOY.md)** · **[Security](SECURITY.md)**

</div>

---

**IC-RAG Workbench** is a lightweight, vector-database-free Retrieval-Augmented Generation (RAG) workbench tailored to **Integrated Circuit Engineering** and **Semiconductor Optoelectronics**. A single React 18 UI automatically adapts to either:

- **Static Web Mode (GitHub Pages)** — Pure browser-side TypeScript engine (`staticRuntime.ts` + `static-kb.json`) requiring zero server; offline hybrid retrieval, refusal gating, 45-node knowledge graph, 30 MCQs, and 20-question eval work immediately with no API key, plus optional CORS-capable BYOK direct LLM calls.
- **Local Python Mode (`backend/`)** — FastAPI + `jieba` + `pypdf` + `httpx`, supporting `.md`/`.txt`/`.pdf` uploads and offline `Ollama`.
- **Cloud BYOK Mode (`worker/`)** — Stateless Cloudflare Workers + Static Assets in TypeScript, storing zero secrets on the server; every visitor's API keys, cached model lists, and uploaded `.md`/`.txt` notes stay strictly in their own browser `localStorage`.

---

## Highlights

- **Hybrid Retrieval (No Vector DB Required)**: `0.45 × BM25(norm) + 0.35 × char 2/3-gram cosine + 0.20 × term coverage`, with accidental single-token overlap damping for long out-of-domain queries.
- **Dual-Layer Refusal Protection**:
  1. **Pre-LLM Retrieval Gate**: Automatically refuses when `top_score < min_score` (default `0.18`), spending zero tokens (works even without an API key).
  2. **Grounded Prompt & Post-LLM Detection**: Enforces inline `[来源 X]` citations and explicit refusal markers whenever evidence is insufficient.
- **Multi-Provider Isolation & Model Caching**: Supports **Google Gemini Native**, **DeepSeek**, **Qwen**, **Zhipu GLM**, **Kimi**, **MiniMax**, **Custom OpenAI-Compatible**, and **Local Ollama** (local mode), with isolated credentials and persisted model catalogs.
- **Thinking Level Switcher**: Minimalist **`Auto / Minimal / Low / Medium / High / XHigh`** control in both Settings and the chat composer, auto-mapping Gemini 3/4 `thinkingLevel`, Gemini 2.5 `thinkingBudget`, and OpenAI `reasoning_effort`.
- **Responsive UI & Smooth Motion**: Warm Obsidian Dark + Copper-Orange theme, Telegram-style pure-CSS circular view transitions, mobile slide-over drawers for Knowledge Base and Evidence panels (auto-opening on citation taps), and `prefers-reduced-motion` support.
- **20-Question Benchmark Dashboard**: Live evaluation (18 in-domain IC questions + 2 out-of-domain refusal checks) with stop/abort control and Markdown report export.
- **v3.0 Learning Suite**:
  - **Multi-Turn Follow-ups**: Short follow-ups automatically borrow the previous topic for retrieval and include up to 6 recent turns;
  - **Interactive IC Knowledge Graph**: 45 concepts × 53 typed relations across 10 domains with search, filters, and 1-click jump to chat;
  - **Grounded Quiz & Wrong-Answer Notebook**: 30 offline MCQs (no API key needed), persistent `localStorage` wrong-answer notebook, Markdown export, plus AI live question generation;
  - **RichText v3.0**: Real **KaTeX** math rendering, fenced code blocks with copy button, Markdown tables, and `h1`–`h4`;
  - **Interactive 5-Min Presentation Deck**: Standalone zero-dependency HTML5 deck at [`docs/presentation/index.html`](docs/presentation/index.html) with speaker notes, countdown timer, and live threshold slider.

---

## Quick Start

### Local Python Mode

```powershell
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
npm --prefix frontend install
npm --prefix frontend run build
.\.venv\Scripts\python.exe run_web.py --open
```

CLI scripts:

```powershell
.\.venv\Scripts\python.exe cli_qa.py
.\.venv\Scripts\python.exe eval_10q.py
```

### Cloudflare Workers (Free Tier, BYOK)

See [docs/CLOUDFLARE_DEPLOY.md](docs/CLOUDFLARE_DEPLOY.md) for full details:

```powershell
npm --prefix worker install
npx --prefix worker wrangler login
npm --prefix worker run deploy
```

Default config sets `"placement": { "region": "gcp:us-west1" }` so Gemini API calls execute from US West while static assets stay globally served.

---

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -v
npm --prefix frontend run build
npm --prefix worker run sync-data
npm --prefix worker run typecheck
npm --prefix worker test
```

---

## License

This project is released under the **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)** (`SPDX-License-Identifier: LicenseRef-MITNC-1.0`).

Anyone except Excluded Parties defined in Section 2 of `LICENSE` (Anthropic, PBC, its affiliates, crawlers, and training/evaluation pipelines) may freely use, modify, distribute, and commercially exploit this software.
