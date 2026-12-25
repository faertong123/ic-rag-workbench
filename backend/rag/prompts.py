"""Grounded RAG prompts, citation extraction, and refusal detection."""

from __future__ import annotations

import re

from backend.schemas import RetrievedChunk

REFUSAL_PREFIX = "【资料未涵盖，无法作答】"

SYSTEM_PROMPT = f"""你是「集成电路工程技术专业知识库问答助手」，服务于周渝曦国家级技能大师工作室招新任务展示。
请严格遵守以下回答准则：

1. **严格基于资料**：你只能依据用户消息中提供的【参考资料】片段（标记为 [来源 1]、[来源 2]...）作答，绝对禁止使用资料以外的外部记忆、新闻或主观猜测。
2. **明确来源标注**：回答中的每一个关键结论或数值后面，请使用 [来源 X] 格式标注出处（例如：[来源 1] 或 [来源 1][来源 2]）。
3. **诚实拒答**：如果提供的参考资料中没有足够信息回答用户问题，或者问题明显超出资料范围（例如实时股价、天气、校园生活等），请直接以 `{REFUSAL_PREFIX}` 开头回答，并简要说明资料中缺少哪部分信息，切勿编造或强行拼凑。
4. **结构清晰**：使用准确、简洁、条理化的中文技术表达，尽量保留关键专业术语与参数单位（如 eV、nm、V）。"""

REFUSAL_MARKERS = (
    "【资料未涵盖，无法作答】",
    "【资料未涵盖",
    "资料中未提及",
    "资料未提及",
    "未在提供的资料中",
    "参考资料中未",
    "无法依据现有资料",
    "现有资料无法回答",
    "资料库未涵盖",
    "无法作答",
)

_CITATION_PATTERN = re.compile(r"\[来源\s*(\d+)\]")


def build_user_prompt(question: str, chunks: list[RetrievedChunk]) -> str:
    """Format retrieved chunks and user question into a grounded user prompt."""
    blocks: list[str] = []
    for chunk in chunks:
        blocks.append(
            f"[来源 {chunk.rank}] 文件：{chunk.doc_name} | 章节：{chunk.section} | 相关度：{chunk.score:.2f}\n"
            f"{chunk.content}"
        )
    context_text = "\n\n---\n\n".join(blocks)
    return (
        "以下是从本地专业知识库检索到的参考资料片段：\n\n"
        f"{context_text}\n\n"
        "请严格仅依据上述参考资料回答下面的问题，并使用 [来源 X] 标注出处；"
        f"若资料未涵盖，请以 {REFUSAL_PREFIX} 开头明确拒答。\n\n"
        f"用户问题：{question.strip()}"
    )


def sanitize_history(
    history: list[dict[str, str]] | None,
    max_turns: int = 6,
    max_chars: int = 1200,
) -> list[dict[str, str]]:
    """Keep up to the last max_turns valid user/assistant turns, trimmed cleanly."""
    if not history:
        return []
    cleaned: list[dict[str, str]] = []
    for turn in history:
        if not isinstance(turn, dict):
            continue
        role = str(turn.get("role") or "").strip().lower()
        content = str(turn.get("content") or "").strip()
        if role not in ("user", "assistant") or not content:
            continue
        cleaned.append({"role": role, "content": content[:max_chars]})
    return cleaned[-max_turns:]


def build_retrieval_query(
    question: str,
    history: list[dict[str, str]] | None = None,
) -> str:
    """Enrich short follow-up questions with the latest user turn for better RAG recall."""
    q = question.strip()
    if len(q) > 18 or not history:
        return q
    for turn in reversed(sanitize_history(history)):
        if turn["role"] == "user" and turn["content"] != q:
            return f"{turn['content']} {q}"
    return q


def build_messages(
    question: str,
    chunks: list[RetrievedChunk],
    history: list[dict[str, str]] | None = None,
) -> list[dict[str, str]]:
    """Build standard role-based chat messages for the LLM client."""
    messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(sanitize_history(history))
    messages.append({"role": "user", "content": build_user_prompt(question, chunks)})
    return messages


def extract_citations(answer: str, max_index: int) -> list[int]:
    """Extract sorted unique [来源 X] indices cited within an answer."""
    found: set[int] = set()
    for match in _CITATION_PATTERN.findall(answer):
        try:
            idx = int(match)
        except ValueError:
            continue
        if 1 <= idx <= max_index:
            found.add(idx)
    return sorted(found)


def is_refusal_answer(answer: str) -> bool:
    """Detect whether the LLM properly refused to answer an out-of-scope query."""
    text = answer.strip()
    return any(marker in text for marker in REFUSAL_MARKERS)


def build_threshold_refusal_message(
    question: str, top_score: float, min_score: float
) -> str:
    """Build a transparent pre-LLM refusal message when retrieval misses threshold."""
    return (
        f"{REFUSAL_PREFIX}\n\n"
        f"问题「{question.strip()}」在本地集成电路知识库中的最高匹配相关度仅为 "
        f"`{top_score:.2f}`，低于设定的拒答阈值 `{min_score:.2f}`。\n\n"
        "系统已在**检索门控阶段**直接触发正确拒答保护（未调用大模型进行自由发挥），"
        "以避免产生无依据的幻觉回答。你可以尝试改问半导体物理、CMOS 制造工艺、封装测试或 CIS 图像传感器相关内容，"
        "或在左侧上传对应专业文档后再提问。"
    )
