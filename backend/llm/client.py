"""Unified async LLM client supporting Google Gemini Native and OpenAI-compatible APIs."""

from __future__ import annotations

import json
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from backend.config import AppConfig, normalize_thinking_level
from backend.schemas import FetchModelsResponse, ModelInfo, TestConnectionResponse


class LLMError(RuntimeError):
    """User-friendly LLM invocation error."""


@dataclass
class LLMResult:
    content: str
    model: str
    provider: str
    latency_ms: int


def normalize_gemini_root(base_url: str) -> str:
    """Normalize a Gemini base URL so /v1beta/models/... is constructed cleanly."""
    url = (base_url or "https://generativelanguage.googleapis.com").strip().rstrip("/")
    for suffix in ("/v1beta/openai", "/v1beta", "/v1"):
        if url.endswith(suffix):
            url = url[: -len(suffix)]
    return url.rstrip("/")


def normalize_gemini_model_id(model: str) -> str:
    """Strip a leading 'models/' prefix so Gemini endpoints never duplicate it."""
    cleaned = (model or "").strip()
    if cleaned.startswith("models/"):
        cleaned = cleaned[len("models/") :]
    return cleaned.strip()


def build_gemini_thinking_config(model: str, level: str) -> dict[str, Any] | None:
    """Map unified thinking level to Gemini 3/4 thinkingLevel or Gemini 2.5 thinkingBudget."""
    norm = normalize_thinking_level(level)
    if not norm:
        return None
    low = normalize_gemini_model_id(model).lower()
    if "gemini-2.5" in low:
        budgets = {
            "minimal": 128 if "pro" in low else 0,
            "low": 1024,
            "medium": 4096,
            "high": 8192,
            "xhigh": 16384,
        }
        return {"thinkingBudget": budgets[norm]}
    return {"thinkingLevel": norm}


def _is_non_chat_gemini_model(model_id: str) -> bool:
    low = model_id.lower()
    blocked_substrings = (
        "-tts",
        "-audio",
        "imagen",
        "veo",
        "embedding",
        "aqa",
        "lyria",
    )
    if any(token in low for token in blocked_substrings):
        return True
    if low.endswith("-image") or low.endswith("-image-preview"):
        return True
    return False


def _model_sort_key(info: ModelInfo) -> tuple[int, str]:
    """Sort Gemini 4 / flagship chat models first, then remaining alphabetically."""
    low = info.id.lower()
    if "gemini-4" in low:
        return (0, low)
    if "gemini-helium" in low or ("helium" in low and "gemini" in low):
        return (1, low)
    if "gemini-3" in low:
        return (2, low)
    if "gemini-2.5" in low:
        return (3, low)
    if "gemini-2" in low:
        return (4, low)
    if "gemini" in low:
        return (5, low)
    return (6, low)


def normalize_openai_base(base_url: str) -> str:
    """Normalize an OpenAI-compatible base URL."""
    url = (base_url or "").strip().rstrip("/")
    if url.endswith("/chat/completions"):
        url = url[: -len("/chat/completions")]
    return url.rstrip("/")


def _extract_gemini_text(payload: dict[str, Any]) -> str:
    """Extract non-thought text parts from a Gemini generateContent response."""
    candidates = payload.get("candidates") or []
    if not candidates:
        block = (payload.get("promptFeedback") or {}).get("blockReason")
        if block:
            raise LLMError(f"Gemini 拒绝了本次请求（原因：{block}）。")
        return ""

    parts = ((candidates[0].get("content") or {}).get("parts")) or []
    texts: list[str] = []
    for part in parts:
        if not isinstance(part, dict):
            continue
        if part.get("thought") is True:
            continue
        text = part.get("text")
        if isinstance(text, str) and text:
            texts.append(text)
    return "".join(texts)


