"""FastAPI backend serving RAG chat, SSE streaming, knowledge base CRUD, config, and eval."""

from __future__ import annotations

import asyncio
import json
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from backend.config import (
    FRONTEND_DIST_DIR,
    PROVIDER_PRESETS,
    AppConfig,
    ProviderConfigEntry,
    is_masked_key,
    load_config,
    normalize_thinking_level,
    save_config,
)
from backend.eval.runner import load_eval_questions, run_evaluation, stream_evaluation
from backend.llm.client import LLMClient, LLMError
from backend.rag.chunker import SUPPORTED_EXTENSIONS
from backend.rag.engine import RAGEngine
from backend.rag.prompts import REFUSAL_PREFIX, SYSTEM_PROMPT
from backend.rag.retriever import BUILTIN_DOC_PREFIXES, HybridRetriever
from backend.schemas import (
    ChatRequest,
    ChatResponse,
    ConfigUpdate,
    DocumentDetail,
    DocumentSummary,
    EvalSummary,
    FetchModelsRequest,
    FetchModelsResponse,
    PromptInfo,
    TestConnectionRequest,
    TestConnectionResponse,
)

MAX_UPLOAD_BYTES = 15 * 1024 * 1024

def _build_attribution(cfg: AppConfig) -> list[dict[str, Any]]:
    preset = PROVIDER_PRESETS.get(cfg.provider)
    model_name = cfg.effective_model or "尚未选择模型"
    if cfg.protocol == "gemini_native":
        proto_desc = "当前通过 Google AI Studio 官方原生 generateContent 接口调用，自动过滤思考过程块。"
    elif cfg.provider == "ollama":
        proto_desc = "当前通过本地 Ollama 离线接口调用，无需 API Key 与外网连接。"
    else:
        proto_desc = "当前通过标准 OpenAI Chat Completions 兼容协议调用。"

    return [
        {
            "category": "当前使用模型",
            "name": f"{cfg.provider_label} · {model_name}",
            "detail": proto_desc,
            "url": preset.docs_url if preset else "",
        },
        {
            "category": "多接口兼容",
            "name": "官方厂商 + 独立 OpenAI 兼容 + 本地 Ollama",
            "detail": "支持按服务商独立保存密钥并一键切换：Google Gemini、DeepSeek、通义千问、智谱 GLM、Kimi、MiniMax、独立 OpenAI 兼容接口及本地 Ollama。",
            "url": "https://platform.openai.com/docs/api-reference/chat",
        },
        {
            "category": "核心开源库",
            "name": "FastAPI · httpx · jieba · pypdf · React · Vite · Lucide",
            "detail": "后端采用轻量级 Python + FastAPI + 混合检索（Okapi BM25 + 字符 n-gram 余弦 + 词项覆盖率），无重型向量库依赖。",
            "url": "https://fastapi.tiangolo.com/",
        },
        {
            "category": "专业知识库",
            "name": "集成电路工程技术 5 份结构化笔记",
            "detail": "涵盖半导体物理与 PN 结、CMOS 制造工艺、封装与测试技术、半导体光电器件与 CMOS 图像传感器（CIS）以及集成电路导论与数字/模拟电路基础。支持用户自行上传 .md / .txt / .pdf 扩展。",
            "url": "",
        },
    ]


def _sanitize_filename(filename: str) -> str:
    base = re.split(r"[\\/]", filename)[-1].strip()
    if not base:
        raise ValueError("文件名不能为空")
    ext = Path(base).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError(f"不支持的文件格式：{ext}（仅支持 .md / .txt / .pdf）")
    stem = Path(base).stem
    safe_stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", stem).strip(" .")
    if not safe_stem:
        safe_stem = "uploaded_doc"
    return f"{safe_stem}{ext}"


