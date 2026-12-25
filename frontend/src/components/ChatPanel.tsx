import { type CSSProperties, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Download,
  FileSearch,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  User,
  Zap,
} from "lucide-react";
import {
  THINKING_TIER_OPTIONS,
  getThinkingTierLabel,
  type ChatMessage,
  type ThinkingLevel,
} from "../types";
import RichText from "../utils/richText";

interface ChatPanelProps {
  messages: ChatMessage[];
  busy: boolean;
  setupIssue: "key" | "model" | null;
  onSend: (question: string) => void;
  onStop: () => void;
  onClear: () => void;
  onClickCitation: (msg: ChatMessage, sourceIndex: number) => void;
  onSelectMessage: (msg: ChatMessage) => void;
  selectedMessageId: string | null;
  onOpenSettings: () => void;
  docsCount?: number;
  sourcesCount?: number;
  onOpenMobileDocs?: () => void;
  onOpenMobileEvidence?: () => void;
  thinkingLevel?: ThinkingLevel;
  onChangeThinkingLevel?: (level: ThinkingLevel) => void;
  isStaticWeb?: boolean;
}

const EXAMPLE_PROMPTS = [
  {
    tag: "半导体物理",
    text: "为什么 CMOS 互补反相器具有极低的静态功耗？",
    isRefusal: false,
  },
  {
    tag: "光刻工艺",
    text: "标准光刻工艺的五个步骤是什么？DUV 和 EUV 波长分别是多少？",
    isRefusal: false,
  },
  {
    tag: "封装测试",
    text: "CP 测试和 FT 测试有什么区别？倒装焊相比引线键合有何优势？",
    isRefusal: false,
  },
  {
    tag: "光电 × CIS",
    text: "CMOS 图像传感器中，CDS 和 BSI 工艺分别解决了什么问题？",
    isRefusal: false,
  },
  {
    tag: "拒答演示",
    text: "今天重庆电子科技职业大学食堂最受欢迎的菜品是什么？",
    isRefusal: true,
  },
];

