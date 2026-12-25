"""Configuration management and multi-provider presets for IC-RAG Workbench."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Literal

from dotenv import load_dotenv
from pydantic import BaseModel, Field

from backend.schemas import ModelInfo

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
KNOWLEDGE_BASE_DIR = DATA_DIR / "knowledge_base"
EVAL_QUESTIONS_PATH = DATA_DIR / "eval_questions.json"
RUNTIME_CONFIG_PATH = DATA_DIR / "runtime_config.json"
FRONTEND_DIST_DIR = BASE_DIR / "frontend" / "dist"

load_dotenv(BASE_DIR / ".env")

ProtocolType = Literal["gemini_native", "openai_compatible"]
ProviderCategory = Literal["vendor", "openai", "local"]


class ProviderPreset(BaseModel):
    id: str
    label: str
    category: ProviderCategory = "vendor"
    protocol: ProtocolType
    default_base_url: str
    default_model: str = ""
    suggested_models: list[str] = Field(default_factory=list)
    requires_key: bool = True
    description: str = ""
    docs_url: str = ""


PROVIDER_PRESETS: dict[str, ProviderPreset] = {
    "gemini_native": ProviderPreset(
        id="gemini_native",
        label="Google Gemini",
        category="vendor",
        protocol="gemini_native",
        default_base_url="https://generativelanguage.googleapis.com",
        default_model="",
        requires_key=True,
        description="Google AI Studio 官方原生接口，自动过滤思考过程。",
        docs_url="https://ai.google.dev/gemini-api/docs",
    ),
    "deepseek": ProviderPreset(
        id="deepseek",
        label="DeepSeek",
        category="vendor",
        protocol="openai_compatible",
        default_base_url="https://api.deepseek.com/v1",
        default_model="",
        requires_key=True,
        description="DeepSeek 官方接口，国内直连稳定。",
        docs_url="https://api-docs.deepseek.com/",
    ),
    "qwen": ProviderPreset(
        id="qwen",
        label="通义千问",
        category="vendor",
        protocol="openai_compatible",
        default_base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
        default_model="",
        requires_key=True,
        description="阿里云百炼 DashScope 官方接口。",
        docs_url="https://help.aliyun.com/zh/model-studio/",
    ),
    "zhipu": ProviderPreset(
        id="zhipu",
        label="智谱 GLM",
        category="vendor",
        protocol="openai_compatible",
        default_base_url="https://open.bigmodel.cn/api/paas/v4",
        default_model="",
        requires_key=True,
        description="智谱 BigModel 官方接口。",
        docs_url="https://open.bigmodel.cn/dev/api",
    ),
    "kimi": ProviderPreset(
        id="kimi",
        label="Kimi",
        category="vendor",
        protocol="openai_compatible",
        default_base_url="https://api.moonshot.cn/v1",
        default_model="",
        requires_key=True,
        description="月之暗面 Kimi 官方接口（国际版可将地址改为 https://api.moonshot.ai/v1）。",
        docs_url="https://platform.moonshot.cn/docs",
    ),
    "minimax": ProviderPreset(
        id="minimax",
        label="MiniMax",
        category="vendor",
        protocol="openai_compatible",
        default_base_url="https://api.minimaxi.com/v1",
        default_model="",
        requires_key=True,
        description="MiniMax 官方接口（国际版可将地址改为 https://api.minimax.io/v1）。",
        docs_url="https://platform.minimaxi.com/document/",
    ),
    "custom_openai": ProviderPreset(
        id="custom_openai",
        label="OpenAI 兼容接口",
        category="openai",
        protocol="openai_compatible",
        default_base_url="",
        default_model="",
        requires_key=True,
        description="独立兼容任意支持 /v1/chat/completions 与 /v1/models 的接口、中转站或 Gemini OpenAI 端点。",
        docs_url="https://platform.openai.com/docs/api-reference/chat",
    ),
    "ollama": ProviderPreset(
        id="ollama",
        label="本地 Ollama",
        category="local",
        protocol="openai_compatible",
        default_base_url="http://localhost:11434/v1",
        default_model="",
        requires_key=False,
        description="本地离线运行，无需 API Key。",
        docs_url="https://ollama.com/",
    ),
}

LEGACY_PROVIDER_MAP: dict[str, str] = {
    "siliconflow": "custom_openai",
    "gemini_openai": "custom_openai",
}

KEEP_EXISTING_SENTINEL = "__KEEP_EXISTING__"

VALID_THINKING_LEVELS: tuple[str, ...] = ("", "minimal", "low", "medium", "high", "xhigh")


def normalize_thinking_level(value: str | None) -> str:
    """Normalize a thinking level string; unknown/empty values become '' (default)."""
    if not value:
        return ""
    cleaned = str(value).strip().lower()
    return cleaned if cleaned in VALID_THINKING_LEVELS else ""


def mask_api_key(key: str) -> str:
    """Return a masked representation of an API key safe for frontend display."""
    cleaned = (key or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 8:
        return "••••" + cleaned[-2:]
    return f"{cleaned[:4]}••••{cleaned[-4:]}"


def is_masked_key(value: str | None) -> bool:
    """Check whether an incoming key string is actually a masked placeholder."""
    if value is None:
        return True
    s = value.strip()
    return s == KEEP_EXISTING_SENTINEL or "••••" in s


class ProviderConfigEntry(BaseModel):
    api_key: str = ""
    base_url: str = ""
    model: str = ""
    proxy_url: str = ""
    thinking_level: str = ""
    fetched_models: list[ModelInfo] = Field(default_factory=list)
    models_fetched_at: str = ""
    verified: bool = False


class AppConfig(BaseModel):
    provider: str = "gemini_native"
    api_key: str = ""
    base_url: str = "https://generativelanguage.googleapis.com"
    model: str = ""
    proxy_url: str = ""
    thinking_level: str = ""
    provider_configs: dict[str, ProviderConfigEntry] = Field(default_factory=dict)
    top_k: int = Field(default=4, ge=1, le=8)
    min_score: float = Field(default=0.18, ge=0.05, le=0.80)
    temperature: float = Field(default=0.1, ge=0.0, le=1.5)
    max_tokens: int = Field(default=4096, ge=128, le=16384)
    app_host: str = "127.0.0.1"
    app_port: int = 8000

    def get_provider_entry(self, provider_id: str) -> ProviderConfigEntry:
        """Return isolated saved config entry for provider_id, with preset URL/model defaults."""
        preset = PROVIDER_PRESETS.get(provider_id)
        default_url = preset.default_base_url if preset else ""
        default_model = preset.default_model if preset else ""
        saved = self.provider_configs.get(provider_id)
        if saved is not None:
            return ProviderConfigEntry(
                api_key=saved.api_key,
                base_url=saved.base_url.strip() or default_url,
                model=saved.model.strip() or default_model,
                proxy_url=saved.proxy_url.strip(),
                thinking_level=normalize_thinking_level(saved.thinking_level),
                fetched_models=list(saved.fetched_models),
                models_fetched_at=saved.models_fetched_at,
                verified=saved.verified,
            )
        return ProviderConfigEntry(
            api_key="",
            base_url=default_url,
            model=default_model,
            proxy_url="",
            thinking_level="",
        )

    @property
    def protocol(self) -> ProtocolType:
        preset = PROVIDER_PRESETS.get(self.provider)
        if preset:
            return preset.protocol
        return "openai_compatible"

    @property
    def provider_label(self) -> str:
        preset = PROVIDER_PRESETS.get(self.provider)
        return preset.label if preset else self.provider

    @property
    def requires_key(self) -> bool:
        preset = PROVIDER_PRESETS.get(self.provider)
        return preset.requires_key if preset else True

    @property
    def effective_base_url(self) -> str:
        if self.base_url.strip():
            return self.base_url.strip().rstrip("/")
        preset = PROVIDER_PRESETS.get(self.provider)
        return preset.default_base_url.rstrip("/") if preset else ""

    @property
    def effective_model(self) -> str:
        if self.model.strip():
            return self.model.strip()
        preset = PROVIDER_PRESETS.get(self.provider)
        return preset.default_model if preset else ""

    @property
    def has_api_key(self) -> bool:
        return bool(self.api_key.strip())

    def to_public_dict(self) -> dict[str, Any]:
        public_providers: dict[str, dict[str, Any]] = {}
        for pid in PROVIDER_PRESETS:
            entry = self.get_provider_entry(pid)
            public_providers[pid] = {
                "base_url": entry.base_url,
                "model": entry.model,
                "api_key_masked": mask_api_key(entry.api_key),
                "has_api_key": bool(entry.api_key.strip()),
                "proxy_url": entry.proxy_url,
                "thinking_level": normalize_thinking_level(entry.thinking_level),
                "fetched_models": [m.model_dump() for m in entry.fetched_models],
                "models_fetched_at": entry.models_fetched_at,
                "verified": entry.verified,
            }
        return {
            "provider": self.provider,
            "provider_label": self.provider_label,
            "protocol": self.protocol,
            "base_url": self.effective_base_url,
            "model": self.effective_model,
            "api_key_masked": mask_api_key(self.api_key),
            "has_api_key": self.has_api_key,
            "requires_key": self.requires_key,
            "proxy_url": self.proxy_url,
            "thinking_level": normalize_thinking_level(self.thinking_level),
            "provider_configs": public_providers,
            "top_k": self.top_k,
            "min_score": self.min_score,
            "temperature": self.temperature,
            "max_tokens": self.max_tokens,
            "presets": [preset.model_dump() for preset in PROVIDER_PRESETS.values()],
        }


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _parse_provider_entry(raw_entry: dict[str, Any]) -> ProviderConfigEntry:
    parsed_models: list[ModelInfo] = []
    raw_models = raw_entry.get("fetched_models")
    if isinstance(raw_models, list):
        for item in raw_models:
            if isinstance(item, dict) and item.get("id"):
                try:
                    parsed_models.append(ModelInfo(**item))
                except Exception:
                    continue
    return ProviderConfigEntry(
        api_key=str(raw_entry.get("api_key") or ""),
        base_url=str(raw_entry.get("base_url") or ""),
        model=str(raw_entry.get("model") or ""),
        proxy_url=str(raw_entry.get("proxy_url") or ""),
        thinking_level=normalize_thinking_level(raw_entry.get("thinking_level")),
        fetched_models=parsed_models,
        models_fetched_at=str(raw_entry.get("models_fetched_at") or ""),
        verified=bool(raw_entry.get("verified", False)),
    )


def load_config(runtime_path: Path | None = None) -> AppConfig:
    """Load AppConfig from environment/.env, overlaid by runtime_config.json with per-provider isolation."""
    raw_env_provider = os.getenv("LLM_PROVIDER", "gemini_native").strip() or "gemini_native"
    provider = LEGACY_PROVIDER_MAP.get(raw_env_provider, raw_env_provider)
    if provider not in PROVIDER_PRESETS:
        provider = "gemini_native"
    preset = PROVIDER_PRESETS[provider]

    env_key = os.getenv("LLM_API_KEY", "").strip()
    env_url = os.getenv("LLM_BASE_URL", preset.default_base_url).strip() or preset.default_base_url
    env_model = os.getenv("LLM_MODEL", preset.default_model).strip() or preset.default_model
    env_proxy = os.getenv("LLM_PROXY", "").strip()

    provider_configs: dict[str, ProviderConfigEntry] = {}
    if env_key or env_proxy:
        provider_configs[provider] = ProviderConfigEntry(
            api_key=env_key,
            base_url=env_url,
            model=env_model,
            proxy_url=env_proxy,
        )

    data: dict[str, Any] = {
        "provider": provider,
        "api_key": env_key,
        "base_url": env_url,
        "model": env_model,
        "proxy_url": env_proxy,
        "provider_configs": provider_configs,
        "top_k": _env_int("RAG_TOP_K", 4),
        "min_score": _env_float("RAG_MIN_SCORE", 0.18),
        "temperature": _env_float("LLM_TEMPERATURE", 0.1),
        "max_tokens": _env_int("LLM_MAX_TOKENS", 4096),
        "app_host": os.getenv("APP_HOST", "127.0.0.1").strip() or "127.0.0.1",
        "app_port": _env_int("APP_PORT", 8000),
    }

    target = runtime_path if runtime_path is not None else RUNTIME_CONFIG_PATH
    if target.exists():
        try:
            saved = json.loads(target.read_text(encoding="utf-8"))
            if isinstance(saved, dict):
                raw_saved_provider = str(saved.get("provider") or provider).strip() or provider
                saved_provider = LEGACY_PROVIDER_MAP.get(raw_saved_provider, raw_saved_provider)
                if saved_provider not in PROVIDER_PRESETS:
                    saved_provider = "custom_openai"
                data["provider"] = saved_provider

                raw_map = saved.get("provider_configs")
                loaded_map: dict[str, ProviderConfigEntry] = {}
                if isinstance(raw_map, dict):
                    for pid, raw_entry in raw_map.items():
                        if not isinstance(raw_entry, dict):
                            continue
                        norm_pid = LEGACY_PROVIDER_MAP.get(str(pid), str(pid))
                        if norm_pid not in PROVIDER_PRESETS:
                            continue
                        if str(pid) in LEGACY_PROVIDER_MAP and norm_pid in loaded_map:
                            continue
                        loaded_map[norm_pid] = _parse_provider_entry(raw_entry)

                # Backward-compatible migration: move legacy flat fields into saved_provider ONLY
                if saved_provider not in loaded_map and any(
                    k in saved for k in ("api_key", "base_url", "model", "proxy_url")
                ):
                    loaded_map[saved_provider] = _parse_provider_entry(saved)

                if loaded_map:
                    provider_configs.update(loaded_map)
                data["provider_configs"] = provider_configs

                active_preset = PROVIDER_PRESETS[saved_provider]
                active_entry = provider_configs.get(saved_provider)
                if active_entry is not None:
                    data["api_key"] = active_entry.api_key
                    data["base_url"] = active_entry.base_url.strip() or active_preset.default_base_url
                    data["model"] = active_entry.model.strip() or active_preset.default_model
                    data["proxy_url"] = active_entry.proxy_url.strip()
                    data["thinking_level"] = normalize_thinking_level(active_entry.thinking_level)
                else:
                    data["api_key"] = ""
                    data["base_url"] = active_preset.default_base_url
                    data["model"] = active_preset.default_model
                    data["proxy_url"] = ""
                    data["thinking_level"] = ""

                for key in ("top_k", "min_score", "temperature", "max_tokens"):
                    if key in saved and saved[key] is not None:
                        if key == "max_tokens":
                            try:
                                saved_mt = int(saved[key])
                                # Auto-upgrade legacy 1024 default so thinking models don't starve output
                                data[key] = 4096 if saved_mt <= 1024 else saved_mt
                            except (TypeError, ValueError):
                                data[key] = 4096
                        else:
                            data[key] = saved[key]
        except (OSError, json.JSONDecodeError):
            pass

    try:
        return AppConfig(**data)
    except Exception:
        data["top_k"] = 4
        data["min_score"] = 0.18
        data["temperature"] = 0.1
        data["max_tokens"] = 4096
        return AppConfig(**data)


def save_config(cfg: AppConfig, runtime_path: Path | None = None) -> None:
    """Atomically persist mutable runtime settings and isolated per-provider configs to JSON."""
    target = runtime_path if runtime_path is not None else RUNTIME_CONFIG_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "provider": cfg.provider,
        "api_key": cfg.api_key,
        "base_url": cfg.effective_base_url,
        "model": cfg.effective_model,
        "proxy_url": cfg.proxy_url.strip(),
        "thinking_level": normalize_thinking_level(cfg.thinking_level),
        "provider_configs": {
            pid: entry.model_dump() for pid, entry in cfg.provider_configs.items()
        },
        "top_k": cfg.top_k,
        "min_score": cfg.min_score,
        "temperature": cfg.temperature,
        "max_tokens": cfg.max_tokens,
    }
    tmp_path = target.with_suffix(".json.tmp")
    tmp_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    os.replace(tmp_path, target)
