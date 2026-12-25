"""Pydantic schemas shared across RAG, LLM, Evaluation, and API layers."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class Chunk(BaseModel):
    chunk_id: str
    doc_id: str
    doc_name: str
    section: str
    content: str
    char_count: int


class RetrievedChunk(Chunk):
    rank: int
    score: float
    bm25_score: float = 0.0
    char_sim: float = 0.0
    coverage: float = 0.0
    matched_terms: list[str] = Field(default_factory=list)


class DocumentSummary(BaseModel):
    doc_id: str
    filename: str
    title: str
    size_bytes: int
    char_count: int
    chunk_count: int
    extension: str
    is_builtin: bool = False


class DocumentDetail(DocumentSummary):
    content: str
    chunks: list[Chunk]


class HistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=2000)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    top_k: int | None = Field(default=None, ge=1, le=8)
    min_score: float | None = Field(default=None, ge=0.05, le=0.80)
    history: list[HistoryTurn] = Field(default_factory=list, max_length=12)


class ChatResponse(BaseModel):
    question: str
    answer: str
    sources: list[RetrievedChunk]
    cited_indices: list[int] = Field(default_factory=list)
    refused: bool = False
    refusal_reason: Literal["retrieval_below_threshold", "model_refusal"] | None = None
    top_score: float = 0.0
    min_score: float = 0.18
    provider: str
    model: str
    latency_ms: int = 0
    llm_called: bool = True


class EvalQuestion(BaseModel):
    id: str
    category: str
    question: str
    expected_doc: str | None = None
    expected_refusal: bool = False
    reference_answer: str
    key_points: list[list[str]] = Field(default_factory=list)


class EvalItemResult(BaseModel):
    id: str
    category: str
    question: str
    expected_doc: str | None = None
    expected_refusal: bool = False
    reference_answer: str
    answer: str
    passed: bool
    refused: bool
    refusal_reason: str | None = None
    doc_hit: bool = False
    has_citation: bool = False
    cited_indices: list[int] = Field(default_factory=list)
    matched_points: list[str] = Field(default_factory=list)
    missed_points: list[str] = Field(default_factory=list)
    point_hit_rate: float = 0.0
    top_score: float = 0.0
    sources: list[RetrievedChunk] = Field(default_factory=list)
    latency_ms: int = 0
    error: str | None = None


class EvalSummary(BaseModel):
    total: int
    passed: int
    accuracy: float
    passing_threshold: float = 0.6
    passed_gate: bool
    in_domain_total: int
    in_domain_passed: int
    in_domain_doc_recall: float
    refusal_total: int
    refusal_passed: int
    avg_latency_ms: int
    provider: str
    model: str
    items: list[EvalItemResult]


class ConfigUpdate(BaseModel):
    provider: str | None = None
    api_key: str | None = None
    clear_api_key: bool = False
    base_url: str | None = None
    model: str | None = None
    proxy_url: str | None = None
    thinking_level: str | None = None
    top_k: int | None = Field(default=None, ge=1, le=8)
    min_score: float | None = Field(default=None, ge=0.05, le=0.80)
    temperature: float | None = Field(default=None, ge=0.0, le=1.5)
    max_tokens: int | None = Field(default=None, ge=128, le=16384)


class TestConnectionRequest(BaseModel):
    provider: str | None = None
    api_key: str | None = None
    base_url: str | None = None
    model: str | None = None
    proxy_url: str | None = None
    thinking_level: str | None = None


class TestConnectionResponse(BaseModel):
    ok: bool
    provider: str
    model: str
    latency_ms: int
    reply: str = ""
    error: str | None = None


class ModelInfo(BaseModel):
    id: str
    raw_id: str
    display_name: str
    input_token_limit: int | None = None
    output_token_limit: int | None = None
    description: str = ""


class FetchModelsRequest(BaseModel):
    provider: str | None = None
    api_key: str | None = None
    base_url: str | None = None
    proxy_url: str | None = None


class FetchModelsResponse(BaseModel):
    ok: bool
    provider: str
    models: list[ModelInfo] = Field(default_factory=list)
    total: int = 0
    latency_ms: int = 0
    fetched_at: str = ""
    error: str | None = None


class PromptInfo(BaseModel):
    system_prompt: str
    refusal_prefix: str
    top_k: int
    min_score: float
    retrieval_strategy: str
    dual_refusal_layers: list[dict[str, str]]
    attribution: list[dict[str, Any]]
