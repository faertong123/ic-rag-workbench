"""Unit tests for LLMClient using httpx.MockTransport (Gemini Native + OpenAI compatible)."""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from backend.config import AppConfig
from backend.llm.client import (
    LLMClient,
    LLMError,
    normalize_gemini_model_id,
    normalize_gemini_root,
)


def test_normalize_gemini_root() -> None:
    assert (
        normalize_gemini_root("https://generativelanguage.googleapis.com/")
        == "https://generativelanguage.googleapis.com"
    )
    assert (
        normalize_gemini_root("https://generativelanguage.googleapis.com/v1beta/openai")
        == "https://generativelanguage.googleapis.com"
    )
    assert (
        normalize_gemini_root("https://proxy.example.com/v1beta")
        == "https://proxy.example.com"
    )


def test_gemini_native_chat_filters_thought_parts() -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["api_key"] = request.headers.get("x-goog-api-key")
        captured["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "内部思考过程...", "thought": True},
                                {"text": "硅的禁带宽度约为 1.12 eV [来源 1]。"},
                            ]
                        }
                    }
                ]
            },
        )

    cfg = AppConfig(
        provider="gemini_native",
        api_key="test-gemini-key",
        base_url="https://generativelanguage.googleapis.com/v1beta/openai",
        model="gemini-2.5-flash",
    )
    client = LLMClient(cfg, transport=httpx.MockTransport(handler))
    res = asyncio.run(
        client.chat(
            [
                {"role": "system", "content": "严格依据资料回答"},
                {"role": "user", "content": "硅的禁带宽度？"},
            ]
        )
    )
    assert (
        captured["url"]
        == "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    )
    assert captured["api_key"] == "test-gemini-key"
    assert captured["body"]["systemInstruction"]["parts"][0]["text"] == "严格依据资料回答"
    assert res.content == "硅的禁带宽度约为 1.12 eV [来源 1]。"


def test_gemini_native_stream_sse() -> None:
    sse_lines = "\n".join(
        [
            'data: {"candidates":[{"content":{"parts":[{"text":"思考中","thought":true}]}}]}',
            'data: {"candidates":[{"content":{"parts":[{"text":"你好，"}]}}]}',
            'data: {"candidates":[{"content":{"parts":[{"text":"世界！"}]}}]}',
            "",
        ]
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert "streamGenerateContent?alt=sse" in str(request.url)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=sse_lines.encode("utf-8"),
        )

    cfg = AppConfig(
        provider="gemini_native",
        api_key="test-key",
        model="gemini-2.5-flash",
    )
    client = LLMClient(cfg, transport=httpx.MockTransport(handler))

    async def collect() -> str:
        out: list[str] = []
        async for chunk in client.stream_chat([{"role": "user", "content": "hi"}]):
            out.append(chunk)
        return "".join(out)

    assert asyncio.run(collect()) == "你好，世界！"


def test_gemini_native_error_403() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, text="API key not valid")

    cfg = AppConfig(
        provider="gemini_native",
        api_key="bad-key",
        model="gemini-2.5-flash",
    )
    client = LLMClient(cfg, transport=httpx.MockTransport(handler))
    with pytest.raises(LLMError) as exc_info:
        asyncio.run(client.chat([{"role": "user", "content": "hi"}]))
    assert "鉴权失败" in str(exc_info.value)


def test_openai_compatible_ollama_blank_key_and_stream() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "http://localhost:11434/v1/chat/completions"
        assert request.headers.get("authorization") == "Bearer ollama"
        body = json.loads(request.content.decode("utf-8"))
        if body.get("stream"):
            sse = "\n".join(
                [
                    'data: {"choices":[{"delta":{"content":"本地"}}]}',
                    'data: {"choices":[{"delta":{"content":"回复"}}]}',
                    "data: [DONE]",
                    "",
                ]
            )
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                content=sse.encode("utf-8"),
            )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "连接成功"}}]},
        )

    cfg = AppConfig(
        provider="ollama",
        api_key="",
        base_url="http://localhost:11434/v1",
        model="qwen2.5:7b",
    )
    client = LLMClient(cfg, transport=httpx.MockTransport(handler))
    res = asyncio.run(client.chat([{"role": "user", "content": "ping"}]))
    assert res.content == "连接成功"

    async def collect() -> str:
        parts: list[str] = []
        async for d in client.stream_chat([{"role": "user", "content": "ping"}]):
            parts.append(d)
        return "".join(parts)

    assert asyncio.run(collect()) == "本地回复"


