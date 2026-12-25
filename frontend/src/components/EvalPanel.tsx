import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Play,
  ShieldAlert,
  Square,
  Target,
  XCircle,
} from "lucide-react";
import { fetchEvalQuestions, streamEvaluation } from "../api";
import type { EvalItemResult, EvalQuestion, EvalSummary } from "../types";
import RichText from "../utils/richText";

interface EvalPanelProps {
  hasKeyOrLocal: boolean;
  onOpenSettings: () => void;
}

export default function EvalPanel({
  hasKeyOrLocal,
  onOpenSettings,
}: EvalPanelProps) {
  const [questions, setQuestions] = useState<EvalQuestion[]>([]);
  const [items, setItems] = useState<Record<string, EvalItemResult>>({});
  const [summary, setSummary] = useState<EvalSummary | null>(null);
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetchEvalQuestions()
      .then(setQuestions)
      .catch((err) => setError(err instanceof Error ? err.message : "加载题库失败"));
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function handleRun() {
    if (running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError(null);
    setItems({});
    setSummary(null);
    setProgressText("准备启动评测...");

    try {
      await streamEvaluation(
        {
          onStart: (total) => setProgressText(`共 ${total} 题，开始逐题评测...`),
          onProgress: (index, total, id) =>
            setProgressText(`正在评测第 ${index}/${total} 题（${id}）...`),
          onItem: (_index, _total, result) => {
            setItems((prev) => ({ ...prev, [result.id]: result }));
          },
          onSummary: (sum) => {
            setSummary(sum);
            setProgressText("");
          },
        },
        controller.signal
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setProgressText("已手动停止评测");
      } else {
        setError(err instanceof Error ? err.message : "评测运行失败");
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleExportReport() {
    if (!summary) return;
    const lines: string[] = [
      `# IC-RAG Workbench ${summary.total} 题自动评测报告`,
      "",
      `- 服务商：\`${summary.provider}\``,
      `- 模型：\`${summary.model}\``,
      `- 总答对率：**${(summary.accuracy * 100).toFixed(1)}%**（${summary.passed}/${summary.total}，及格线 60%）`,
      `- 资料内问答通过：${summary.in_domain_passed}/${summary.in_domain_total}（Top-K 文档召回率 ${(summary.in_domain_doc_recall * 100).toFixed(1)}%）`,
      `- 超纲题正确拒答：${summary.refusal_passed}/${summary.refusal_total}`,
      `- 平均单题耗时：${summary.avg_latency_ms} ms`,
      "",
      "## 逐题明细",
      "",
    ];
    for (const item of summary.items) {
      const flag = item.passed ? "PASS" : "FAIL";
      lines.push(`### ${item.id} [${flag}] · ${item.category}`);
      lines.push(`- 问题：${item.question}`);
      lines.push(
        item.expected_refusal
          ? `- 拒答结果：${item.refused ? "成功拒答" : "未能拒答"}`
          : `- 要点命中率：${(item.point_hit_rate * 100).toFixed(0)}% | 文档命中：${item.doc_hit ? "是" : "否"}`
      );
      lines.push(`- 耗时：${item.latency_ms} ms | Top-1 相关度：${item.top_score.toFixed(2)}`);
      lines.push(`- 实际回答：${item.error ? `错误：${item.error}` : item.answer}`);
      lines.push("");
    }
    const blob = new Blob([lines.join("\n")], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `IC-RAG_${summary.total}题评测报告.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const finishedItems = Object.values(items);
  const livePassed = finishedItems.filter((i) => i.passed).length;
  const liveTotal = questions.length || 20;
  const inDomainCount = questions.filter((q) => !q.expected_refusal).length || 18;
  const refusalCount = questions.filter((q) => q.expected_refusal).length || 2;
  const displayAccuracy = summary
    ? summary.accuracy * 100
    : finishedItems.length > 0
      ? (livePassed / finishedItems.length) * 100
      : 0;

  return (
    <div className="eval-view">
      <div className="eval-header-bar">
        <div>
          <h2>{liveTotal} 题自动化评测基准</h2>
          <p className="eval-subtitle">
            包含 {inDomainCount} 道集成电路与光电器件专业问答 + {refusalCount} 道超纲拒答测试，验收及格线为答对率 ≥ 60%。
          </p>
        </div>
        <div className="eval-actions">
          {summary && (
            <button className="ghost-btn-bordered" onClick={handleExportReport}>
              <Download size={14} />
              <span>导出报告</span>
            </button>
          )}
          {!hasKeyOrLocal && (
            <button className="ghost-btn" onClick={onOpenSettings}>
              先配置 API Key
            </button>
          )}
          {running ? (
            <button
              type="button"
              className="ghost-btn-bordered"
              onClick={handleStop}
            >
              <Square size={14} />
              <span>停止评测</span>
            </button>
          ) : (
            <button
              type="button"
              className="primary-btn"
              onClick={handleRun}
            >
              <Play size={15} />
              <span>一键运行 {liveTotal} 题评测</span>
            </button>
          )}
        </div>
      </div>

      {running && progressText && (
        <div className="eval-progress-bar">
          <div className="progress-track">
            <div
              className={`progress-fill ${running ? "running" : ""}`}
              style={{
                width: `${Math.round((finishedItems.length / liveTotal) * 100)}%`,
              }}
            />
          </div>
          <span className="tabular">{progressText}</span>
        </div>
      )}

      {error && <div className="inline-error">{error}</div>}

      <div className="metrics-grid">
        <div className="metric-card accent">
          <div className="metric-label">总答对率（及格线 60%）</div>
          <div className="metric-value tabular">
            {summary || finishedItems.length > 0
              ? `${displayAccuracy.toFixed(0)}%`
              : "—"}
          </div>
          <div className="metric-sub tabular">
            {summary
              ? `${summary.passed}/${summary.total} 题通过 · ${
                  summary.passed_gate ? "已达标 ✓" : "未达标"
                }`
              : `已完成 ${finishedItems.length}/${liveTotal} 题`}
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label">资料内问答通过</div>
          <div className="metric-value tabular">
            {summary
              ? `${summary.in_domain_passed}/${summary.in_domain_total}`
              : "—"}
          </div>
          <div className="metric-sub tabular">
            {summary
              ? `Top-K 文档召回 ${(summary.in_domain_doc_recall * 100).toFixed(0)}%`
              : "覆盖 10 份专业讲义"}
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label">超纲题正确拒答</div>
          <div className="metric-value tabular">
            {summary
              ? `${summary.refusal_passed}/${summary.refusal_total}`
              : "—"}
          </div>
          <div className="metric-sub">
            {summary ? "双重防幻觉保护验证" : "检索门控 + 提示词拒答"}
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-label">平均单题耗时</div>
          <div className="metric-value tabular">
            {summary ? `${summary.avg_latency_ms} ms` : "—"}
          </div>
          <div className="metric-sub">
            {summary ? summary.model : "等待评测运行"}
          </div>
        </div>
      </div>

      <div className="eval-list">
        {questions.map((q) => {
          const res = items[q.id];
          const isOpen = expandedId === q.id;

          return (
            <div
              key={q.id}
              className={`eval-item-card ${
                res ? (res.passed ? "pass" : "fail") : ""
              }`}
            >
              <button
                className="eval-item-head"
                onClick={() => setExpandedId(isOpen ? null : q.id)}
              >
                <div className="eval-item-left">
                  <span className="eval-id tabular">{q.id}</span>
                  <span
                    className={`eval-type-badge ${
                      q.expected_refusal ? "refusal" : "normal"
                    }`}
                  >
                    {q.expected_refusal ? (
                      <>
                        <ShieldAlert size={11} /> 拒答测试
                      </>
                    ) : (
                      <>
                        <Target size={11} /> {q.category}
                      </>
                    )}
                  </span>
                  <span className="eval-question-text">{q.question}</span>
                </div>
                <div className="eval-item-right tabular">
                  {res ? (
                    <>
                      <span className="eval-score-chip">
                        {res.expected_refusal
                          ? res.refused
                            ? "已拒答"
                            : "未拒答"
                          : `命中 ${Math.round(res.point_hit_rate * 100)}%`}
                      </span>
                      <span className="meta-text">{res.latency_ms}ms</span>
                      {res.passed ? (
                        <CheckCircle2 size={18} className="text-success" />
                      ) : (
                        <XCircle size={18} className="text-danger" />
                      )}
                    </>
                  ) : (
                    <span className="meta-text">待评测</span>
                  )}
                  {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </button>

              {isOpen && (
                <div className="eval-item-detail">
                  <div className="detail-grid">
                    <div>
                      <div className="detail-label">标准参考答案</div>
                      <div className="detail-text">
                        <RichText content={q.reference_answer} compact />
                      </div>
                    </div>
                    <div>
                      <div className="detail-label">模型实际回答</div>
                      <div className="detail-text">
                        {res ? (
                          res.error ? (
                            `错误：${res.error}`
                          ) : (
                            <RichText content={res.answer} compact />
                          )
                        ) : (
                          `点击上方「一键运行 ${liveTotal} 题评测」后查看实际回答。`
                        )}
                      </div>
                    </div>
                  </div>
                  {res && (
                    <div className="detail-tags">
                      <span className="meta-badge tabular">
                        Top-1 相关度 {res.top_score.toFixed(2)}
                      </span>
                      {!res.expected_refusal && (
                        <span className="meta-badge">
                          文档召回：{res.doc_hit ? "命中" : "未命中"}
                        </span>
                      )}
                      {res.cited_indices.length > 0 && (
                        <span className="meta-badge">
                          标注来源：{res.cited_indices.map((i) => `[来源 ${i}]`).join(" ")}
                        </span>
                      )}
                      {res.matched_points.map((pt) => (
                        <span key={pt} className="pt-chip hit">
                          ✓ {pt}
                        </span>
                      ))}
                      {res.missed_points.map((pt) => (
                        <span key={pt} className="pt-chip miss">
                          ✗ {pt}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
