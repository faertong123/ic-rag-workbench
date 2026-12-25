# Contributing to IC-RAG Workbench

Thank you for your interest in improving **IC-RAG Workbench**!

## Development Setup

1. **Python Backend (Local Mode)**
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m pytest -v
   ```
2. **Frontend (React 18 + Vite)**
   ```powershell
   npm --prefix frontend install
   npm --prefix frontend run build
   ```
3. **Cloudflare Worker (Cloud BYOK Mode)**
   ```powershell
   npm --prefix worker install
   npm --prefix worker run sync-data
   npm --prefix worker run typecheck
   npm --prefix worker test
   ```

## Guidelines

- **Never commit secrets or personal domains**: keep `.env`, `data/runtime_config.json`, and `worker/wrangler.domain.jsonc` local only.
- **Keep Local & Cloud parity**: when changing retrieval scoring, refusal markers, prompt rules, or thinking-level mapping, update both `backend/` and `worker/src/` and add unit tests for each.
- **Preserve theme & font preferences**: keep the Telegram-style pure-CSS circular view transition intact and verify both dark and light themes on desktop and mobile widths.
- **License**: by submitting a contribution, you agree that it is licensed under the repository's **MITNC-1.0** license (`LICENSE`).
