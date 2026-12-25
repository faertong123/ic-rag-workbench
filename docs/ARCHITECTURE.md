# Architecture Deep Dive

IC-RAG Workbench is designed as a **dual-runtime, single-frontend** RAG workbench: the exact same React UI runs seamlessly against either a local Python FastAPI backend (`backend/`) or a stateless Cloudflare Worker (`worker/`).

```mermaid
flowchart LR
  UI["React 18 + Vite UI<br/>(Desktop + Mobile Drawers)"] -->|GET /api/health| Mode{Runtime Mode}
  Mode -->|mode: local| Py["FastAPI Backend<br/>(jieba + pypdf + httpx)"]
  Mode -->|mode: cloud_byok| CF["Cloudflare Worker (TS)<br/>(Intl.Segmenter + gcp:us-west1)"]
  Py --> KB["data/knowledge_base/<br/>(.md / .txt / .pdf)"]
  CF --> Bundled["Bundled KB + Browser localStorage<br/>(.md / .txt BYOK)"]
  Py --> LLM["Gemini Native / Vendor APIs /<br/>OpenAI Compatible / Local Ollama"]
  CF -->|"HTTPS + SSRF Guard"| CloudLLM["Gemini Native / Vendor APIs /<br/>OpenAI Compatible"]
```

---

## 1. Hybrid Retrieval Scoring

Both `backend/rag/retriever.py` and `worker/src/rag/retriever.ts` implement the same calibrated `[0, 1]` hybrid score without requiring a vector database:

$$\text{score} = \min\big(1.0,\; 0.45 \cdot \text{BM25}_{\text{norm}} + 0.35 \cdot \cos_{\text{char } 2/3\text{-gram}} + 0.20 \cdot \text{coverage}\big)$$

- **Tokenization**:
  - Local Python uses `jieba.cut_for_search` seeded with a custom IC/optoelectronics domain dictionary (`IC_DOMAIN_WORDS`, 100+ terms).
  - Cloud Worker uses V8's built-in `Intl.Segmenter("zh-CN", { granularity: "word" })` reinforced with explicit `IC_DOMAIN_WORDS` matching.
- **Normalization**: `BM25_norm = bm25 / (bm25 + 4.0)` with Okapi parameters `k1 = 1.5`, `b = 0.75`, and a `1.25×` section-heading match bonus.
- **Accidental Single-Token Overlap Damping**: Long out-of-domain queries that share only a single generic token (e.g., `"电子"` or `"预测"`) with near-zero character similarity (`char_sim < 0.08`) are capped at `≤ 0.14`, cleanly dropping below the default `0.18` refusal threshold.

---

## 2. Dual-Layer Refusal Protection

1. **Layer 1 — Pre-LLM Retrieval Gate**: When `top_score < min_score` (default `0.18`), the backend immediately returns a structured refusal explanation (`refusal_reason: "retrieval_below_threshold"`, `llm_called: false`). Zero tokens are consumed, and out-of-domain demos work even without configuring an API key.
2. **Layer 2 — Grounded Prompt & Post-LLM Check**: Retrieved chunks are labeled `[来源 1]…[来源 K]`. The System Prompt mandates citing `[来源 X]` inline and starting with `【资料未涵盖，无法作答】` whenever evidence is insufficient. Post-processing detects refusal markers and extracts validated citation indices.

---

## 3. Thinking Level Protocol Mapping

Each provider stores its own `thinking_level` (`""` = `Auto`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`):

| Tier | Gemini 3 / 4 / Helium / Neon | Gemini 2.5 Flash / Pro | OpenAI-Compatible |
| --- | --- | --- | --- |
| `Auto` (`""`) | Omit `thinkingConfig` | Omit `thinkingConfig` | Omit `reasoning_effort` |
| `Minimal` | `thinkingLevel: "minimal"` | `thinkingBudget: 0` (Pro: `128`) | `reasoning_effort: "minimal"` |
| `Low` | `thinkingLevel: "low"` | `thinkingBudget: 1024` | `reasoning_effort: "low"` |
| `Medium` | `thinkingLevel: "medium"` | `thinkingBudget: 4096` | `reasoning_effort: "medium"` |
| `High` | `thinkingLevel: "high"` | `thinkingBudget: 8192` | `reasoning_effort: "high"` |
| `XHigh` | `thinkingLevel: "xhigh"` | `thinkingBudget: 16384` | `reasoning_effort: "xhigh"` |

Because Gemini thinking tokens share `maxOutputTokens`, both runtimes enforce dynamic output floors: `4096` (default–medium), `8192` (`high`), and `16384` (`xhigh`).

---

## 4. Cloud BYOK & Security Design

- **Zero Server-Side Secrets**: In `cloud_byok` mode, `frontend/src/cloudByok.ts` keeps API keys, fetched model caches, and custom `.md`/`.txt` documents in browser `localStorage` only.
- **Explicit Placement (`gcp:us-west1`)**: `worker/wrangler.jsonc` targets US West for Worker execution so Gemini API calls do not exit from unsupported edge regions while static assets stay globally cached.
- **SSRF Guard (`worker/src/config.ts`)**: Validates every upstream URL before `fetch()`: enforces `https:`, forbids embedded credentials, and rejects `localhost`, `*.local`, `*.internal`, loopback, RFC1918, link-local, CGNAT, multicast, and mapped IPv6 addresses.
