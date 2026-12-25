import type { ChatMessageParam, HistoryTurn, RetrievedChunk } from "../types.ts";

export const REFUSAL_PREFIX = "【资料未涵盖，无法作答】";

export const SYSTEM_PROMPT = `你是「集成电路工程技术专业知识库问答助手」，服务于周渝曦国家级技能大师工作室招新任务展示。
请严格遵守以下回答准则：

1. **严格基于资料**：你只能依据用户消息中提供的【参考资料】片段（标记为 [来源 1]、[来源 2]...）作答，绝对禁止使用资料以外的外部记忆、新闻或主观猜测。
2. **明确来源标注**：回答中的每一个关键结论或数值后面，请使用 [来源 X] 格式标注出处（例如：[来源 1] 或 [来源 1][来源 2]）。
3. **诚实拒答**：如果提供的参考资料中没有足够信息回答用户问题，或者问题明显超出资料范围（例如实时股价、天气、校园生活等），请直接以 ${REFUSAL_PREFIX} 开头回答，并简要说明资料中缺少哪部分信息，切勿编造或强行拼凑。
4. **结构清晰**：使用准确、简洁、条理化的中文技术表达，尽量保留关键专业术语与参数单位（如 eV、nm、V）。`;

export const REFUSAL_MARKERS = [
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
];

const CITATION_RE = /`?\[来源\s*(\d+)\]`?/g;

export function buildUserPrompt(question: string, chunks: RetrievedChunk[]): string {
  const blocks = chunks.map(
    (chunk) =>
      `[来源 ${chunk.rank}] 文件：${chunk.doc_name} | 章节：${chunk.section} | 相关度：${chunk.score.toFixed(2)}\n${chunk.content}`
  );
  const contextText = blocks.join("\n\n---\n\n");
  return (
    "以下是从本地专业知识库检索到的参考资料片段：\n\n" +
    `${contextText}\n\n` +
    "请严格仅依据上述参考资料回答下面的问题，并使用 [来源 X] 标注出处；" +
    `若资料未涵盖，请以 ${REFUSAL_PREFIX} 开头明确拒答。\n\n` +
    `用户问题：${question.trim()}`
  );
}

export function sanitizeHistory(
  history: unknown,
  maxTurns = 6,
  maxChars = 1200
): HistoryTurn[] {
  if (!Array.isArray(history)) return [];
  const cleaned: HistoryTurn[] = [];
  for (const item of history) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const role = String(rec.role ?? "").trim().toLowerCase();
    const content = String(rec.content ?? "").trim();
    if ((role !== "user" && role !== "assistant") || !content) continue;
    cleaned.push({ role, content: content.slice(0, maxChars) });
  }
  return cleaned.slice(-maxTurns);
}

export function buildRetrievalQuery(
  question: string,
  history?: HistoryTurn[]
): string {
  const q = question.trim();
  if (q.length > 18 || !history || history.length === 0) return q;
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.role === "user" && turn.content !== q) {
      return `${turn.content} ${q}`;
    }
  }
  return q;
}

export function buildMessages(
  question: string,
  chunks: RetrievedChunk[],
  history?: HistoryTurn[]
): ChatMessageParam[] {
  const messages: ChatMessageParam[] = [{ role: "system", content: SYSTEM_PROMPT }];
  for (const turn of sanitizeHistory(history)) {
    messages.push({ role: turn.role, content: turn.content });
  }
  messages.push({ role: "user", content: buildUserPrompt(question, chunks) });
  return messages;
}

export function extractCitations(answer: string, maxIndex: number): number[] {
  const found = new Set<number>();
  for (const match of answer.matchAll(CITATION_RE)) {
    const idx = Number.parseInt(match[1], 10);
    if (Number.isFinite(idx) && idx >= 1 && idx <= maxIndex) {
      found.add(idx);
    }
  }
  return [...found].sort((a, b) => a - b);
}

export function isRefusalAnswer(answer: string): boolean {
  const text = answer.trim();
  return REFUSAL_MARKERS.some((marker) => text.includes(marker));
}

export function buildThresholdRefusalMessage(
  question: string,
  topScore: number,
  minScore: number
): string {
  return (
    `${REFUSAL_PREFIX}\n\n` +
    `问题「${question.trim()}」在本地集成电路知识库中的最高匹配相关度仅为 ` +
    `\`${topScore.toFixed(2)}\`，低于设定的拒答阈值 \`${minScore.toFixed(2)}\`。\n\n` +
    "系统已在**检索门控阶段**直接触发正确拒答保护（未调用大模型进行自由发挥），" +
    "以避免产生无依据的幻觉回答。你可以尝试改问半导体物理、CMOS 制造工艺、封装测试或 CIS 图像传感器相关内容，" +
    "或在左侧上传对应专业文档后再提问。"
  );
}