export default function ChatPanel({
  messages,
  busy,
  setupIssue,
  onSend,
  onStop,
  onClear,
  onClickCitation,
  onSelectMessage,
  selectedMessageId,
  onOpenSettings,
  docsCount = 0,
  sourcesCount = 0,
  onOpenMobileDocs,
  onOpenMobileEvidence,
  thinkingLevel = "",
  onChangeThinkingLevel,
  isStaticWeb = false,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [tierMenuOpen, setTierMenuOpen] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tierRef = useRef<HTMLDivElement | null>(null);
  const lastMsg = messages[messages.length - 1];

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140 || !lastMsg?.streaming) {
      endRef.current?.scrollIntoView({
        behavior: lastMsg?.streaming ? "auto" : "smooth",
      });
    }
  }, [messages.length, lastMsg?.content, lastMsg?.streaming]);

  useEffect(() => {
    if (!tierMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (tierRef.current && !tierRef.current.contains(e.target as Node)) {
        setTierMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setTierMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [tierMenuOpen]);

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    const q = input.trim();
    if (!q || busy) return;
    setInput("");
    onSend(q);
  }

  async function handleCopy(e: React.MouseEvent, msg: ChatMessage) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur));
      }, 1500);
    } catch {
      // ignore clipboard error
    }
  }

  function handleExportMarkdown() {
    if (messages.length === 0) return;
    const lines: string[] = [
      "# IC-RAG Workbench 对话记录",
      "",
      `导出时间：${new Date().toLocaleString("zh-CN")}`,
      "",
      "---",
      "",
    ];
    for (const m of messages) {
      if (m.role === "user") {
        lines.push(`## 提问`, "", m.content, "");
      } else {
        lines.push(`### 回答${m.model ? `（${m.model}）` : ""}`, "");
        if (m.error) {
          lines.push(`> 错误：${m.error}`, "");
        } else {
          lines.push(m.content || "_（无内容）_", "");
          if (m.refused) {
            lines.push(`> 状态：已拒答（${m.refusal_reason || "资料未涵盖"}）`, "");
          }
          if (m.sources && m.sources.length > 0) {
            lines.push("**参考来源：**", "");
            m.sources.forEach((s, idx) => {
              lines.push(
                `- [来源 ${idx + 1}] \`${s.doc_name}\` (score: ${s.score.toFixed(3)}) — ${s.content.replace(/\s+/g, " ").slice(0, 140)}...`
              );
            });
            lines.push("");
          }
        }
        lines.push("---", "");
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ic-rag-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="chat-panel">
      <div className="panel-header">
        <div className="panel-title-row">
          <Sparkles size={16} className="text-primary" />
          <span>专业问答对话</span>
        </div>
        <div className="panel-header-actions">
          {(onOpenMobileDocs || onOpenMobileEvidence) && (
            <div className="mobile-panel-actions">
              {onOpenMobileDocs && (
                <button
                  type="button"
                  className="ghost-btn-bordered mobile-drawer-btn"
                  onClick={onOpenMobileDocs}
                  aria-label="打开知识库"
                >
                  <BookOpen size={13} />
                  <span>知识库</span>
                  <span className="mobile-count-badge tabular">{docsCount}</span>
                </button>
              )}
              {onOpenMobileEvidence && (
                <button
                  type="button"
                  className="ghost-btn-bordered mobile-drawer-btn"
                  onClick={onOpenMobileEvidence}
                  aria-label="查看检索来源"
                >
                  <FileSearch size={13} />
                  <span>来源</span>
                  {sourcesCount > 0 && (
                    <span className="mobile-count-badge tabular">
                      {sourcesCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          )}
          {messages.length > 0 && (
            <>
              <button
                type="button"
                className="ghost-btn"
                onClick={handleExportMarkdown}
                disabled={busy}
                title="导出对话与引用来源为 Markdown"
              >
                <Download size={13} />
                <span className="hide-xs">导出 MD</span>
              </button>
              <button className="ghost-btn" onClick={onClear} disabled={busy}>
                <RotateCcw size={13} />
                <span className="hide-xs">清空对话</span>
              </button>
            </>
          )}
        </div>
      </div>

      {setupIssue && (
        <div className="setup-banner">
          <div>
            <strong>
              {isStaticWeb
                ? "当前为纯浏览器离线检索模式（免 Key 即用）"
                : setupIssue === "key"
                  ? "尚未配置 API Key"
                  : "尚未选择模型"}
            </strong>
            <span>
              {isStaticWeb
                ? "知识库混合检索、溯源摘录与门控拒答可立即使用；填入支持 CORS 的自有 API Key（如 Gemini / DeepSeek）即可开启流式综合回答。"
                : setupIssue === "key"
                  ? "超纲拒答演示可直接离线触发；资料内智能问答需先填入当前服务商 Key。"
                  : "请点击右上角打开设置弹窗，拉取并选中一个模型后再开始提问。"}
            </span>
          </div>
          <button className="primary-btn-sm" onClick={onOpenSettings}>
            {isStaticWeb ? "配置 Key" : "立即配置"}
          </button>
        </div>
      )}

      <div className="chat-scroll" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="welcome-view">
            <div className="welcome-chip">
              周渝曦国家级技能大师工作室 · 02 大模型应用方向
            </div>
            <h1>集成电路工程技术本地知识库问答助手</h1>
            <p className="welcome-desc">
              基于混合检索增强（RAG）与双重防幻觉拒答机制，回答严格限定于左侧专业资料并标注可点击原文来源；支持
              Google Gemini、DeepSeek、通义千问、智谱 GLM、Kimi、MiniMax、OpenAI 兼容接口与本地 Ollama。
            </p>
            <div className="prompt-grid">
              {EXAMPLE_PROMPTS.map((item, idx) => (
                <button
                  key={item.text}
                  className={`prompt-card ${item.isRefusal ? "refusal" : ""}`}
                  style={{ "--stagger-i": idx } as CSSProperties}
                  onClick={() => onSend(item.text)}
                >
                  <span className="prompt-tag">{item.tag}</span>
                  <span className="prompt-text">{item.text}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="message-list">
            {messages.map((msg) => {
              const isAssistant = msg.role === "assistant";
              const isSelected = msg.id === selectedMessageId;

              return (
                <div
                  key={msg.id}
                  onClick={() => isAssistant && onSelectMessage(msg)}
                  className={`msg-row ${msg.role} ${
                    isAssistant && isSelected ? "selected" : ""
                  }`}
                >
                  <div
                    className={`msg-avatar ${msg.role} ${
                      isAssistant && msg.streaming ? "is-streaming" : ""
                    }`}
                  >
                    {isAssistant ? (
                      <img
                        src={`${import.meta.env.BASE_URL}gemini-color.svg`}
                        alt="Gemini"
                        className="gemini-avatar-img"
                        width={26}
                        height={26}
                      />
                    ) : (
                      <User size={18} />
                    )}
                  </div>
                  <div className="msg-bubble-wrap">
                    <div className="msg-bubble">
                      {msg.error ? (
                        <div className="msg-error">
                          <AlertTriangle size={15} />
                          <span>{msg.error}</span>
                        </div>
                      ) : msg.content ? (
                        isAssistant ? (
                          <RichText
                            content={msg.content}
                            maxSourceIndex={msg.sources?.length ?? 0}
                            onClickCitation={(idx) => onClickCitation(msg, idx)}
                          />
                        ) : (
                          <p className="msg-line">{msg.content}</p>
                        )
                      ) : msg.streaming ? (
                        <div className="typing-indicator" aria-live="polite">
                          <span className="typing-wave" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span className="typing-label">正在检索知识库并生成回答...</span>
                        </div>
                      ) : (
                        <div className="msg-error">
                          <AlertTriangle size={15} />
                          <span>模型未返回有效文本，请重试</span>
                        </div>
                      )}
                    </div>

                    {isAssistant && !msg.streaming && !msg.error && (
                      <div className="msg-meta-bar">
                        {msg.refused ? (
                          <span className="status-badge refusal">
                            <AlertTriangle size={12} />
                            {msg.refusal_reason === "retrieval_below_threshold"
                              ? "已拒答 · 检索门控拦截"
                              : "已拒答 · 资料未涵盖"}
                          </span>
                        ) : (
                          <span className="status-badge grounded">
                            <ShieldCheck size={12} />
                            已严格依据资料作答
                          </span>
                        )}
                        {msg.model && (
                          <span className="meta-text tabular">
                            {msg.model}
                          </span>
                        )}
                        {typeof msg.latency_ms === "number" && (
                          <span className="meta-text tabular">
                            {msg.latency_ms} ms
                          </span>
                        )}
                        {msg.llm_called === false && (
                          <span className="meta-text">未消耗 Token</span>
                        )}
                        {msg.content && (
                          <button
                            type="button"
                            className="copy-msg-btn"
                            onClick={(e) => handleCopy(e, msg)}
                            title="复制回答"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check size={11} /> 已复制
                              </>
                            ) : (
                              <>
                                <Copy size={11} /> 复制
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <form className="chat-composer" onSubmit={handleSubmit}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder="输入集成电路专业问题，或输入超纲问题测试拒答保护（Enter 发送，Shift+Enter 换行）"
          rows={2}
          disabled={busy}
        />
        <div className="composer-actions">
          {onChangeThinkingLevel && (
            <div className="tier-switcher" ref={tierRef}>
              <button
                type="button"
                className={`tier-trigger-btn ${thinkingLevel ? "active" : ""}`}
                onClick={() => setTierMenuOpen((v) => !v)}
                disabled={busy}
                title="快速切换思考档位（Thinking Level）"
                aria-label="切换思考档位"
                aria-expanded={tierMenuOpen}
              >
                <Zap size={13} />
                <span>{getThinkingTierLabel(thinkingLevel)}</span>
              </button>
              {tierMenuOpen && (
                <div className="tier-popover" role="menu" aria-label="选择思考档位">
                  <div className="tier-popover-title">思考档位</div>
                  {THINKING_TIER_OPTIONS.map((opt) => {
                    const active = thinkingLevel === opt.value;
                    return (
                      <button
                        key={opt.value || "default"}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={`tier-popover-item ${active ? "active" : ""}`}
                        onClick={() => {
                          onChangeThinkingLevel(opt.value);
                          setTierMenuOpen(false);
                        }}
                      >
                        <strong>{opt.label}</strong>
                        {active && <Check size={13} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {busy ? (
            <button
              type="button"
              className="send-btn stop"
              onClick={onStop}
              title="停止生成"
              aria-label="停止生成"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              className="send-btn"
              disabled={!input.trim()}
              aria-label="发送"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
