# Security Policy

## API Key & Privacy Model

- **Local Mode (`backend/`)**: API keys are stored only in `data/runtime_config.json` (gitignored) and masked in `/api/config` responses.
- **Cloud BYOK Mode (`worker/`)**: The Worker is strictly stateless and stores **zero** API keys, conversation logs, or uploaded documents on the server. All visitor credentials, cached model lists, and uploaded `.md`/`.txt` files remain exclusively in the visitor's browser `localStorage`.
- **SSRF Protection**: The Cloudflare Worker proxy rejects non-HTTPS URLs, embedded credentials, `localhost`, `*.local`, `*.internal`, loopback, private, link-local, CGNAT, and multicast IP ranges before issuing upstream `fetch()` requests.

## Reporting a Vulnerability

Please do **not** open a public issue containing real API keys, tokens, or exploitable details.

Instead, please report security issues privately via GitHub Security Advisories (`Security` → `Report a vulnerability`) with:
1. A concise description of the issue and affected component (`backend/`, `worker/`, or `frontend/`).
2. Minimal reproduction steps (using placeholder keys only).
3. Potential impact and suggested fix (if known).
