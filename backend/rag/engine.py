"""Core RAG orchestration engine with dual refusal protection and citation tracking."""

from __future__ import annotations

import time
from collections.abc import AsyncIterator
from typing import Any

from backend.config import AppConfig
from backend.llm.client import LLMClient, LLMError
from backend.rag.prompts import (
    build_messages,
    build_retrieval_query,
    build_threshold_refusal_message,
    extract_citations,
    is_refusal_answer,
)
from backend.rag.retriever import HybridRetriever
from backend.schemas import ChatResponse


class RAGEngine:
    """Combines HybridRetriever + grounded prompts + LLMClient with dual refusal."""

    def __init__(self, retriever: HybridRetriever, llm_client: LLMClient) -> None:
        self.retriever = retriever
        self.llm_client = llm_client

    @property
    def config(self) -> AppConfig:
        return self.llm_client.config

    async def ask(
        self,
        question: str,
        top_k: int | None = None,
        min_score: float | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> ChatResponse:
        started = time.perf_counter()
        k = top_k if top_k is not None else self.config.top_k
        threshold = min_score if min_score is not None else self.config.min_score

        retrieval_query = build_retrieval_query(question, history)
        sources = self.retriever.retrieve(retrieval_query, top_k=k)
        top_score = sources[0].score if sources else 0.0

        # Layer 1: Pre-LLM retrieval threshold refusal gate
        if not sources or top_score < threshold:
            elapsed = int((time.perf_counter() - started) * 1000)
            return ChatResponse(
                question=question,
                answer=build_threshold_refusal_message(question, top_score, threshold),
                sources=sources,
                cited_indices=[],
                refused=True,
                refusal_reason="retrieval_below_threshold",
                top_score=top_score,
                min_score=threshold,
                provider=self.config.provider,
                model=self.config.effective_model,
                latency_ms=elapsed,
                llm_called=False,
            )

        messages = build_messages(question, sources, history=history)
        llm_res = await self.llm_client.chat(messages)
        if not llm_res.content.strip():
            raise LLMError("模型未返回有效文本，请重试。")
        elapsed = int((time.perf_counter() - started) * 1000)

        # Layer 2: Post-LLM explicit refusal detection
        refused = is_refusal_answer(llm_res.content)
        cited = extract_citations(llm_res.content, max_index=len(sources))

        return ChatResponse(
            question=question,
            answer=llm_res.content,
            sources=sources,
            cited_indices=cited,
            refused=refused,
            refusal_reason="model_refusal" if refused else None,
            top_score=top_score,
            min_score=threshold,
            provider=llm_res.provider,
            model=llm_res.model,
            latency_ms=elapsed,
            llm_called=True,
        )

    async def stream_ask(
        self,
        question: str,
        top_k: int | None = None,
        min_score: float | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> AsyncIterator[dict[str, Any]]:
        """Yield structured events ('retrieval', 'delta', 'done', 'error')."""
        started = time.perf_counter()
        k = top_k if top_k is not None else self.config.top_k
        threshold = min_score if min_score is not None else self.config.min_score

        retrieval_query = build_retrieval_query(question, history)
        sources = self.retriever.retrieve(retrieval_query, top_k=k)
        top_score = sources[0].score if sources else 0.0

        yield {
            "event": "retrieval",
            "data": {
                "sources": [s.model_dump() for s in sources],
                "top_score": top_score,
                "min_score": threshold,
                "threshold_passed": bool(sources and top_score >= threshold),
            },
        }

        if not sources or top_score < threshold:
            answer = build_threshold_refusal_message(question, top_score, threshold)
            elapsed = int((time.perf_counter() - started) * 1000)
            yield {"event": "delta", "data": {"text": answer}}
            yield {
                "event": "done",
                "data": ChatResponse(
                    question=question,
                    answer=answer,
                    sources=sources,
                    cited_indices=[],
                    refused=True,
                    refusal_reason="retrieval_below_threshold",
                    top_score=top_score,
                    min_score=threshold,
                    provider=self.config.provider,
                    model=self.config.effective_model,
                    latency_ms=elapsed,
                    llm_called=False,
                ).model_dump(),
            }
            return

        messages = build_messages(question, sources, history=history)
        parts: list[str] = []
        try:
            async for delta in self.llm_client.stream_chat(messages):
                parts.append(delta)
                yield {"event": "delta", "data": {"text": delta}}
        except Exception as exc:
            yield {"event": "error", "data": {"message": str(exc)}}
            return

        full_answer = "".join(parts).strip()
        if not full_answer:
            yield {
                "event": "error",
                "data": {"message": "模型未返回有效文本，请重试（若使用思考模型，可能因输出额度被思考过程占满）。"},
            }
            return
        elapsed = int((time.perf_counter() - started) * 1000)
        refused = is_refusal_answer(full_answer)
        cited = extract_citations(full_answer, max_index=len(sources))

        yield {
            "event": "done",
            "data": ChatResponse(
                question=question,
                answer=full_answer,
                sources=sources,
                cited_indices=cited,
                refused=refused,
                refusal_reason="model_refusal" if refused else None,
                top_score=top_score,
                min_score=threshold,
                provider=self.config.provider,
                model=self.config.effective_model,
                latency_ms=elapsed,
                llm_called=True,
            ).model_dump(),
        }