def test_normalize_gemini_model_id_and_chat_prefix() -> None:
    assert normalize_gemini_model_id("models/gemini-4-neon") == "gemini-4-neon"
    assert normalize_gemini_model_id("gemini-4-hydrogen") == "gemini-4-hydrogen"

    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "ok"}]}}]},
        )

    cfg = AppConfig(
        provider="gemini_native",
        api_key="test-key",
        model="models/gemini-4-neon",
    )
    client = LLMClient(cfg, transport=httpx.MockTransport(handler))
    res = asyncio.run(client.chat([{"role": "user", "content": "hi"}]))
    assert res.content == "ok"
    assert "/v1beta/models/gemini-4-neon:generateContent" in captured["url"]
    assert "/models/models/" not in captured["url"]


def test_list_models_gemini_native_and_openai() -> None:
    def gemini_handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1beta/models"
        assert request.headers.get("x-goog-api-key") == "g-key"
        return httpx.Response(
            200,
            json={
                "models": [
                    {
                        "name": "models/text-embedding-004",
                        "displayName": "Text Embedding",
                        "supportedGenerationMethods": ["embedContent"],
                    },
                    {
                        "name": "models/gemini-2.5-flash-preview-tts",
                        "displayName": "Gemini TTS",
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-2.5-flash-image",
                        "displayName": "Gemini Image",
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-2.5-flash",
                        "displayName": "Gemini 2.5 Flash",
                        "inputTokenLimit": 1048576,
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-4-neon",
                        "displayName": "Gemini 4 Neon",
                        "inputTokenLimit": 1048576,
                        "outputTokenLimit": 65536,
                        "supportedGenerationMethods": ["generateContent"],
                    },
                ]
            },
        )

    g_client = LLMClient(
        AppConfig(provider="gemini_native", api_key="g-key"),
        transport=httpx.MockTransport(gemini_handler),
    )
    g_res = asyncio.run(g_client.list_models())
    assert g_res.ok is True
    assert g_res.total == 2
    assert [m.id for m in g_res.models] == ["gemini-4-neon", "gemini-2.5-flash"]
    assert g_res.models[0].raw_id == "models/gemini-4-neon"
    assert g_res.models[0].input_token_limit == 1048576

    def oai_handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://api.deepseek.com/v1/models"
        assert request.headers.get("authorization") == "Bearer ds-key"
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "deepseek-chat"},
                    {"id": "deepseek-reasoner"},
                ]
            },
        )

    o_client = LLMClient(
        AppConfig(
            provider="deepseek",
            api_key="ds-key",
            base_url="https://api.deepseek.com/v1",
            model="deepseek-chat",
        ),
        transport=httpx.MockTransport(oai_handler),
    )
    o_res = asyncio.run(o_client.list_models())
    assert o_res.ok is True
    assert o_res.total == 2
    assert {m.id for m in o_res.models} == {"deepseek-chat", "deepseek-reasoner"}


def test_gemini_thought_only_max_tokens_raises_error() -> None:
    def chat_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        assert body["generationConfig"]["maxOutputTokens"] >= 4096
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "finishReason": "MAX_TOKENS",
                        "content": {
                            "parts": [{"text": "一直在思考...", "thought": True}]
                        },
                    }
                ]
            },
        )

    client = LLMClient(
        AppConfig(provider="gemini_native", api_key="test-key", model="gemini-4-helium", max_tokens=1024),
        transport=httpx.MockTransport(chat_handler),
    )
    with pytest.raises(LLMError) as exc_chat:
        asyncio.run(client.chat([{"role": "user", "content": "test"}]))
    assert "MAX_TOKENS" in str(exc_chat.value)

    def stream_handler(request: httpx.Request) -> httpx.Response:
        sse = 'data: {"candidates":[{"finishReason":"MAX_TOKENS","content":{"parts":[{"text":"思考中","thought":true}]}}]}\n\n'
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=sse.encode("utf-8"),
        )

    stream_client = LLMClient(
        AppConfig(provider="gemini_native", api_key="test-key", model="gemini-4-helium", max_tokens=1024),
        transport=httpx.MockTransport(stream_handler),
    )

    async def run_stream() -> None:
        async for _ in stream_client.stream_chat([{"role": "user", "content": "test"}]):
            pass

    with pytest.raises(LLMError) as exc_stream:
        asyncio.run(run_stream())
    assert "MAX_TOKENS" in str(exc_stream.value)


