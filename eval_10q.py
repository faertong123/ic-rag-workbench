"""Standalone CLI 10-question benchmark runner for IC-RAG Workbench."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from backend.config import DATA_DIR, load_config
from backend.eval.runner import run_evaluation
from backend.llm.client import LLMClient
from backend.rag.engine import RAGEngine
from backend.rag.retriever import HybridRetriever

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


async def main_async(output_path: Path | None) -> int:
    cfg = load_config()
    retriever = HybridRetriever()
    engine = RAGEngine(retriever=retriever, llm_client=LLMClient(cfg))

    print("=" * 72)
    print("  IC-RAG 10 题自动评测基准")
    print(f"  服务商 / 模型：{cfg.provider_label} / {cfg.effective_model}")
    print(
        f"  检索参数：Top-K={cfg.top_k} | 拒答阈值={cfg.min_score:.2f} | 及格线=60%"
    )
    print("=" * 72)

    summary = await run_evaluation(engine)

    for item in summary.items:
        flag = "PASS" if item.passed else "FAIL"
        kind = "拒答测试" if item.expected_refusal else "专业问答"
        score_info = (
            f"拒答={'是' if item.refused else '否'}"
            if item.expected_refusal
            else f"要点命中={item.point_hit_rate * 100:.0f}% | 文档命中={'是' if item.doc_hit else '否'}"
        )
        print(
            f"[{flag}] {item.id} ({kind}) | {score_info} | Top1={item.top_score:.2f} | {item.latency_ms}ms"
        )
        print(f"       问题：{item.question}")
        if item.error:
            print(f"       错误：{item.error}")
        elif item.missed_points:
            print(f"       未命中：{', '.join(item.missed_points)}")

    print("-" * 72)
    gate = "通过 (>= 60%)" if summary.passed_gate else "未通过 (< 60%)"
    print(
        f"总成绩：{summary.passed}/{summary.total} "
        f"({summary.accuracy * 100:.1f}%) — {gate}"
    )
    print(
        f"资料内问答：{summary.in_domain_passed}/{summary.in_domain_total} "
        f"（Top-K 文档召回率：{summary.in_domain_doc_recall * 100:.1f}%）"
    )
    print(f"超纲题正确拒答：{summary.refusal_passed}/{summary.refusal_total}")
    print(f"平均耗时：{summary.avg_latency_ms} ms")
    print("=" * 72)

    if output_path is not None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(
            json.dumps(summary.model_dump(), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"评测报告已保存至：{output_path}")

    return 0 if summary.passed_gate else 1


def main() -> None:
    parser = argparse.ArgumentParser(description="IC-RAG 10 题自动评测脚本")
    parser.add_argument(
        "--output",
        "-o",
        type=str,
        default=str(DATA_DIR / "last_eval_report.json"),
        help="保存 JSON 评测报告路径",
    )
    args = parser.parse_args()
    out = Path(args.output) if args.output else None
    code = asyncio.run(main_async(out))
    raise SystemExit(code)


if __name__ == "__main__":
    main()