def _convert_messages_for_gemini(
    messages: list[dict[str, str]],
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """Convert OpenAI-style messages into Gemini systemInstruction + contents."""
    system_parts: list[dict[str, str]] = []
    contents: list[dict[str, Any]] = []
    for msg in messages:
        role = msg.get("role", "user")
        content = msg.get("content", "")
        if role == "system":
            if content:
                system_parts.append({"text": content})
        elif role == "assistant":
            contents.append({"role": "model", "parts": [{"text": content}]})
        else:
            contents.append({"role": "user", "parts": [{"text": content}]})

    system_instruction = {"parts": system_parts} if system_parts else None
    return system_instruction, contents


def _friendly_http_error(status: int, body: str, provider: str, model: str) -> str:
    detail = body.strip()
    if len(detail) > 280:
        detail = detail[:280] + "..."
    if status in (401, 403):
        return f"API 鉴权失败（HTTP {status}）：请检查 {provider} 的 API Key 是否正确或已启用权限。详情：{detail}"
    if status == 404:
        return f"接口或模型不存在（HTTP 404）：请检查 Base URL 与模型名 `{model}` 是否匹配。详情：{detail}"
    if status == 429:
        return f"触发 API 速率限制或额度不足（HTTP 429）：请稍后重试或检查配额。详情：{detail}"
    return f"模型接口请求失败（HTTP {status}）：{detail}"


class LLMClient:
    """Async client abstracting Gemini Native and OpenAI-compatible protocols."""

    def __init__(
        self,
        config: AppConfig,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout_sec: float = 60.0,
    ) -> None:
        self.config = config
        self._transport = transport
        self._timeout_sec = timeout_sec

    def _build_client(self) -> httpx.AsyncClient:
        kwargs: dict[str, Any] = {"timeout": self._timeout_sec}
        proxy = self.config.proxy_url.strip()
        if proxy:
            kwargs["proxy"] = proxy
        if self._transport is not None:
            kwargs["transport"] = self._transport
        return httpx.AsyncClient(**kwargs)

    def _validate_ready(self) -> None:
        if not self.config.effective_base_url:
            raise LLMError("未配置 Base URL，请先在右上角「模型设置」中填写接口地址。")
        if not self.config.effective_model:
            raise LLMError("未配置模型名称，请先在右上角「模型设置」中填写 Model 名称。")
        if self.config.requires_key and not self.config.has_api_key:
            raise LLMError(
                f"当前服务商「{self.config.provider_label}」尚未填写 API Key，"
                "请点击右上角模型设置或配置 .env 文件后再试。"
            )

    async def chat(
        self,
        messages: list[dict[str, str]],
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMResult:
        self._validate_ready()
        temp = self.config.temperature if temperature is None else temperature
        tokens = self.config.max_tokens if max_tokens is None else max_tokens
        started = time.perf_counter()

        try:
            async with self._build_client() as client:
                if self.config.protocol == "gemini_native":
                    content = await self._gemini_chat(client, messages, temp, tokens)
                else:
                    content = await self._openai_chat(client, messages, temp, tokens)
        except LLMError:
            raise
        except httpx.TimeoutException as exc:
            raise LLMError(
                f"请求模型超时（{self._timeout_sec:.0f}s）。若在国内调用 Google Gemini，请在设置中填写本地 HTTP 代理。"
            ) from exc
        except httpx.RequestError as exc:
            raise LLMError(
                f"网络请求异常：{exc}。请检查 Base URL、本地代理或 Ollama 服务状态。"
            ) from exc

        elapsed = int((time.perf_counter() - started) * 1000)
        return LLMResult(
            content=content.strip(),
            model=self.config.effective_model,
            provider=self.config.provider,
            latency_ms=elapsed,
        )

    async def stream_chat(
        self,
        messages: list[dict[str, str]],
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> AsyncIterator[str]:
        self._validate_ready()
        temp = self.config.temperature if temperature is None else temperature
        tokens = self.config.max_tokens if max_tokens is None else max_tokens

        try:
            async with self._build_client() as client:
                if self.config.protocol == "gemini_native":
                    async for delta in self._gemini_stream(
                        client, messages, temp, tokens
                    ):
                        yield delta
                else:
                    async for delta in self._openai_stream(
                        client, messages, temp, tokens
                    ):
                        yield delta
        except LLMError:
            raise
        except httpx.TimeoutException as exc:
            raise LLMError(
                f"流式请求超时（{self._timeout_sec:.0f}s）。若在国内调用 Google Gemini，请在设置中填写本地 HTTP 代理。"
            ) from exc
        except httpx.RequestError as exc:
            raise LLMError(
                f"网络请求异常：{exc}。请检查 Base URL、本地代理或 Ollama 服务状态。"
            ) from exc

    async def test_connection(self) -> TestConnectionResponse:
        started = time.perf_counter()
        try:
            res = await self.chat(
                [
                    {
                        "role": "user",
                        "content": "请只回复四个字：连接成功",
                    }
                ],
                temperature=0.0,
                max_tokens=2048,
            )
            return TestConnectionResponse(
                ok=True,
                provider=self.config.provider,
                model=res.model,
                latency_ms=res.latency_ms,
                reply=res.content[:120],
            )
        except Exception as exc:
            elapsed = int((time.perf_counter() - started) * 1000)
            return TestConnectionResponse(
                ok=False,
                provider=self.config.provider,
                model=self.config.effective_model,
                latency_ms=elapsed,
                error=str(exc),
            )

    async def list_models(self) -> FetchModelsResponse:
        """Fetch live available models from the configured provider."""
        started = time.perf_counter()
        try:
            if not self.config.effective_base_url:
                raise LLMError("未配置 Base URL，请先填写接口地址。")
            if self.config.requires_key and not self.config.has_api_key:
                raise LLMError(
                    f"当前服务商「{self.config.provider_label}」尚未填写 API Key，无法拉取模型列表。"
                )

            async with self._build_client() as client:
                if self.config.protocol == "gemini_native":
                    models = await self._gemini_list_models(client)
                else:
                    models = await self._openai_list_models(client)

            elapsed = int((time.perf_counter() - started) * 1000)
            return FetchModelsResponse(
                ok=True,
                provider=self.config.provider,
                models=models,
                total=len(models),
                latency_ms=elapsed,
            )
        except httpx.TimeoutException:
            elapsed = int((time.perf_counter() - started) * 1000)
            return FetchModelsResponse(
                ok=False,
                provider=self.config.provider,
                latency_ms=elapsed,
                error=f"获取模型列表超时（{self._timeout_sec:.0f}s）。若在国内调用 Google Gemini，请在设置中填写本地 HTTP 代理。",
            )
        except httpx.RequestError as exc:
            elapsed = int((time.perf_counter() - started) * 1000)
            return FetchModelsResponse(
                ok=False,
                provider=self.config.provider,
                latency_ms=elapsed,
                error=f"网络请求异常：{exc}。请检查 Base URL、本地代理或服务状态。",
            )
        except Exception as exc:
            elapsed = int((time.perf_counter() - started) * 1000)
            return FetchModelsResponse(
                ok=False,
                provider=self.config.provider,
                latency_ms=elapsed,
                error=str(exc),
            )

    async def _gemini_list_models(self, client: httpx.AsyncClient) -> list[ModelInfo]:
        root = normalize_gemini_root(self.config.effective_base_url)
        headers = {"x-goog-api-key": self.config.api_key.strip()}
        models: list[ModelInfo] = []
        page_token: str | None = None

        for _ in range(5):
            params: dict[str, Any] = {"pageSize": 200}
            if page_token:
                params["pageToken"] = page_token
            resp = await client.get(
                f"{root}/v1beta/models", headers=headers, params=params
            )
            if resp.status_code >= 400:
                raise LLMError(
                    _friendly_http_error(
                        resp.status_code, resp.text, self.config.provider, "models"
                    )
                )
            data = resp.json()
            for item in data.get("models") or []:
                if not isinstance(item, dict):
                    continue
                methods = item.get("supportedGenerationMethods")
                if isinstance(methods, list) and "generateContent" not in methods:
                    continue
                raw_id = str(item.get("name") or "").strip()
                if not raw_id:
                    continue
                model_id = normalize_gemini_model_id(raw_id)
                if _is_non_chat_gemini_model(model_id):
                    continue
                display_name = str(item.get("displayName") or model_id).strip()
                models.append(
                    ModelInfo(
                        id=model_id,
                        raw_id=raw_id,
                        display_name=display_name,
                        input_token_limit=item.get("inputTokenLimit"),
                        output_token_limit=item.get("outputTokenLimit"),
                        description=str(item.get("description") or "")[:160],
                    )
                )
            next_token = data.get("nextPageToken")
            if not next_token:
                break
            page_token = str(next_token)

        seen: set[str] = set()
        unique: list[ModelInfo] = []
        for m in models:
            if m.id not in seen:
                seen.add(m.id)
                unique.append(m)
        unique.sort(key=_model_sort_key)
        return unique

    async def _openai_list_models(self, client: httpx.AsyncClient) -> list[ModelInfo]:
        base = normalize_openai_base(self.config.effective_base_url)
        api_key = self.config.api_key.strip() or "ollama"
        headers = {"Authorization": f"Bearer {api_key}"}

        models: list[ModelInfo] = []
        resp = await client.get(f"{base}/models", headers=headers)
        if resp.status_code < 400:
            data = resp.json()
            for item in data.get("data") or []:
                if not isinstance(item, dict):
                    continue
                raw_id = str(item.get("id") or "").strip()
                if not raw_id:
                    continue
                display = (
                    raw_id[len("models/") :]
                    if raw_id.startswith("models/")
                    else raw_id
                )
                models.append(
                    ModelInfo(
                        id=raw_id,
                        raw_id=raw_id,
                        display_name=str(item.get("display_name") or display),
                        input_token_limit=item.get("context_length")
                        or item.get("inputTokenLimit"),
                    )
                )
        elif self.config.provider != "ollama":
            raise LLMError(
                _friendly_http_error(
                    resp.status_code, resp.text, self.config.provider, "models"
                )
            )

        if not models and self.config.provider == "ollama":
            ollama_root = base[:-3] if base.endswith("/v1") else base
            tags_resp = await client.get(f"{ollama_root.rstrip('/')}/api/tags")
            if tags_resp.status_code < 400:
                tags_data = tags_resp.json()
                for item in tags_data.get("models") or []:
                    name = str(item.get("name") or "").strip()
                    if not name:
                        continue
                    models.append(
                        ModelInfo(id=name, raw_id=name, display_name=name)
                    )
            else:
                raise LLMError(
                    _friendly_http_error(
                        tags_resp.status_code,
                        tags_resp.text,
                        self.config.provider,
                        "api/tags",
                    )
                )

        seen: set[str] = set()
        unique: list[ModelInfo] = []
        for m in models:
            if m.id not in seen:
                seen.add(m.id)
                unique.append(m)
        unique.sort(key=_model_sort_key)
        return unique

    # ------------------------------------------------------------------
    # Google Gemini Native Protocol
    # ------------------------------------------------------------------
    def _gemini_payload(
        self, messages: list[dict[str, str]], temperature: float, max_tokens: int
    ) -> dict[str, Any]:
        sys_inst, contents = _convert_messages_for_gemini(messages)
        level = normalize_thinking_level(self.config.thinking_level)
        floor = 16384 if level == "xhigh" else (8192 if level == "high" else 4096)
        effective_max_tokens = max(int(max_tokens), floor)
        gen_cfg: dict[str, Any] = {
            "temperature": temperature,
            "maxOutputTokens": effective_max_tokens,
        }
        thinking_cfg = build_gemini_thinking_config(self.config.effective_model, level)
        if thinking_cfg is not None:
            gen_cfg["thinkingConfig"] = thinking_cfg
        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": gen_cfg,
        }
        if sys_inst:
            payload["systemInstruction"] = sys_inst
        return payload

    async def _gemini_chat(
        self,
        client: httpx.AsyncClient,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> str:
        root = normalize_gemini_root(self.config.effective_base_url)
        model = normalize_gemini_model_id(self.config.effective_model)
        url = f"{root}/v1beta/models/{quote(model, safe='-_.')}:generateContent"
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.config.api_key.strip(),
        }
        resp = await client.post(
            url, headers=headers, json=self._gemini_payload(messages, temperature, max_tokens)
        )
        if resp.status_code >= 400:
            raise LLMError(
                _friendly_http_error(resp.status_code, resp.text, self.config.provider, model)
            )
        data = resp.json()
        text = _extract_gemini_text(data)
        if not text.strip():
            finish = ""
            cands = data.get("candidates") or []
            if cands and isinstance(cands[0], dict):
                finish = str(cands[0].get("finishReason") or "")
            if finish == "MAX_TOKENS":
                raise LLMError(
                    "模型思考过程耗尽了输出上限（finishReason=MAX_TOKENS），未生成正文，请重试或提高 max_tokens。"
                )
            reason = f"（finishReason={finish}）" if finish else ""
            raise LLMError(f"模型未返回有效文本{reason}，请重试。")
        return text

    async def _gemini_stream(
        self,
        client: httpx.AsyncClient,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> AsyncIterator[str]:
        root = normalize_gemini_root(self.config.effective_base_url)
        model = normalize_gemini_model_id(self.config.effective_model)
        url = f"{root}/v1beta/models/{quote(model, safe='-_.')}:streamGenerateContent?alt=sse"
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.config.api_key.strip(),
        }
        emitted_any = False
        last_finish = ""
        async with client.stream(
            "POST",
            url,
            headers=headers,
            json=self._gemini_payload(messages, temperature, max_tokens),
        ) as resp:
            if resp.status_code >= 400:
                body = (await resp.aread()).decode("utf-8", errors="ignore")
                raise LLMError(
                    _friendly_http_error(resp.status_code, body, self.config.provider, model)
                )
            async for line in resp.aiter_lines():
                stripped = line.strip()
                if not stripped.startswith("data:"):
                    continue
                data_str = stripped[5:].strip()
                if not data_str or data_str == "[DONE]":
                    continue
                try:
                    data = json.loads(data_str)
                except json.JSONDecodeError:
                    continue
                cands = data.get("candidates") or []
                if cands and isinstance(cands[0], dict) and cands[0].get("finishReason"):
                    last_finish = str(cands[0]["finishReason"])
                text = _extract_gemini_text(data)
                if text:
                    emitted_any = True
                    yield text

        if not emitted_any:
            if last_finish == "MAX_TOKENS":
                raise LLMError(
                    "模型思考过程耗尽了输出上限（finishReason=MAX_TOKENS），未生成正文，请重试或提高 max_tokens。"
                )
            reason = f"（finishReason={last_finish}）" if last_finish else ""
            raise LLMError(f"模型流式响应未返回有效文本{reason}，请重试。")

    # ------------------------------------------------------------------
    # OpenAI-Compatible Protocol (Gemini OAI / DeepSeek / Qwen / Ollama...)
    # ------------------------------------------------------------------
    async def _openai_chat(
        self,
        client: httpx.AsyncClient,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> str:
        base = normalize_openai_base(self.config.effective_base_url)
        model = self.config.effective_model
        url = f"{base}/chat/completions"
        api_key = self.config.api_key.strip() or "ollama"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        }
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": False,
        }
        level = normalize_thinking_level(self.config.thinking_level)
        if level:
            payload["reasoning_effort"] = level
        resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise LLMError(
                _friendly_http_error(resp.status_code, resp.text, self.config.provider, model)
            )
        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            return ""
        content = (choices[0].get("message") or {}).get("content", "")
        if isinstance(content, list):
            return "".join(
                part.get("text", "") for part in content if isinstance(part, dict)
            )
        return str(content or "")

    async def _openai_stream(
        self,
        client: httpx.AsyncClient,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
    ) -> AsyncIterator[str]:
        base = normalize_openai_base(self.config.effective_base_url)
        model = self.config.effective_model
        url = f"{base}/chat/completions"
        api_key = self.config.api_key.strip() or "ollama"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        }
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
        }
        level = normalize_thinking_level(self.config.thinking_level)
        if level:
            payload["reasoning_effort"] = level
        async with client.stream("POST", url, headers=headers, json=payload) as resp:
            if resp.status_code >= 400:
                body = (await resp.aread()).decode("utf-8", errors="ignore")
                raise LLMError(
                    _friendly_http_error(resp.status_code, body, self.config.provider, model)
                )
            async for line in resp.aiter_lines():
                stripped = line.strip()
                if not stripped.startswith("data:"):
                    continue
                data_str = stripped[5:].strip()
                if not data_str or data_str == "[DONE]":
                    break
                try:
                    data = json.loads(data_str)
                except json.JSONDecodeError:
                    continue
                choices = data.get("choices") or []
                if not choices:
                    continue
                delta = (choices[0].get("delta") or {}).get("content")
                if isinstance(delta, str) and delta:
                    yield delta
