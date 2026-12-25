import { useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  Download,
  Flame,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { askChat } from "../api";
import { GRAPH_DOMAINS, type DomainId } from "../data/knowledgeGraph";
import { BUILTIN_QUIZ_BANK, type QuizQuestion } from "../data/quizBank";
import RichText from "../utils/richText";

const WRONG_BOOK_KEY = "ic-rag-wrong-book-v1";
const OPTION_LABELS = ["A", "B", "C", "D"];

interface QuizPanelProps {
  hasKeyOrLocal: boolean;
  onOpenSettings: () => void;
}

function loadWrongIds(): string[] {
  try {
    const raw = localStorage.getItem(WRONG_BOOK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveWrongIds(ids: string[]): void {
  try {
    localStorage.setItem(WRONG_BOOK_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

function extractAiQuestion(
  rawText: string,
  domain: DomainId,
  domainLabel: string,
  sourceDoc: string
): QuizQuestion | null {
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const obj = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const q = String(obj.question ?? "").trim();
    const opts = Array.isArray(obj.options)
      ? obj.options.slice(0, 4).map((o) => String(o).trim())
      : [];
    const answerIndex = Number(obj.answerIndex);
    const explanation = String(obj.explanation ?? "").trim();
    if (
      !q ||
      opts.length !== 4 ||
      opts.some((o) => !o) ||
      !Number.isInteger(answerIndex) ||
      answerIndex < 0 ||
      answerIndex > 3
    ) {
      return null;
    }
    return {
      id: `ai-${Date.now()}`,
      domain,
      domainLabel,
      question: q,
      options: opts as [string, string, string, string],
      answerIndex,
      explanation: explanation || "依据知识库原文内容生成。",
      sourceDoc: String(obj.sourceDoc || sourceDoc),
      isAiGenerated: true,
    };
  } catch {
    return null;
  }
}

export default function QuizPanel({
  hasKeyOrLocal,
  onOpenSettings,
}: QuizPanelProps) {
  const [filter, setFilter] = useState<DomainId | "all" | "wrong">("all");
  const [extraQuestions, setExtraQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [wrongIds, setWrongIds] = useState<string[]>(loadWrongIds);
  const [streak, setStreak] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  useEffect(() => {
    saveWrongIds(wrongIds);
  }, [wrongIds]);

  const allQuestions = useMemo(
    () => [...extraQuestions, ...BUILTIN_QUIZ_BANK],
    [extraQuestions]
  );

  const visibleQuestions = useMemo(() => {
    if (filter === "all") return allQuestions;
    if (filter === "wrong") {
      return allQuestions.filter((q) => wrongIds.includes(q.id));
    }
    return allQuestions.filter((q) => q.domain === filter);
  }, [allQuestions, filter, wrongIds]);

  const answeredEntries = Object.entries(answers);
  const totalAnswered = answeredEntries.length;
  const totalCorrect = answeredEntries.filter(([id, idx]) => {
    const q = allQuestions.find((item) => item.id === id);
    return q && q.answerIndex === idx;
  }).length;
  const accuracy =
    totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

  function handleAnswer(q: QuizQuestion, idx: number) {
    if (answers[q.id] !== undefined) return;
    setAnswers((prev) => ({ ...prev, [q.id]: idx }));
    if (idx === q.answerIndex) {
      setStreak((s) => s + 1);
      setWrongIds((prev) => prev.filter((id) => id !== q.id));
    } else {
      setStreak(0);
      setWrongIds((prev) => (prev.includes(q.id) ? prev : [...prev, q.id]));
    }
  }

  function handleResetSession() {
    setAnswers({});
    setStreak(0);
  }

  function handleClearWrongBook() {
    setWrongIds([]);
  }

  function handleExportWrongBook() {
    const wrongList = allQuestions.filter((q) => wrongIds.includes(q.id));
    if (wrongList.length === 0) return;
    const lines: string[] = [
      "# IC-RAG Workbench 错题复习本",
      "",
      `导出时间：${new Date().toLocaleString("zh-CN")} · 共 ${wrongList.length} 题`,
      "",
      "---",
      "",
    ];
    wrongList.forEach((q, idx) => {
      lines.push(`## ${idx + 1}. [${q.domainLabel}] ${q.question}`, "");
      q.options.forEach((opt, oi) => {
        lines.push(`- ${OPTION_LABELS[oi]}. ${opt}`);
      });
      lines.push(
        "",
        `**正确答案：** ${OPTION_LABELS[q.answerIndex]}`,
        "",
        `**解析：** ${q.explanation}`,
        "",
        `> 来源：\`${q.sourceDoc}\``,
        "",
        "---",
        ""
      );
    });
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ic-rag-wrong-book-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleGenerateAiQuiz() {
    if (!hasKeyOrLocal) {
      onOpenSettings();
      return;
    }
    setGenerating(true);
    setGenError(null);

    const targetDomainMeta =
      filter !== "all" && filter !== "wrong"
        ? GRAPH_DOMAINS.find((d) => d.id === filter) ?? GRAPH_DOMAINS[0]
        : GRAPH_DOMAINS[Math.floor(Math.random() * GRAPH_DOMAINS.length)];

    const prompt =
      `请严格依据知识库中关于「${targetDomainMeta.label}」的内容，出一道高质量单项选择题，` +
      `只返回一个合法 JSON 对象（不要多余文字），格式如下：` +
      `{"question":"题干","options":["选项A","选项B","选项C","选项D"],"answerIndex":0,"explanation":"基于资料的简要解析"}`;

    try {
      const resp = await askChat(prompt);
      if (resp.refused) {
        setGenError("当前主题未能检索到足够资料来生成题目，请先切换领域或重试。");
        return;
      }
      const parsed = extractAiQuestion(
        resp.answer,
        targetDomainMeta.id,
        targetDomainMeta.label,
        resp.sources[0]?.doc_name || targetDomainMeta.doc
      );
      if (!parsed) {
        setGenError("模型返回格式未能解析为选择题，请重试一次。");
        return;
      }
      setExtraQuestions((prev) => [parsed, ...prev]);
      if (filter === "wrong") setFilter("all");
    } catch (err) {
      setGenError(err instanceof Error ? err.message : "AI 出题失败");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="quiz-view">
      <div className="eval-header-bar">
        <div>
          <h2>
            <BookOpenCheck size={20} className="text-primary" />
            <span>集电专业刷题与错题本</span>
          </h2>
          <p className="eval-subtitle">
            内置 {BUILTIN_QUIZ_BANK.length} 道基于 10 篇专业讲义的离线单选题（免 Key 可刷），也可让 AI 依据资料现场出题。
          </p>
        </div>
        <div className="eval-actions">
          <button
            type="button"
            className="ghost-btn-bordered"
            onClick={handleResetSession}
            disabled={totalAnswered === 0}
          >
            <RotateCcw size={14} />
            <span>重置作答</span>
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={handleGenerateAiQuiz}
            disabled={generating}
          >
            {generating ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <Sparkles size={15} />
            )}
            <span>{generating ? "AI 出题中..." : "AI 现场出题"}</span>
          </button>
        </div>
      </div>

      {genError && <div className="inline-error">{genError}</div>}

      <div className="metrics-grid">
        <div className="metric-card accent">
          <div className="metric-label">本轮正确率</div>
          <div className="metric-value tabular">
            {totalAnswered > 0 ? `${accuracy}%` : "—"}
          </div>
          <div className="metric-sub tabular">
            答对 {totalCorrect} / {totalAnswered} 题
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-label">当前连对</div>
          <div className="metric-value tabular quiz-streak">
            <Flame size={20} className="text-primary" />
            <span>{streak}</span>
          </div>
          <div className="metric-sub">连续答对计数</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">题库总数</div>
          <div className="metric-value tabular">{allQuestions.length}</div>
          <div className="metric-sub">含 {extraQuestions.length} 道 AI 现场题</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">本地错题本</div>
          <div className="metric-value tabular">{wrongIds.length}</div>
          <div className="metric-sub">
            答对后自动移出
          </div>
        </div>
      </div>

      <div className="kg-domain-pills">
        <button
          type="button"
          className={`kg-filter-pill ${filter === "all" ? "active" : ""}`}
          onClick={() => setFilter("all")}
        >
          全部题目（{allQuestions.length}）
        </button>
        {GRAPH_DOMAINS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`kg-filter-pill ${filter === d.id ? "active" : ""}`}
            onClick={() => setFilter(d.id)}
          >
            <span className="kg-dot" style={{ background: d.color }} />
            <span>{d.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`kg-filter-pill ${filter === "wrong" ? "active" : ""}`}
          onClick={() => setFilter("wrong")}
        >
          错题本（{wrongIds.length}）
        </button>
        {filter === "wrong" && wrongIds.length > 0 && (
          <>
            <button
              type="button"
              className="ghost-btn"
              onClick={handleExportWrongBook}
              title="导出错题复习卡片为 Markdown"
            >
              <Download size={13} />
              <span>导出错题</span>
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={handleClearWrongBook}
            >
              <Trash2 size={13} />
              <span>清空错题</span>
            </button>
          </>
        )}
      </div>

      <div className="quiz-list">
        {visibleQuestions.length === 0 ? (
          <div className="quiz-empty">
            {filter === "wrong"
              ? "太棒啦，当前错题本为空！"
              : "当前筛选下暂无题目。"}
          </div>
        ) : (
          visibleQuestions.map((q, qIdx) => {
            const chosen = answers[q.id];
            const isAnswered = chosen !== undefined;
            const isCorrect = isAnswered && chosen === q.answerIndex;

            return (
              <div
                key={q.id}
                className={`quiz-card ${
                  isAnswered ? (isCorrect ? "correct" : "wrong") : ""
                }`}
              >
                <div className="quiz-card-head">
                  <span className="eval-id tabular">#{qIdx + 1}</span>
                  <span className="eval-type-badge normal">{q.domainLabel}</span>
                  {q.isAiGenerated && (
                    <span className="eval-type-badge refusal">
                      <Sparkles size={10} /> AI 现场题
                    </span>
                  )}
                  <span className="quiz-source">{q.sourceDoc}</span>
                </div>

                <div className="quiz-question">
                  <RichText content={q.question} compact />
                </div>

                <div className="quiz-options">
                  {q.options.map((opt, oi) => {
                    const isPicked = chosen === oi;
                    const isRightOpt = oi === q.answerIndex;
                    let cls = "quiz-opt-btn";
                    if (isAnswered) {
                      if (isRightOpt) cls += " right";
                      else if (isPicked) cls += " picked-wrong";
                    }
                    return (
                      <button
                        key={oi}
                        type="button"
                        className={cls}
                        onClick={() => handleAnswer(q, oi)}
                        disabled={isAnswered}
                      >
                        <span className="quiz-opt-letter">{OPTION_LABELS[oi]}</span>
                        <span className="quiz-opt-text">{opt}</span>
                        {isAnswered && isRightOpt && (
                          <CheckCircle2 size={15} className="text-success" />
                        )}
                        {isAnswered && isPicked && !isRightOpt && (
                          <XCircle size={15} className="text-danger" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {isAnswered && (
                  <div className="quiz-explain">
                    <strong>{isCorrect ? "回答正确 ✓" : `回答有误 · 正确答案 ${OPTION_LABELS[q.answerIndex]}`}</strong>
                    <p>{q.explanation}</p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
