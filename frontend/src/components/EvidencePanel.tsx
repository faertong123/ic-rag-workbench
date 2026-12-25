import { type CSSProperties, useEffect, useRef } from "react";
import { AlertTriangle, FileSearch, Layers, ShieldCheck, X } from "lucide-react";
import type { RetrievedChunk } from "../types";
import RichText from "../utils/richText";

interface EvidencePanelProps {
  sources: RetrievedChunk[];
  topScore: number;
  minScore: number;
  citedIndices: number[];
  refused?: boolean;
  refusalReason?: string | null;
  highlightedIndex: number | null;
  onSelectChunk: (index: number) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function EvidencePanel({
  sources,
  topScore,
  minScore,
  citedIndices,
  refused,
  refusalReason,
  highlightedIndex,
  onSelectChunk,
  mobileOpen = false,
  onCloseMobile,
}: EvidencePanelProps) {
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (highlightedIndex != null && cardRefs.current[highlightedIndex]) {
      cardRefs.current[highlightedIndex]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [highlightedIndex]);

  const gatePassed = sources.length > 0 && topScore >= minScore;

  return (
    <aside className={`evidence-panel ${mobileOpen ? "mobile-open" : ""}`}>
      <div className="panel-header">
        <div className="panel-title-row">
          <FileSearch size={16} className="text-primary" />
          <span>检索溯源与证据</span>
        </div>
        <div className="panel-header-actions">
          {sources.length > 0 && (
            <span
              className={`gate-badge tabular ${gatePassed ? "pass" : "block"}`}
            >
              {gatePassed ? (
                <>
                  <ShieldCheck size={12} /> Top1 {topScore.toFixed(2)} ≥{" "}
                  {minScore.toFixed(2)}
                </>
              ) : (
                <>
                  <AlertTriangle size={12} /> Top1 {topScore.toFixed(2)} &lt;{" "}
                  {minScore.toFixed(2)}
                </>
              )}
            </span>
          )}
          {onCloseMobile && (
            <button
              type="button"
              className="icon-btn mobile-only-close"
              onClick={onCloseMobile}
              aria-label="关闭检索溯源"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {sources.length === 0 ? (
        <div className="evidence-empty">
          <Layers size={28} className="text-muted" />
          <p className="evidence-empty-title">等待提问触发 RAG 检索</p>
          <p className="evidence-empty-desc">
            发送问题后，这里将实时展示混合检索召回的 Top-K
            原文片段、综合相关度评分、命中术语与拒答阈值判定。
          </p>
        </div>
      ) : (
        <div className="evidence-list">
          {refused && refusalReason === "retrieval_below_threshold" && (
            <div className="refusal-explainer">
              <AlertTriangle size={15} />
              <div>
                <strong>检索门控已拦截</strong>
                <p>
                  最高相关度未达到阈值 {minScore.toFixed(2)}，已跳过大模型调用，从源头杜绝幻觉回答。
                </p>
              </div>
            </div>
          )}

          {sources.map((src, idx) => {
            const isCited = citedIndices.includes(src.rank);
            const isHighlighted = highlightedIndex === src.rank;
            const scorePct = Math.min(100, Math.round(src.score * 100));
            const thresholdPct = Math.min(100, Math.round(minScore * 100));

            return (
              <div
                key={src.chunk_id}
                ref={(el) => {
                  cardRefs.current[src.rank] = el;
                }}
                style={{ "--stagger-i": idx } as CSSProperties}
                onClick={() => onSelectChunk(src.rank)}
                className={`evidence-card ${isCited ? "cited" : ""} ${
                  isHighlighted ? "flash" : ""
                }`}
              >
                <div className="evidence-card-top">
                  <div className="evidence-badges">
                    <span className={`source-pill ${isCited ? "amber" : ""}`}>
                      来源 {src.rank}
                    </span>
                    {isCited && <span className="cited-label">已引用</span>}
                  </div>
                  <span className="score-num tabular">
                    {src.score.toFixed(2)}
                  </span>
                </div>

                <div className="score-track" title={`拒答阈值：${minScore.toFixed(2)}`}>
                  <div
                    className={`score-fill ${
                      src.score >= minScore ? "above" : "below"
                    }`}
                    style={{ width: `${scorePct}%` }}
                  />
                  <div
                    className="threshold-tick"
                    style={{ left: `${thresholdPct}%` }}
                  />
                </div>

                <div className="evidence-meta">
                  <div className="evidence-doc">{src.doc_name}</div>
                  <div className="evidence-section">{src.section}</div>
                </div>

                <div className="evidence-content">
                  <RichText
                    content={src.content}
                    highlightTerms={src.matched_terms}
                    compact
                  />
                </div>

                <div className="evidence-stats tabular">
                  <span>BM25 {src.bm25_score.toFixed(2)}</span>
                  <span>字形 {src.char_sim.toFixed(2)}</span>
                  <span>覆盖 {Math.round(src.coverage * 100)}%</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
