"""Tests for chunking and hybrid retrieval over the 4 IC engineering docs."""

from __future__ import annotations

from backend.config import KNOWLEDGE_BASE_DIR
from backend.eval.runner import load_eval_questions
from backend.rag.retriever import HybridRetriever


def test_builtin_docs_indexed() -> None:
    retriever = HybridRetriever(kb_dir=KNOWLEDGE_BASE_DIR)
    docs = retriever.list_documents()
    assert len(docs) >= 10
    assert len(retriever.chunks) >= 40
    assert all(
        d.is_builtin
        for d in docs
        if d.filename.startswith(
            ("01_", "02_", "03_", "04_", "05_", "06_", "07_", "08_", "09_", "10_")
        )
    )


def test_ic_intro_digital_circuit_retrieval() -> None:
    retriever = HybridRetriever(kb_dir=KNOWLEDGE_BASE_DIR)
    hits = retriever.retrieve("数字电路是什么？", top_k=3)
    assert hits
    assert hits[0].doc_name == "05_集成电路导论与数字模拟电路基础.md"
    assert hits[0].score >= 0.18


def test_eval_retrieval_recall_and_refusal_gate() -> None:
    retriever = HybridRetriever(kb_dir=KNOWLEDGE_BASE_DIR)
    questions = load_eval_questions()
    min_score = 0.18

    in_domain = [q for q in questions if not q.expected_refusal]
    out_of_domain = [q for q in questions if q.expected_refusal]

    assert len(in_domain) == 18
    assert len(out_of_domain) == 2

    for q in in_domain:
        hits = retriever.retrieve(q.question, top_k=3)
        assert hits, f"{q.id} returned no hits"
        top_docs = [h.doc_name for h in hits]
        assert q.expected_doc in top_docs, (
            f"{q.id} expected {q.expected_doc} in top-3, got {top_docs} "
            f"(scores={[h.score for h in hits]})"
        )
        assert hits[0].score >= min_score, (
            f"{q.id} top score {hits[0].score} fell below min_score {min_score}"
        )

    for q in out_of_domain:
        hits = retriever.retrieve(q.question, top_k=3)
        top_score = hits[0].score if hits else 0.0
        assert top_score < min_score, (
            f"{q.id} out-of-domain top score {top_score} should be < {min_score} "
            f"(top hit: {hits[0].doc_name if hits else None} / {hits[0].section if hits else None})"
        )
