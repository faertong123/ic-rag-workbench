import { useEffect, useState } from "react";
import {
  BookOpen,
  Cpu,
  FileCode2,
  FileText,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { deleteDoc, fetchDocDetail, uploadDoc } from "../api";
import type { DocumentDetail, DocumentSummary } from "../types";
import RichText from "../utils/richText";

interface SidebarDocsProps {
  docs: DocumentSummary[];
  onRefresh: () => Promise<void>;
  isCloudMode?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function SidebarDocs({
  docs,
  onRefresh,
  isCloudMode = false,
  mobileOpen = false,
  onCloseMobile,
}: SidebarDocsProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentDetail | null>(null);
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);

  useEffect(() => {
    if (!previewDoc) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setPreviewDoc(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [previewDoc]);

  const totalChunks = docs.reduce((sum, d) => sum + d.chunk_count, 0);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      await uploadDoc(file);
      await onRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
    }
  }

  async function handlePreview(docId: string) {
    setLoadingDocId(docId);
    try {
      const detail = await fetchDocDetail(docId);
      setPreviewDoc(detail);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "读取文档失败");
    } finally {
      setLoadingDocId(null);
    }
  }

  async function handleDelete(e: React.MouseEvent, docId: string) {
    e.stopPropagation();
    if (!window.confirm(`确认从知识库中删除「${docId}」吗？`)) return;
    try {
      await deleteDoc(docId);
      if (previewDoc?.doc_id === docId) setPreviewDoc(null);
      await onRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "删除失败");
    }
  }

  return (
    <aside className={`sidebar-docs ${mobileOpen ? "mobile-open" : ""}`}>
      <div className="panel-header">
        <div className="panel-title-row">
          <BookOpen size={16} className="text-primary" />
          <span>专业知识库</span>
        </div>
        <div className="panel-header-actions">
          <span className="meta-badge tabular">
            {docs.length} 份 · {totalChunks} 片
          </span>
          {onCloseMobile && (
            <button
              type="button"
              className="icon-btn mobile-only-close"
              onClick={onCloseMobile}
              aria-label="关闭知识库"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="docs-upload-area">
        <label className={`upload-btn ${uploading ? "disabled" : ""}`}>
          <Upload size={14} />
          <span>
            {uploading
              ? "正在解析入库..."
              : isCloudMode
                ? "上传专业资料 (.md/.txt)"
                : "上传专业资料 (.md/.txt/.pdf)"}
          </span>
          <input
            type="file"
            accept={isCloudMode ? ".md,.txt" : ".md,.txt,.pdf"}
            onChange={handleFileChange}
            disabled={uploading}
            hidden
          />
        </label>
        {uploadError && <div className="inline-error">{uploadError}</div>}
      </div>

      <div className="docs-list">
        {docs.map((doc) => (
          <div
            key={doc.doc_id}
            className="doc-card"
            onClick={() => handlePreview(doc.doc_id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handlePreview(doc.doc_id);
              }
            }}
            role="button"
            tabIndex={0}
          >
            <div className="doc-card-icon">
              {doc.extension === ".md" ? (
                <FileCode2 size={16} />
              ) : (
                <FileText size={16} />
              )}
            </div>
            <div className="doc-card-body">
              <div className="doc-card-title" title={doc.title}>
                {doc.title}
              </div>
              <div className="doc-card-meta tabular">
                <span className="doc-tag">
                  {doc.is_builtin ? "内置" : "自定义"}
                </span>
                <span>{doc.chunk_count} 切片</span>
                <span>{(doc.char_count / 1000).toFixed(1)}k 字</span>
              </div>
            </div>
            {!doc.is_builtin && (
              <button
                className="icon-btn danger"
                onClick={(e) => handleDelete(e, doc.doc_id)}
                title="删除文档"
              >
                <Trash2 size={14} />
              </button>
            )}
            {loadingDocId === doc.doc_id && <span className="mini-spinner" />}
          </div>
        ))}
      </div>

      <div className="sidebar-footer">
        <Cpu size={14} className="text-muted" />
        <span>集成电路 × 光电传感 混合检索索引已就绪</span>
      </div>

      {previewDoc && (
        <div
          className="modal-backdrop"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="modal-card modal-wide"
            role="dialog"
            aria-modal="true"
            aria-label={previewDoc.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3>{previewDoc.title}</h3>
                <p className="modal-subtitle tabular">
                  {previewDoc.filename} · {previewDoc.chunk_count} 个检索切片 ·{" "}
                  {previewDoc.char_count} 字符
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => setPreviewDoc(null)}
                aria-label="关闭"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body chunk-preview-list">
              {previewDoc.chunks.map((ch, idx) => (
                <div key={ch.chunk_id} className="chunk-preview-item">
                  <div className="chunk-preview-head">
                    <span className="source-pill">切片 #{idx + 1}</span>
                    <span className="chunk-section">{ch.section}</span>
                    <span className="tabular text-muted">{ch.char_count} 字</span>
                  </div>
                  <div className="chunk-preview-text">
                    <RichText content={ch.content} compact />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
