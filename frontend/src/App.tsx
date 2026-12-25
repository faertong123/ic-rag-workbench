import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  BookOpenCheck,
  Cpu,
  Info,
  MessageSquare,
  Moon,
  Network,
  Settings,
  Sun,
  Trophy,
} from "lucide-react";
import { fetchConfig, fetchDocs, saveConfig, streamChat } from "./api";
import ChatPanel from "./components/ChatPanel";
import EvalPanel from "./components/EvalPanel";
import EvidencePanel from "./components/EvidencePanel";
import InfoModal from "./components/InfoModal";
import KnowledgeGraphPanel from "./components/KnowledgeGraphPanel";
import QuizPanel from "./components/QuizPanel";
import SettingsModal from "./components/SettingsModal";
import SidebarDocs from "./components/SidebarDocs";
import {
  getThinkingTierLabel,
  type ChatMessage,
  type DocumentSummary,
  type PublicConfig,
  type RetrievedChunk,
  type ThinkingLevel,
} from "./types";

function getInitialTheme(): "light" | "dark" {
  if (typeof document !== "undefined") {
    const t = document.documentElement.dataset.theme;
    if (t === "dark" || t === "light") return t;
  }
  return "dark";
}

type AppMode = "chat" | "graph" | "quiz" | "eval";

