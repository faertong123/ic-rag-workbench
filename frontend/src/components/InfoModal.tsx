import { useEffect, useState } from "react";
import { ExternalLink, Shield, Sparkles, X } from "lucide-react";
import { fetchPromptInfo } from "../api";
import type { PromptInfo } from "../types";
import RichText from "../utils/richText";

interface InfoModalProps {
  onClose: () => void;
}

export default function InfoModal({ onClose }: InfoModalProps) {
  const [tab, setTab] = useState<"prompt" | "attribution">("prompt");
  const [info, setInfo] = useState<PromptInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    fetchPromptInfo()
      .then(setInfo)
      .catch((err) =>
        setLoadError(err instanceof Error ? err.message : "加载提示词信息失败")
      );
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isSafeUrl = (url: string) => /^https?:\/\//i.test(url.trim());

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="提示词约束与来源声明"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3>提示词约束与来源声明</h3>
            <p className="modal-subtitle">
              透明展示防幻觉 System Prompt、双重拒答机制及任务要求的模型与参考来源。
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs">
          <button
            className={`tab-btn ${tab === "prompt" ? "active" : ""}`}
            onClick={() => setTab("prompt")}
          >
            <Shield size={14} /> 提示词与防幻觉策略
          </button>
          <button
            className={`tab-btn ${tab === "attribution" ? "active" : ""}`}
            onClick={() => setTab("attribution")}
          >
            <Sparkles size={14} /> 模型与参考来源声明
          </button>
        </div>

        <div className="modal-body">
          {loadError ? (
            <div className="inline-error">{loadError}</div>
          ) : !info ? (
            <p className="text-muted">加载中...</p>
          ) : tab === "prompt" ? (
            <div className="info-stack">
              <div className="info-box">
                <div className="detail-label">混合检索公式</div>
                <p className="detail-text">{info.retrieval_strategy}</p>
              </div>
              <div className="layer-grid">
                {info.dual_refusal_layers.map((layer) => (
                  <div key={layer.layer} className="info-box">
                    <div className="detail-label">{layer.layer}</div>
                    <p className="detail-text">{layer.description}</p>
                  </div>
                ))}
              </div>
              <div className="info-box">
                <div className="detail-label">当前 System Prompt 原文</div>
                <div className="prompt-rich">
                  <RichText content={info.system_prompt} compact />
                </div>
              </div>
            </div>
          ) : (
            <div className="info-stack">
              {info.attribution.map((item) => (
                <div key={item.name} className="info-box">
                  <div className="attrib-head">
                    <span className="source-pill">{item.category}</span>
                    <strong>{item.name}</strong>
                    {item.url && isSafeUrl(item.url) && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="attrib-link"
                      >
                        文档 <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                  <p className="detail-text">{item.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
