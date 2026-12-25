"""Automated 10-question RAG evaluation runner and transparent rubric grader."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from backend.config import EVAL_QUESTIONS_PATH
from backend.rag.engine import RAGEngine
from backend.schemas import EvalItemResult, EvalQuestion, EvalSummary

PASSING_THRESHOLD = 0.6


def load_eval_questions(path: Path | None = None) -> list[EvalQuestion]:
    target = path if path is not None else EVAL_QUESTIONS_PATH
    raw = json.loads(target.read_text(encoding="utf-8"))
    return [EvalQuestion(**item) for item in raw]


def grade_answer(
    item: EvalQuestion,
    answer: str,
    refused: bool,
    refusal_reason: str | None,
    sources: list[Any],
    cited_indices: list[int],
    top_score: float,
    latency_ms: int,
    error: str | None = None,
) -> EvalItemResult:
    """Grade one evaluation item transparently using expected refusal or key-point groups."""
    if error:
        return EvalItemResult(
            id=item.id,
            category=item.category,
            question=item.question,
            expected_doc=item.expected_doc,
            expected_refusal=item.expected_refusal,
            reference_answer=item.reference_answer,
            answer=answer,
            passed=False,
            refused=refused,
            refusal_reason=refusal_reason,
            doc_hit=False,
            has_citation=False,
            cited_indices=cited_indices,
            matched_points=[],
            missed_points=[" / ".join(g[:2]) for g in item.key_points],
            point_hit_rate=0.0,
            top_score=top_score,
            sources=sources,
            latency_ms=latency_ms,
            error=error,
        )

    if item.expected_refusal:
        return EvalItemResult(
            id=item.id,
            category=item.category,
            question=item.question,
            expected_doc=None,
            expected_refusal=True,
            reference_answer=item.reference_answer,
            answer=answer,
            passed=refused,
            refused=refused,
            refusal_reason=refusal_reason,
            doc_hit=True,
            has_citation=bool(cited_indices),
            cited_indices=cited_indices,
            matched_points=["成功触发拒答保护"] if refused else [],
            missed_points=[] if refused else ["未能拒答超纲问题"],
            point_hit_rate=1.0 if refused else 0.0,
            top_score=top_score,
            sources=sources,
            latency_ms=latency_ms,
        )

    answer_lower = answer.lower()
    matched_points: list[str] = []
    missed_points: list[str] = []
    for group in item.key_points:
        hit_term = next((t for t in group if t.lower() in answer_lower), None)
        if hit_term:
            matched_points.append(hit_term)
        else:
            missed_points.append(" / ".join(group[:2]))

    hit_rate = (
        round(len(matched_points) / len(item.key_points), 4)
        if item.key_points
        else (0.0 if refused else 1.0)
    )
    doc_hit = (
        any(s.doc_name == item.expected_doc for s in sources)
        if item.expected_doc
        else True
    )
    passed = (not refused) and (hit_rate >= PASSING_THRESHOLD)

    return EvalItemResult(
        id=item.id,
        category=item.category,
        question=item.question,
        expected_doc=item.expected_doc,
        expected_refusal=False,
        reference_answer=item.reference_answer,
        answer=answer,
        passed=passed,
        refused=refused,
        refusal_reason=refusal_reason,
        doc_hit=doc_hit,
        has_citation=bool(cited_indices),
        cited_indices=cited_indices,
        matched_points=matched_points,
        missed_points=missed_points,
        point_hit_rate=hit_rate,
        top_score=top_score,
        sources=sources,
        latency_ms=latency_ms,
    )


def summarize_results(
    results: list[EvalItemResult], provider: str, model: str
) -> EvalSummary:
    total = len(results)
    passed = sum(1 for r in results if r.passed)
    accuracy = round(passed / total, 4) if total else 0.0

    in_domain = [r for r in results if not r.expected_refusal]
    in_domain_passed = sum(1 for r in in_domain if r.passed)
    doc_hits = sum(1 for r in in_domain if r.doc_hit)
    doc_recall = round(doc_hits / len(in_domain), 4) if in_domain else 0.0

    refusal_items = [r for r in results if r.expected_refusal]
    refusal_passed = sum(1 for r in refusal_items if r.passed)

    avg_latency = (
        int(sum(r.latency_ms for r in results) / total) if total else 0
    )

    return EvalSummary(
        total=total,
        passed=passed,
        accuracy=accuracy,
        passing_threshold=PASSING_THRESHOLD,
        passed_gate=accuracy >= PASSING_THRESHOLD,
        in_domain_total=len(in_domain),
        in_domain_passed=in_domain_passed,
        in_domain_doc_recall=doc_recall,
        refusal_total=len(refusal_items),
        refusal_passed=refusal_passed,
        avg_latency_ms=avg_latency,
        provider=provider,
        model=model,
        items=results,
    )


async def run_evaluation(
    engine: RAGEngine, questions_path: Path | None = None
) -> EvalSummary:
    """Run all benchmark questions sequentially and return the final summary."""
    questions = load_eval_questions(questions_path)
    items: list[EvalItemResult] = []
    for q in questions:
        try:
            resp = await engine.ask(q.question)
            items.append(
                grade_answer(
                    item=q,
                    answer=resp.answer,
                    refused=resp.refused,
                    refusal_reason=resp.refusal_reason,
                    sources=resp.sources,
                    cited_indices=resp.cited_indices,
                    top_score=resp.top_score,
                    latency_ms=resp.latency_ms,
                )
            )
        except Exception as exc:
            items.append(
                grade_answer(
                    item=q,
                    answer="",
                    refused=False,
                    refusal_reason=None,
                    sources=[],
                    cited_indices=[],
                    top_score=0.0,
                    latency_ms=0,
                    error=str(exc),
                )
            )
    return summarize_results(
        items,
        provider=engine.config.provider,
        model=engine.config.effective_model,
    )


async def stream_evaluation(
    engine: RAGEngine, questions_path: Path | None = None
) -> AsyncIterator[dict[str, Any]]:
    """Stream per-question evaluation progress events for real-time UI updates."""
    questions = load_eval_questions(questions_path)
    total = len(questions)
    yield {"event": "start", "data": {"total": total}}

    items: list[EvalItemResult] = []
    for idx, q in enumerate(questions, start=1):
        yield {
            "event": "progress",
            "data": {"index": idx, "total": total, "id": q.id, "question": q.question},
        }
        try:
            resp = await engine.ask(q.question)
            result = grade_answer(
                item=q,
                answer=resp.answer,
                refused=resp.refused,
                refusal_reason=resp.refusal_reason,
                sources=resp.sources,
                cited_indices=resp.cited_indices,
                top_score=resp.top_score,
                latency_ms=resp.latency_ms,
            )
        except Exception as exc:
            result = grade_answer(
                item=q,
                answer="",
                refused=False,
                refusal_reason=None,
                sources=[],
                cited_indices=[],
                top_score=0.0,
                latency_ms=0,
                error=str(exc),
            )
        items.append(result)
        yield {
            "event": "item",
            "data": {
                "index": idx,
                "total": total,
                "result": result.model_dump(),
                "passed_so_far": sum(1 for r in items if r.passed),
            },
        }

    summary = summarize_results(
        items,
        provider=engine.config.provider,
        model=engine.config.effective_model,
    )
    yield {"event": "summary", "data": summary.model_dump()}