const MODE_ORDER: AppMode[] = ["chat", "graph", "quiz", "eval"];

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(getInitialTheme);
  const [mode, setMode] = useState<AppMode>("chat");
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [docs, setDocs] = useState<DocumentSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [highlightedSourceIdx, setHighlightedSourceIdx] = useState<number | null>(
    null
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<"docs" | "evidence" | null>(
    null
  );
  const abortRef = useRef<AbortController | null>(null);
  const citeTimerRef = useRef<number | null>(null);
  const themeTransitioningRef = useRef(false);

  useEffect(() => {
    return () => {
      if (citeTimerRef.current !== null) {
        window.clearTimeout(citeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!mobileDrawer) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileDrawer(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawer]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("ic-rag-theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const loadDocs = useCallback(async () => {
    const list = await fetchDocs();
    setDocs(list);
  }, []);

  useEffect(() => {
    fetchConfig().then(setConfig).catch(() => {});
    loadDocs().catch(() => {});
  }, [loadDocs]);

  const activeMessage =
    messages.find((m) => m.id === selectedMsgId && m.role === "assistant") ??
    [...messages].reverse().find((m) => m.role === "assistant");

  const activeSources: RetrievedChunk[] = activeMessage?.sources ?? [];
  const activeTopScore = activeMessage?.top_score ?? 0;
  const activeMinScore = activeMessage?.min_score ?? config?.min_score ?? 0.18;
  const activeCited = activeMessage?.cited_indices ?? [];

  const hasKeyOrLocal = config
    ? (!config.requires_key || config.has_api_key) && Boolean(config.model)
    : true;
  const setupIssue: "key" | "model" | null = !config
    ? null
    : config.requires_key && !config.has_api_key
      ? "key"
      : !config.model
        ? "model"
        : null;

  async function handleSend(question: string) {
    if (busy) return;
    const userId = `u-${Date.now()}`;
    const assistantId = `a-${Date.now() + 1}`;
    const controller = new AbortController();
    abortRef.current = controller;

    setMessages((prev) => [
      ...prev,
      { id: userId, role: "user", content: question },
      {
        id: assistantId,
        role: "assistant",
        content: "",
        streaming: true,
        sources: [],
        cited_indices: [],
      },
    ]);
    setSelectedMsgId(assistantId);
    setHighlightedSourceIdx(null);
    setBusy(true);

    const historyPayload = messages
      .filter((m) => !m.error && !m.streaming && m.content.trim())
      .slice(-6)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1200),
      }));

    try {
      await streamChat(
        question,
        {
          onRetrieval: (payload) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      sources: payload.sources,
                      top_score: payload.top_score,
                      min_score: payload.min_score,
                    }
                  : m
              )
            );
          },
          onDelta: (delta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + delta } : m
              )
            );
          },
          onDone: (resp) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: resp.answer,
                      sources: resp.sources,
                      cited_indices: resp.cited_indices,
                      refused: resp.refused,
                      refusal_reason: resp.refusal_reason,
                      top_score: resp.top_score,
                      min_score: resp.min_score,
                      provider: resp.provider,
                      model: resp.model,
                      latency_ms: resp.latency_ms,
                      llm_called: resp.llm_called,
                      streaming: false,
                    }
                  : m
              )
            );
          },
          onError: (errMsg) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, error: errMsg, streaming: false }
                  : m
              )
            );
          },
        },
        controller.signal,
        historyPayload
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: m.content
                    ? `${m.content}\n\n（已手动停止生成）`
                    : "（已手动停止生成）",
                  streaming: false,
                }
              : m
          )
        );
      } else {
        const errMsg = err instanceof Error ? err.message : "请求异常";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, error: errMsg, streaming: false } : m
          )
        );
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleToggleTheme(e: React.MouseEvent<HTMLButtonElement>) {
    const nextTheme: "light" | "dark" = theme === "dark" ? "light" : "dark";
    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => {
        ready: Promise<void>;
        finished: Promise<void>;
      };
    };

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (!doc.startViewTransition || reduceMotion) {
      setTheme(nextTheme);
      return;
    }

    if (themeTransitioningRef.current) {
      return;
    }
    themeTransitioningRef.current = true;

    const rect = e.currentTarget.getBoundingClientRect();
    const x =
      e.clientX > 0 && e.clientY > 0
        ? e.clientX
        : rect.left + rect.width / 2;
    const y =
      e.clientX > 0 && e.clientY > 0
        ? e.clientY
        : rect.top + rect.height / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const root = document.documentElement;
    const isToLight = nextTheme === "light";
    root.style.setProperty("--vt-x", `${x}px`);
    root.style.setProperty("--vt-y", `${y}px`);
    root.style.setProperty("--vt-r", `${endRadius}px`);
    root.dataset.themeTransition = isToLight ? "to-light" : "to-dark";

    const transition = doc.startViewTransition(() => {
      root.dataset.theme = nextTheme;
      flushSync(() => setTheme(nextTheme));
    });

    transition.finished.finally(() => {
      delete root.dataset.themeTransition;
      themeTransitioningRef.current = false;
    });
  }

  function handleClickCitation(msg: ChatMessage, sourceIndex: number) {
    setSelectedMsgId(msg.id);
    setHighlightedSourceIdx(null);
    if (typeof window !== "undefined" && window.innerWidth <= 820) {
      setMobileDrawer("evidence");
    }
    if (citeTimerRef.current !== null) {
      window.clearTimeout(citeTimerRef.current);
    }
    citeTimerRef.current = window.setTimeout(() => {
      setHighlightedSourceIdx(sourceIndex);
      citeTimerRef.current = null;
    }, 20);
  }

  function handleClear() {
    setMessages([]);
    setSelectedMsgId(null);
    setHighlightedSourceIdx(null);
  }

  async function handleQuickThinkingChange(level: ThinkingLevel) {
    if (!config) return;
    try {
      const updated = await saveConfig({
        provider: config.provider,
        thinking_level: level,
      });
      setConfig(updated);
    } catch {
      // ignore save errors during quick toggle
    }
  }

  function handleAskFromGraph(question: string) {
    setMode("chat");
    window.setTimeout(() => {
      void handleSend(question);
    }, 60);
  }

  const modeIndex = Math.max(0, MODE_ORDER.indexOf(mode));

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <div className="brand-mark">
            <Cpu size={18} />
          </div>
          <div>
            <div className="brand-name">IC-RAG Workbench</div>
            <div className="brand-sub">集成电路工程技术知识库问答助手</div>
          </div>
        </div>

        <nav
          className="mode-switch"
          data-mode={mode}
          style={
            {
              "--tab-count": MODE_ORDER.length,
              "--tab-index": modeIndex,
            } as React.CSSProperties
          }
        >
          <button
            className={`mode-btn ${mode === "chat" ? "active" : ""}`}
            onClick={() => setMode("chat")}
          >
            <MessageSquare size={14} />
            <span>智能问答</span>
          </button>
          <button
            className={`mode-btn ${mode === "graph" ? "active" : ""}`}
            onClick={() => setMode("graph")}
          >
            <Network size={14} />
            <span>知识图谱</span>
          </button>
          <button
            className={`mode-btn ${mode === "quiz" ? "active" : ""}`}
            onClick={() => setMode("quiz")}
          >
            <BookOpenCheck size={14} />
            <span>集电刷题</span>
          </button>
          <button
            className={`mode-btn ${mode === "eval" ? "active" : ""}`}
            onClick={() => setMode("eval")}
          >
            <Trophy size={14} />
            <span>20 题评测</span>
          </button>
        </nav>

        <div className="top-actions">
          <button
            className="ghost-btn-bordered icon-only-btn"
            onClick={handleToggleTheme}
            title={theme === "dark" ? "切换浅色主题" : "切换夜间主题"}
            aria-label="切换主题"
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            className={`model-pill ${!hasKeyOrLocal ? "warn" : ""}`}
            onClick={() => setShowSettings(true)}
            title="点击切换模型服务商与接口参数"
          >
            <span className={`status-dot ${hasKeyOrLocal ? "ok" : "warn"}`} />
            <span className="model-pill-text">
              {config ? config.model || "未选模型" : "加载中..."}
            </span>
            {config?.thinking_level && (
              <span className="model-tier-tag">
                {getThinkingTierLabel(config.thinking_level)}
              </span>
            )}
            <Settings size={14} />
          </button>
          <button
            className="ghost-btn-bordered"
            onClick={() => setShowInfo(true)}
            title="提示词与来源"
            aria-label="提示词与来源"
          >
            <Info size={14} />
            <span className="hide-xs">提示词与来源</span>
          </button>
        </div>
      </header>

      <main className="main-area">
        {mode === "chat" ? (
          <div key="chat" className="workbench-grid view-stage">
            {mobileDrawer && (
              <div
                className="mobile-drawer-backdrop"
                onClick={() => setMobileDrawer(null)}
              />
            )}
            <SidebarDocs
              docs={docs}
              onRefresh={loadDocs}
              isCloudMode={
                config?.deployment_mode === "cloud_byok" ||
                config?.deployment_mode === "static_web"
              }
              mobileOpen={mobileDrawer === "docs"}
              onCloseMobile={() => setMobileDrawer(null)}
            />
            <ChatPanel
              messages={messages}
              busy={busy}
              setupIssue={setupIssue}
              onSend={handleSend}
              onStop={handleStop}
              onClear={handleClear}
              onClickCitation={handleClickCitation}
              onSelectMessage={(msg) => setSelectedMsgId(msg.id)}
              selectedMessageId={activeMessage?.id ?? null}
              onOpenSettings={() => setShowSettings(true)}
              docsCount={docs.length}
              sourcesCount={activeSources.length}
              onOpenMobileDocs={() => setMobileDrawer("docs")}
              onOpenMobileEvidence={() => setMobileDrawer("evidence")}
              thinkingLevel={config?.thinking_level ?? ""}
              onChangeThinkingLevel={handleQuickThinkingChange}
              isStaticWeb={config?.deployment_mode === "static_web"}
            />
            <EvidencePanel
              sources={activeSources}
              topScore={activeTopScore}
              minScore={activeMinScore}
              citedIndices={activeCited}
              refused={activeMessage?.refused}
              refusalReason={activeMessage?.refusal_reason}
              highlightedIndex={highlightedSourceIdx}
              onSelectChunk={(idx) => setHighlightedSourceIdx(idx)}
              mobileOpen={mobileDrawer === "evidence"}
              onCloseMobile={() => setMobileDrawer(null)}
            />
          </div>
        ) : mode === "graph" ? (
          <div key="graph" className="eval-stage view-stage">
            <KnowledgeGraphPanel onAskQuestion={handleAskFromGraph} />
          </div>
        ) : mode === "quiz" ? (
          <div key="quiz" className="eval-stage view-stage">
            <QuizPanel
              hasKeyOrLocal={hasKeyOrLocal}
              onOpenSettings={() => setShowSettings(true)}
            />
          </div>
        ) : (
          <div key="eval" className="eval-stage view-stage">
            <EvalPanel
              hasKeyOrLocal={hasKeyOrLocal}
              onOpenSettings={() => setShowSettings(true)}
            />
          </div>
        )}
      </main>

      {showSettings && config && (
        <SettingsModal
          config={config}
          onClose={() => {
            setShowSettings(false);
            fetchConfig().then(setConfig).catch(() => {});
          }}
          onSaved={(next) => setConfig(next)}
        />
      )}

      {showInfo && <InfoModal onClose={() => setShowInfo(false)} />}
    </div>
  );
}