def test_thinking_level_mapping_gemini_and_openai() -> None:
    captured_bodies: list[dict] = []

    def ok_gemini(request: httpx.Request) -> httpx.Response:
        captured_bodies.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "ok"}]}}]},
        )

    # Gemini 4 high -> thinkingLevel + maxOutputTokens >= 8192
    c_high = LLMClient(
        AppConfig(
            provider="gemini_native",
            api_key="k",
            model="gemini-4-helium",
            thinking_level="high",
            max_tokens=4096,
        ),
        transport=httpx.MockTransport(ok_gemini),
    )
    asyncio.run(c_high.chat([{"role": "user", "content": "hi"}]))
    assert captured_bodies[-1]["generationConfig"]["thinkingConfig"] == {
        "thinkingLevel": "high"
    }
    assert captured_bodies[-1]["generationConfig"]["maxOutputTokens"] >= 8192

    # Gemini 4 xhigh -> maxOutputTokens >= 16384
    c_xhigh = LLMClient(
        AppConfig(
            provider="gemini_native",
            api_key="k",
            model="gemini-4-helium",
            thinking_level="xhigh",
            max_tokens=4096,
        ),
        transport=httpx.MockTransport(ok_gemini),
    )
    asyncio.run(c_xhigh.chat([{"role": "user", "content": "hi"}]))
    assert captured_bodies[-1]["generationConfig"]["thinkingConfig"] == {
        "thinkingLevel": "xhigh"
    }
    assert captured_bodies[-1]["generationConfig"]["maxOutputTokens"] >= 16384

    # Gemini 2.5 flash minimal -> thinkingBudget 0
    c_25f = LLMClient(
        AppConfig(
            provider="gemini_native",
            api_key="k",
            model="gemini-2.5-flash",
            thinking_level="minimal",
        ),
        transport=httpx.MockTransport(ok_gemini),
    )
    asyncio.run(c_25f.chat([{"role": "user", "content": "hi"}]))
    assert captured_bodies[-1]["generationConfig"]["thinkingConfig"] == {
        "thinkingBudget": 0
    }

    # Gemini 2.5 pro minimal -> thinkingBudget 128
    c_25p = LLMClient(
        AppConfig(
            provider="gemini_native",
            api_key="k",
            model="gemini-2.5-pro",
            thinking_level="minimal",
        ),
        transport=httpx.MockTransport(ok_gemini),
    )
    asyncio.run(c_25p.chat([{"role": "user", "content": "hi"}]))
    assert captured_bodies[-1]["generationConfig"]["thinkingConfig"] == {
        "thinkingBudget": 128
    }

    # Default "" omits thinkingConfig
    c_def = LLMClient(
        AppConfig(
            provider="gemini_native",
            api_key="k",
            model="gemini-4-helium",
            thinking_level="",
        ),
        transport=httpx.MockTransport(ok_gemini),
    )
    asyncio.run(c_def.chat([{"role": "user", "content": "hi"}]))
    assert "thinkingConfig" not in captured_bodies[-1]["generationConfig"]

    # OpenAI compatible
    oai_bodies: list[dict] = []

    def ok_oai(request: httpx.Request) -> httpx.Response:
        oai_bodies.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "ok"}}]},
        )

    c_oai_med = LLMClient(
        AppConfig(
            provider="deepseek",
            api_key="k",
            base_url="https://api.deepseek.com/v1",
            model="deepseek-reasoner",
            thinking_level="medium",
        ),
        transport=httpx.MockTransport(ok_oai),
    )
    asyncio.run(c_oai_med.chat([{"role": "user", "content": "hi"}]))
    assert oai_bodies[-1]["reasoning_effort"] == "medium"

    c_oai_def = LLMClient(
        AppConfig(
            provider="deepseek",
            api_key="k",
            base_url="https://api.deepseek.com/v1",
            model="deepseek-chat",
            thinking_level="",
        ),
        transport=httpx.MockTransport(ok_oai),
    )
    asyncio.run(c_oai_def.chat([{"role": "user", "content": "hi"}]))
    assert "reasoning_effort" not in oai_bodies[-1]
