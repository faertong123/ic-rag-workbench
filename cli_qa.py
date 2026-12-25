"""Standalone CLI Q&A script for IC-RAG Workbench (basic task compliance)."""

from __future__ import annotations

import argparse
import asyncio
import sys

from backend.config import load_config
from backend.llm.client import LLMClient, LLMError
from backend.rag.engine import RAGEngine
from backend.rag.retriever import HybridRetriever

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


async def ask_once(engine: RAGEngine, question: str) -> None:
    print(f"\n问题：{question}")
    print("-" * 64)
    try:
        resp = await engine.ask(question)
    except LLMError as exc:
        print(f"[错误] {exc}")
        return

    print("检索命中片段：")
    for src in resp.sources:
        print(
            f"  [来源 {src.rank}] {src.doc_name} | {src.section} | 相关度 {src.score:.2f}"
        )

    status = (
        f"触发拒答保护（{resp.refusal_reason}）"
        if resp.refused
        else "已严格依据资料作答"
    )
    print(f"\n状态：{status} | 耗时：{resp.latency_ms} ms | 模型：{resp.model}")
    print("\n回答：")
    print(resp.answer)
    if resp.cited_indices:
        cites = ", ".join(f"[来源 {i}]" for i in resp.cited_indices)
        print(f"\n引用出处：{cites}")
    print("-" * 64)


async def interactive_loop(engine: RAGEngine) -> None:
    print("=" * 64)
    print("  IC-RAG 命令行本地问答助手")
    print(f"  模型：{engine.config.provider_label} / {engine.config.effective_model}")
    print(
        f"  知识库：{len(engine.retriever.list_documents())} 份文档 / {len(engine.retriever.chunks)} 个片段"
    )
    print("  输入问题后回车提问，输入 exit / quit 退出")
    print("=" * 64)

    while True:
        try:
            q = input("\n请输入问题 > ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\n已退出。")
            break
        if not q:
            continue
        if q.lower() in {"exit", "quit", "q"}:
            print("已退出。")
            break
        await ask_once(engine, q)


def main() -> None:
    parser = argparse.ArgumentParser(description="IC-RAG 命令行本地知识库问答助手")
    parser.add_argument("--question", "-q", type=str, help="单次提问内容")
    args = parser.parse_args()

    cfg = load_config()
    retriever = HybridRetriever()
    engine = RAGEngine(retriever=retriever, llm_client=LLMClient(cfg))

    if args.question:
        asyncio.run(ask_once(engine, args.question))
    else:
        asyncio.run(interactive_loop(engine))


if __name__ == "__main__":
    main()
