"""Integration tests for FastAPI endpoints using isolated temp storage and mocked LLM."""

from __future__ import annotations

import shutil
from pathlib import Path

from fastapi.testclient import TestClient

from backend.api.server import create_app
from backend.config import FRONTEND_DIST_DIR, KNOWLEDGE_BASE_DIR
from backend.eval.runner import load_eval_questions
from backend.llm.client import LLMResult
from backend.rag.engine import RAGEngine


def _build_test_client(tmp_path: Path) -> TestClient:
    kb_copy = tmp_path / "kb"
    shutil.copytree(KNOWLEDGE_BASE_DIR, kb_copy)
    runtime_cfg = tmp_path / "runtime_config.json"
    app = create_app(kb_dir=kb_copy, runtime_config_path=runtime_cfg)
    return TestClient(app)


def test_health_and_config_masking(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["docs"] == 10

    saved = client.post(
        "/api/config",
        json={
            "provider": "gemini_native",
            "api_key": "TEST_SECRET_KEY_9876",
            "model": "gemini-2.5-flash",
            "proxy_url": "http://127.0.0.1:7897",
        },
    )
    assert saved.status_code == 200
    pub = saved.json()
    assert pub["has_api_key"] is True
    assert pub["api_key_masked"] == "TEST••••9876"

    # Saving again with masked key must NOT overwrite the real secret
    updated = client.post(
        "/api/config",
        json={
            "provider": "gemini_native",
            "api_key": pub["api_key_masked"],
            "top_k": 5,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["top_k"] == 5
    assert updated.json()["api_key_masked"] == "TEST••••9876"
    assert client.app.state.rag_state["config"].api_key == "TEST_SECRET_KEY_9876"


def test_docs_upload_detail_and_delete(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)
    docs = client.get("/api/docs").json()
    assert len(docs) == 10

    upload = client.post(
        "/api/docs/upload",
        files={
            "file": (
                "99_测试笔记.txt",
                "集成电路测试补充笔记：FinFET 三维鳍式晶体管结构可有效抑制短沟道效应。".encode(
                    "utf-8"
                ),
                "text/plain",
            )
        },
    )
    assert upload.status_code == 200
    assert upload.json()["filename"] == "99_测试笔记.txt"
    assert len(client.get("/api/docs").json()) == 11

    detail = client.get("/api/docs/99_测试笔记.txt")
    assert detail.status_code == 200
    assert "FinFET" in detail.json()["content"]

    deleted = client.delete("/api/docs/99_测试笔记.txt")
    assert deleted.status_code == 200
    assert deleted.json()["remaining_docs"] == 10


def test_chat_grounded_and_pre_llm_refusal(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)

    # 1. Out-of-domain should refuse BEFORE calling LLM (works even without API key)
    refusal = client.post(
        "/api/chat",
        json={"question": "今天重庆电子科技职业大学食堂最受欢迎的菜品是什么？"},
    )
    assert refusal.status_code == 200
    rdata = refusal.json()
    assert rdata["refused"] is True
    assert rdata["refusal_reason"] == "retrieval_below_threshold"
    assert rdata["llm_called"] is False

    # 2. In-domain with mocked LLM verifies citation extraction
    class FakeLLM:
        config = client.app.state.rag_state["config"]

        async def chat(self, messages):
            return LLMResult(
                content="室温下硅的禁带宽度约为 1.12 eV [来源 1]。",
                model="mock-gemini",
                provider="gemini_native",
                latency_ms=12,
            )

    client.app.state.get_engine = lambda: RAGEngine(
        retriever=client.app.state.rag_state["retriever"],
        llm_client=FakeLLM(),
    )
    resp = client.post(
        "/api/chat",
        json={"question": "室温下硅的禁带宽度是多少？"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["refused"] is False
    assert data["cited_indices"] == [1]
    assert data["llm_called"] is True


def test_eval_run_pipeline(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)
    questions = load_eval_questions()
    ans_map = {q.question: q.reference_answer + " [来源 1]" for q in questions}

    class FakeLLM:
        config = client.app.state.rag_state["config"]

        async def chat(self, messages):
            user_text = messages[-1]["content"]
            for q_text, ref_ans in ans_map.items():
                if q_text in user_text:
                    return LLMResult(
                        content=ref_ans,
                        model="mock-gemini",
                        provider="gemini_native",
                        latency_ms=10,
                    )
            return LLMResult(
                content="【资料未涵盖，无法作答】",
                model="mock-gemini",
                provider="gemini_native",
                latency_ms=10,
            )

    client.app.state.get_engine = lambda: RAGEngine(
        retriever=client.app.state.rag_state["retriever"],
        llm_client=FakeLLM(),
    )
    res = client.post("/api/eval/run")
    assert res.status_code == 200
    summary = res.json()
    assert summary["total"] == 20
    assert summary["passed"] >= 19
    assert summary["refusal_passed"] == 2
    assert summary["passed_gate"] is True


def test_spa_index_served_when_built(tmp_path: Path) -> None:
    if not (FRONTEND_DIST_DIR / "index.html").exists():
        return
    client = _build_test_client(tmp_path)
    res = client.get("/")
    assert res.status_code == 200
    assert "IC-RAG Workbench" in res.text


def test_config_models_endpoint_preserves_masked_key(
    tmp_path: Path, monkeypatch
) -> None:
    from backend.schemas import FetchModelsResponse, ModelInfo

    client = _build_test_client(tmp_path)
    client.post(
        "/api/config",
        json={"provider": "gemini_native", "api_key": "TEST_REAL_KEY_123456"},
    )

    seen_keys: list[str] = []

    async def fake_list_models(self) -> FetchModelsResponse:
        seen_keys.append(self.config.api_key)
        return FetchModelsResponse(
            ok=True,
            provider=self.config.provider,
            models=[
                ModelInfo(
                    id="gemini-4-hydrogen",
                    raw_id="models/gemini-4-hydrogen",
                    display_name="Gemini 4 Hydrogen",
                    input_token_limit=1048576,
                )
            ],
            total=1,
            latency_ms=42,
        )

    monkeypatch.setattr("backend.api.server.LLMClient.list_models", fake_list_models)
    res = client.post(
        "/api/config/models",
        json={"provider": "gemini_native", "api_key": "TEST••••3456"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["total"] == 1
    assert data["models"][0]["id"] == "gemini-4-hydrogen"
    assert seen_keys == ["TEST_REAL_KEY_123456"]


def test_provider_api_keys_are_isolated(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)

    # Save Gemini key ONLY
    r1 = client.post(
        "/api/config",
        json={
            "provider": "gemini_native",
            "api_key": "TEST_GEMINI_ONLY_KEY1",
            "proxy_url": "http://127.0.0.1:7897",
        },
    )
    assert r1.status_code == 200
    pub1 = r1.json()
    assert pub1["provider_configs"]["gemini_native"]["has_api_key"] is True
    assert pub1["provider_configs"]["deepseek"]["has_api_key"] is False
    assert pub1["provider_configs"]["deepseek"]["api_key_masked"] == ""
    assert pub1["provider_configs"]["deepseek"]["proxy_url"] == ""

    # Switching to deepseek without a key must NOT inherit Gemini's key
    r2 = client.post(
        "/api/config",
        json={
            "provider": "deepseek",
            "api_key": "",
        },
    )
    assert r2.status_code == 200
    pub2 = r2.json()
    assert pub2["provider"] == "deepseek"
    assert pub2["has_api_key"] is False
    assert pub2["api_key_masked"] == ""
    # Gemini key remains intact in its own slot
    assert pub2["provider_configs"]["gemini_native"]["has_api_key"] is True
    assert pub2["provider_configs"]["gemini_native"]["api_key_masked"] == "TEST••••KEY1"

    # Fetching models for deepseek without its own key must fail cleanly (no leakage)
    r3 = client.post(
        "/api/config/models",
        json={"provider": "deepseek"},
    )
    assert r3.status_code == 200
    assert r3.json()["ok"] is False
    assert "尚未填写 API Key" in (r3.json()["error"] or "")


def test_presets_groups_model_cache_and_reveal_key(
    tmp_path: Path, monkeypatch
) -> None:
    from backend.schemas import FetchModelsResponse, ModelInfo

    client = _build_test_client(tmp_path)
    cfg = client.get("/api/config").json()
    preset_map = {p["id"]: p for p in cfg["presets"]}

    assert "siliconflow" not in preset_map
    assert "gemini_openai" not in preset_map
    assert preset_map["kimi"]["category"] == "vendor"
    assert preset_map["minimax"]["category"] == "vendor"
    assert preset_map["gemini_native"]["category"] == "vendor"
    assert preset_map["custom_openai"]["category"] == "openai"
    assert preset_map["ollama"]["category"] == "local"

    # Save Gemini key
    client.post(
        "/api/config",
        json={"provider": "gemini_native", "api_key": "TEST_GEMINI_KEY_9999"},
    )
    # Default public config stays masked
    pub = client.get("/api/config").json()
    assert pub["api_key_masked"] == "TEST••••9999"
    # On-demand reveal endpoint returns real key for local eye-icon verification
    rev = client.get("/api/config/key/gemini_native")
    assert rev.status_code == 200
    assert rev.json()["api_key"] == "TEST_GEMINI_KEY_9999"

    # Fetch models caches them permanently and marks key verified
    async def fake_list_models(self) -> FetchModelsResponse:
        return FetchModelsResponse(
            ok=True,
            provider=self.config.provider,
            models=[
                ModelInfo(
                    id="gemini-helium",
                    raw_id="models/gemini-helium",
                    display_name="Gemini Helium",
                    input_token_limit=1048576,
                )
            ],
            total=1,
            latency_ms=33,
        )

    monkeypatch.setattr("backend.api.server.LLMClient.list_models", fake_list_models)
    fm = client.post("/api/config/models", json={"provider": "gemini_native"}).json()
    assert fm["ok"] is True
    assert fm["fetched_at"]

    # Saving config afterwards must preserve cached models & verified flag
    after_save = client.post(
        "/api/config",
        json={"provider": "gemini_native", "model": "gemini-helium", "top_k": 5},
    ).json()
    g_entry = after_save["provider_configs"]["gemini_native"]
    assert g_entry["verified"] is True
    assert g_entry["models_fetched_at"] == fm["fetched_at"]
    assert [m["id"] for m in g_entry["fetched_models"]] == ["gemini-helium"]

    # /api/prompt attribution dynamically reflects active model & no stale siliconflow
    prompt_info = client.get("/api/prompt").json()
    attrib_text = str(prompt_info["attribution"])
    assert "gemini-helium" in attrib_text
    assert "Google Gemini 2.5 Flash" not in attrib_text
    assert "硅基流动" not in attrib_text


def test_thinking_level_isolation_across_providers(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)

    r1 = client.post(
        "/api/config",
        json={
            "provider": "gemini_native",
            "api_key": "TEST_KEY_1111",
            "thinking_level": "high",
        },
    )
    assert r1.status_code == 200
    assert r1.json()["thinking_level"] == "high"
    assert r1.json()["provider_configs"]["gemini_native"]["thinking_level"] == "high"
    assert r1.json()["provider_configs"]["deepseek"]["thinking_level"] == ""

    r2 = client.post(
        "/api/config",
        json={
            "provider": "deepseek",
            "thinking_level": "medium",
        },
    )
    assert r2.status_code == 200
    assert r2.json()["thinking_level"] == "medium"
    assert r2.json()["provider_configs"]["gemini_native"]["thinking_level"] == "high"
    assert r2.json()["provider_configs"]["deepseek"]["thinking_level"] == "medium"

    # Unknown level safely normalizes to "" (Auto)
    r3 = client.post(
        "/api/config",
        json={"provider": "deepseek", "thinking_level": "unsupported"},
    )
    assert r3.status_code == 200
    assert r3.json()["thinking_level"] == ""


def test_docs_security_and_upload_validation(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)

    assert client.get("/api/docs/nonexistent.md").status_code == 404
    assert client.get("/api/docs/..%2Fsecret.txt").status_code in (400, 404)
    assert client.delete("/api/docs/missing.md").status_code == 404

    empty = client.post(
        "/api/docs/upload",
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty.status_code == 400

    bad_ext = client.post(
        "/api/docs/upload",
        files={"file": ("malware.exe", b"MZ", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    # Built-in docs must be protected against overwrite & deletion
    overwrite = client.post(
        "/api/docs/upload",
        files={
            "file": (
                "01_半导体物理与PN结基础.md",
                b"# fake override",
                "text/markdown",
            )
        },
    )
    assert overwrite.status_code == 400

    del_builtin = client.delete("/api/docs/01_半导体物理与PN结基础.md")
    assert del_builtin.status_code == 400

    # SPA handler must block encoded path traversal (200 SPA fallback when dist built, else 404)
    spa_trav = client.get("/..%2F..%2F.env")
    expected_status = 200 if Path("frontend/dist/index.html").exists() else 404
    assert spa_trav.status_code == expected_status
    assert "LLM_API_KEY" not in spa_trav.text


def test_load_config_resilience_and_legacy_migration(tmp_path: Path) -> None:
    import json
    from backend.config import load_config

    cfg_path = tmp_path / "runtime_config.json"
    cfg_path.write_text(
        json.dumps(
            {
                "provider": "siliconflow",
                "api_key": "TEST_LEGACY_KEY_1234",
                "top_k": 999,
                "min_score": -5.0,
                "max_tokens": 512,
            }
        ),
        encoding="utf-8",
    )
    cfg = load_config(cfg_path)
    assert cfg.provider == "custom_openai"
    assert cfg.api_key == "TEST_LEGACY_KEY_1234"
    assert 1 <= cfg.top_k <= 8
    assert 0.05 <= cfg.min_score <= 0.8
    assert cfg.max_tokens == 4096


def test_multiturn_history_and_retrieval_query(tmp_path: Path) -> None:
    from backend.rag.prompts import build_messages, build_retrieval_query

    hist = [
        {"role": "user", "content": "为什么 CMOS 反相器静态功耗很低？"},
        {"role": "assistant", "content": "因为稳态总有一管截止。"},
    ]
    enriched = build_retrieval_query("它有什么缺点？", hist)
    assert "CMOS" in enriched and "缺点" in enriched

    long_q = "请说明标准光刻工艺的五个主要步骤顺序，并指出DUV和EUV波长分别是多少？"
    assert build_retrieval_query(long_q, hist) == long_q

    msgs = build_messages("它有什么缺点？", [], history=hist)
    assert msgs[0]["role"] == "system"
    assert msgs[1]["role"] == "user" and "CMOS" in msgs[1]["content"]
    assert msgs[2]["role"] == "assistant"
    assert msgs[3]["role"] == "user"


def test_chat_stream_sse_events(tmp_path: Path) -> None:
    client = _build_test_client(tmp_path)

    # Pre-LLM refusal SSE stream (works without API key)
    res = client.post(
        "/api/chat/stream",
        json={"question": "今天重庆电子科技职业大学食堂最受欢迎的菜品是什么？"},
    )
    assert res.status_code == 200
    assert "text/event-stream" in res.headers.get("content-type", "")
    body = res.text
    assert "event: retrieval" in body
    assert "event: delta" in body
    assert "event: done" in body
    assert '"llm_called": false' in body

    # Mocked grounded SSE stream
    class FakeStreamLLM:
        config = client.app.state.rag_state["config"]

        async def stream_chat(self, messages):
            yield "室温下硅的禁带宽度约为 "
            yield "1.12 eV [来源 1]。"

    client.app.state.get_engine = lambda: RAGEngine(
        retriever=client.app.state.rag_state["retriever"],
        llm_client=FakeStreamLLM(),
    )
    ok = client.post(
        "/api/chat/stream",
        json={"question": "室温下硅的禁带宽度是多少？"},
    )
    assert ok.status_code == 200
    ok_body = ok.text
    assert "event: retrieval" in ok_body
    assert "event: delta" in ok_body
    assert "event: done" in ok_body
    assert '"cited_indices": [1]' in ok_body