def _is_builtin_filename(name: str) -> bool:
    return any(name.startswith(p) for p in BUILTIN_DOC_PREFIXES)


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def create_app(
    kb_dir: Path | None = None,
    runtime_config_path: Path | None = None,
    eval_questions_path: Path | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    app = FastAPI(
        title="IC-RAG Workbench",
        description="集成电路工程技术本地知识库问答助手（周渝曦国家级技能大师工作室招新任务）",
        version="1.0.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:8000",
            "http://localhost:8000",
            "http://127.0.0.1:5173",
            "http://localhost:5173",
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response

    config_lock = asyncio.Lock()

    state: dict[str, Any] = {
        "config": load_config(runtime_config_path),
        "runtime_path": runtime_config_path,
        "eval_path": eval_questions_path,
        "retriever": HybridRetriever(kb_dir=kb_dir),
    }

    def get_config() -> AppConfig:
        return state["config"]

    def get_retriever() -> HybridRetriever:
        return state["retriever"]

    def get_engine() -> RAGEngine:
        return RAGEngine(
            retriever=get_retriever(),
            llm_client=LLMClient(get_config()),
        )

    app.state.rag_state = state
    app.state.get_engine = get_engine

    # ------------------------------------------------------------------
    # Health & Info
    # ------------------------------------------------------------------
    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        cfg = get_config()
        retriever = get_retriever()
        return {
            "status": "ok",
            "mode": "local",
            "docs": len(retriever.list_documents()),
            "chunks": len(retriever.chunks),
            "provider": cfg.provider,
            "model": cfg.effective_model,
            "has_api_key": cfg.has_api_key,
            "requires_key": cfg.requires_key,
        }

    @app.get("/api/prompt", response_model=PromptInfo)
    async def get_prompt_info() -> PromptInfo:
        cfg = get_config()
        return PromptInfo(
            system_prompt=SYSTEM_PROMPT,
            refusal_prefix=REFUSAL_PREFIX,
            top_k=cfg.top_k,
            min_score=cfg.min_score,
            retrieval_strategy="混合检索：0.45 × BM25(归一化) + 0.35 × 字符 2/3-gram 余弦相似度 + 0.20 × 关键术语覆盖率（jieba 集成电路自定义词典）",
            dual_refusal_layers=[
                {
                    "layer": "第一道防线：检索门控拒答",
                    "description": f"若 Top-1 片段综合相关度低于阈值 {cfg.min_score:.2f}，系统直接触发拒答并跳过大模型调用，从源头杜绝幻觉且零 API 浪费。",
                },
                {
                    "layer": "第二道防线：提示词约束拒答",
                    "description": f"通过严格 System Prompt 要求模型仅依据 [来源 X] 作答；若片段仍不足以支撑答案，必须以「{REFUSAL_PREFIX}」开头明确拒答。",
                },
            ],
            attribution=_build_attribution(cfg),
        )

    # ------------------------------------------------------------------
    # Multi-Provider Config Management
    # ------------------------------------------------------------------
    @app.get("/api/config")
    async def get_public_config() -> dict[str, Any]:
        return get_config().to_public_dict()

    def _resolve_provider_config(
        current: AppConfig,
        target_provider: str,
        *,
        api_key: str | None = None,
        clear_api_key: bool = False,
        base_url: str | None = None,
        model: str | None = None,
        proxy_url: str | None = None,
        thinking_level: str | None = None,
    ) -> tuple[ProviderConfigEntry, AppConfig]:
        """Resolve config strictly against target_provider's own stored entry."""
        if target_provider not in PROVIDER_PRESETS:
            raise HTTPException(
                status_code=400, detail=f"未知的服务商预设：{target_provider}"
            )
        existing = current.get_provider_entry(target_provider)
        preset = PROVIDER_PRESETS[target_provider]

        if clear_api_key:
            resolved_key = ""
        elif api_key is not None and not is_masked_key(api_key):
            resolved_key = api_key.strip()
        else:
            resolved_key = existing.api_key

        resolved_url = (
            base_url.strip() if base_url is not None else existing.base_url
        ) or preset.default_base_url
        resolved_model = (
            model.strip() if model is not None else existing.model
        ) or preset.default_model
        resolved_proxy = (
            proxy_url.strip() if proxy_url is not None else existing.proxy_url
        )
        resolved_thinking = (
            normalize_thinking_level(thinking_level)
            if thinking_level is not None
            else normalize_thinking_level(existing.thinking_level)
        )

        entry = ProviderConfigEntry(
            api_key=resolved_key,
            base_url=resolved_url,
            model=resolved_model,
            proxy_url=resolved_proxy,
            thinking_level=resolved_thinking,
            fetched_models=list(existing.fetched_models),
            models_fetched_at=existing.models_fetched_at,
            verified=existing.verified if resolved_key == existing.api_key else False,
        )
        new_map = dict(current.provider_configs)
        new_map[target_provider] = entry

        merged = current.model_dump()
        merged.update(
            {
                "provider": target_provider,
                "api_key": entry.api_key,
                "base_url": entry.base_url,
                "model": entry.model,
                "proxy_url": entry.proxy_url,
                "thinking_level": entry.thinking_level,
                "provider_configs": new_map,
            }
        )
        return entry, AppConfig(**merged)

    @app.get("/api/config/key/{provider_id}")
    async def reveal_provider_key(provider_id: str) -> dict[str, str]:
        if provider_id not in PROVIDER_PRESETS:
            raise HTTPException(
                status_code=400, detail=f"未知的服务商预设：{provider_id}"
            )
        entry = get_config().get_provider_entry(provider_id)
        return {"provider": provider_id, "api_key": entry.api_key}

    @app.post("/api/config")
    async def update_config(body: ConfigUpdate) -> dict[str, Any]:
        async with config_lock:
            current = get_config()
            target_provider = body.provider if body.provider is not None else current.provider
            _, new_cfg = _resolve_provider_config(
                current,
                target_provider,
                api_key=body.api_key,
                clear_api_key=body.clear_api_key,
                base_url=body.base_url,
                model=body.model,
                proxy_url=body.proxy_url,
                thinking_level=body.thinking_level,
            )
            updates = new_cfg.model_dump()
            if body.top_k is not None:
                updates["top_k"] = body.top_k
            if body.min_score is not None:
                updates["min_score"] = body.min_score
            if body.temperature is not None:
                updates["temperature"] = body.temperature
            if body.max_tokens is not None:
                updates["max_tokens"] = body.max_tokens

            final_cfg = AppConfig(**updates)
            save_config(final_cfg, runtime_path=state["runtime_path"])
            state["config"] = final_cfg
            return final_cfg.to_public_dict()

    @app.post("/api/config/test", response_model=TestConnectionResponse)
    async def test_connection(
        body: TestConnectionRequest | None = None,
    ) -> TestConnectionResponse:
        current = get_config()
        if body is None:
            target_provider = current.provider
            test_entry = current.get_provider_entry(target_provider)
            test_cfg = current
        else:
            target_provider = body.provider if body.provider is not None else current.provider
            test_entry, test_cfg = _resolve_provider_config(
                current,
                target_provider,
                api_key=body.api_key,
                base_url=body.base_url,
                model=body.model,
                proxy_url=body.proxy_url,
                thinking_level=body.thinking_level,
            )
        client = LLMClient(test_cfg, timeout_sec=25.0)
        res = await client.test_connection()
        if res.ok:
            async with config_lock:
                latest = get_config()
                saved_entry = latest.get_provider_entry(target_provider)
                if test_entry.api_key == saved_entry.api_key:
                    new_map = dict(latest.provider_configs)
                    updated_entry = saved_entry.model_copy(update={"verified": True})
                    new_map[target_provider] = updated_entry
                    updated_cfg = latest.model_copy(update={"provider_configs": new_map})
                    save_config(updated_cfg, runtime_path=state["runtime_path"])
                    state["config"] = updated_cfg
        return res

    @app.post("/api/config/models", response_model=FetchModelsResponse)
    async def fetch_models(
        body: FetchModelsRequest | None = None,
    ) -> FetchModelsResponse:
        current = get_config()
        if body is None:
            target_provider = current.provider
            fetch_entry = current.get_provider_entry(target_provider)
            fetch_cfg = current
        else:
            target_provider = body.provider if body.provider is not None else current.provider
            fetch_entry, fetch_cfg = _resolve_provider_config(
                current,
                target_provider,
                api_key=body.api_key,
                base_url=body.base_url,
                proxy_url=body.proxy_url,
            )
        client = LLMClient(fetch_cfg, timeout_sec=25.0)
        res = await client.list_models()
        if res.ok:
            fetched_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            res.fetched_at = fetched_at
            async with config_lock:
                latest = get_config()
                saved_entry = latest.get_provider_entry(target_provider)
                updated_entry = saved_entry.model_copy(
                    update={
                        "fetched_models": list(res.models),
                        "models_fetched_at": fetched_at,
                        "verified": True
                        if fetch_entry.api_key == saved_entry.api_key
                        else saved_entry.verified,
                    }
                )
                new_map = dict(latest.provider_configs)
                new_map[target_provider] = updated_entry
                updated_cfg = latest.model_copy(update={"provider_configs": new_map})
                save_config(updated_cfg, runtime_path=state["runtime_path"])
                state["config"] = updated_cfg
        return res

    # ------------------------------------------------------------------
    # Knowledge Base Documents
    # ------------------------------------------------------------------
    @app.get("/api/docs", response_model=list[DocumentSummary])
    async def list_docs() -> list[DocumentSummary]:
        return get_retriever().list_documents()

    @app.get("/api/docs/{doc_id}", response_model=DocumentDetail)
    async def get_doc(doc_id: str) -> DocumentDetail:
        if "/" in doc_id or "\\" in doc_id or ".." in doc_id:
            raise HTTPException(status_code=400, detail="非法的文档 ID")
        doc = get_retriever().get_document(doc_id)
        if not doc:
            raise HTTPException(status_code=404, detail="未找到该文档")
        return doc

    @app.post("/api/docs/upload", response_model=DocumentDetail)
    async def upload_doc(file: UploadFile = File(...)) -> DocumentDetail:
        try:
            safe_name = _sanitize_filename(file.filename or "")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        if _is_builtin_filename(safe_name):
            raise HTTPException(status_code=400, detail="不能覆盖内置专业知识库文档，请更换文件名后再上传")

        # Chunk-read with hard cap to avoid unbounded memory allocation
        buf = bytearray()
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            buf.extend(chunk)
            if len(buf) > MAX_UPLOAD_BYTES:
                raise HTTPException(status_code=400, detail="文件超过 15 MB 大小限制")
        data = bytes(buf)
        if not data:
            raise HTTPException(status_code=400, detail="上传文件为空")

        retriever = get_retriever()
        kb_root = retriever.kb_dir.resolve()
        dest = (kb_root / safe_name).resolve()
        if not dest.is_relative_to(kb_root):
            raise HTTPException(status_code=400, detail="非法的文件路径")

        # Write to temporary file first so a parse failure never destroys existing docs
        tmp_dest = kb_root / f".upload_{os.getpid()}_{safe_name}"
        tmp_dest.write_bytes(data)
        try:
            from backend.rag.chunker import read_document_text

            parsed = read_document_text(tmp_dest)
            if not parsed.strip():
                raise ValueError("empty")
        except Exception as exc:
            tmp_dest.unlink(missing_ok=True)
            raise HTTPException(
                status_code=400, detail="文件解析失败，请确认内容为有效文本或可提取文本的 PDF"
            ) from exc

        os.replace(tmp_dest, dest)
        retriever.rebuild()

        doc = retriever.get_document(safe_name)
        if not doc:
            raise HTTPException(
                status_code=400, detail="文件解析失败，请确认内容为有效文本或可提取文本的 PDF"
            )
        return doc

    @app.delete("/api/docs/{doc_id}")
    async def delete_doc(doc_id: str) -> dict[str, Any]:
        if "/" in doc_id or "\\" in doc_id or ".." in doc_id:
            raise HTTPException(status_code=400, detail="非法的文档 ID")
        if _is_builtin_filename(doc_id):
            raise HTTPException(status_code=400, detail="内置专业知识库文档不可删除")
        retriever = get_retriever()
        kb_root = retriever.kb_dir.resolve()
        target = (kb_root / doc_id).resolve()
        if not target.is_relative_to(kb_root) or target.is_symlink():
            raise HTTPException(status_code=400, detail="非法的文档路径")
        if not target.exists() or not target.is_file():
            raise HTTPException(status_code=404, detail="未找到该文档")
        target.unlink()
        retriever.rebuild()
        return {"deleted": doc_id, "remaining_docs": len(retriever.list_documents())}

    # ------------------------------------------------------------------
    # RAG Chat (JSON + SSE)
    # ------------------------------------------------------------------
    @app.post("/api/chat", response_model=ChatResponse)
    async def chat(req: ChatRequest) -> ChatResponse:
        engine = app.state.get_engine()
        hist = [t.model_dump() for t in req.history]
        try:
            return await engine.ask(
                question=req.question,
                top_k=req.top_k,
                min_score=req.min_score,
                history=hist,
            )
        except LLMError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/chat/stream")
    async def chat_stream(req: ChatRequest) -> StreamingResponse:
        engine = app.state.get_engine()
        hist = [t.model_dump() for t in req.history]

        async def event_gen():
            async for item in engine.stream_ask(
                question=req.question,
                top_k=req.top_k,
                min_score=req.min_score,
                history=hist,
            ):
                yield _format_sse(item["event"], item["data"])

        return StreamingResponse(
            event_gen(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # ------------------------------------------------------------------
    # 10-Question Benchmark Evaluation
    # ------------------------------------------------------------------
    @app.get("/api/eval/questions")
    async def list_eval_questions() -> list[dict[str, Any]]:
        questions = load_eval_questions(state["eval_path"])
        return [q.model_dump() for q in questions]

    @app.post("/api/eval/run", response_model=EvalSummary)
    async def eval_run() -> EvalSummary:
        engine = app.state.get_engine()
        return await run_evaluation(engine, questions_path=state["eval_path"])

    @app.post("/api/eval/run/stream")
    async def eval_run_stream() -> StreamingResponse:
        engine = app.state.get_engine()

        async def event_gen():
            async for item in stream_evaluation(
                engine, questions_path=state["eval_path"]
            ):
                yield _format_sse(item["event"], item["data"])

        return StreamingResponse(
            event_gen(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # ------------------------------------------------------------------
    # Static Frontend Mount (when built)
    # ------------------------------------------------------------------
    if FRONTEND_DIST_DIR.exists() and (FRONTEND_DIST_DIR / "index.html").exists():
        assets_dir = FRONTEND_DIST_DIR / "assets"
        if assets_dir.exists():
            app.mount(
                "/assets",
                StaticFiles(directory=str(assets_dir)),
                name="frontend-assets",
            )

        @app.get("/{full_path:path}")
        async def serve_spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found")
            if full_path == "favicon.ico" and (FRONTEND_DIST_DIR / "favicon.png").exists():
                return FileResponse(
                    str(FRONTEND_DIST_DIR / "favicon.png"),
                    media_type="image/png",
                    headers={"Cache-Control": "no-cache"},
                )
            dist_root = FRONTEND_DIST_DIR.resolve()
            if full_path:
                candidate = (dist_root / full_path).resolve()
                if candidate.is_relative_to(dist_root) and candidate.exists() and candidate.is_file():
                    return FileResponse(str(candidate))
            return FileResponse(str(dist_root / "index.html"))

    return app


app = create_app()
