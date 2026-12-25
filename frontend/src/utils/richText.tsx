import { type ReactNode, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { Check, Copy } from "lucide-react";

interface RichTextProps {
  content: string;
  highlightTerms?: string[];
  maxSourceIndex?: number;
  onClickCitation?: (sourceIndex: number) => void;
  compact?: boolean;
}

function KatexFormula({ expr, display }: { expr: string; display: boolean }) {
  if (expr.length > 2000) {
    return <code className="inline-code">{expr.slice(0, 120)}…</code>;
  }
  try {
    const html = katex.renderToString(expr.trim(), {
      displayMode: display,
      throwOnError: false,
      strict: "ignore",
      trust: false,
      maxSize: 10,
      maxExpand: 200,
    });
    return display ? (
      <div
        className="katex-block"
        // Safe: KaTeX runs with trust: false and strict escaping
        dangerouslySetInnerHTML={{ __html: html }}
      />
    ) : (
      <span
        className="math-inline"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  } catch {
    return <code className="inline-code">{expr}</code>;
  }
}

function highlightPlainText(
  text: string,
  highlightTerms: string[] | undefined,
  keyPrefix: string
): ReactNode {
  if (!highlightTerms || highlightTerms.length === 0 || !text) {
    return text;
  }
  const unique = Array.from(
    new Set(highlightTerms.map((t) => t.trim()).filter((t) => t.length >= 2))
  ).sort((a, b) => b.length - a.length);

  if (unique.length === 0) return text;

  const escaped = unique
    .slice(0, 12)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);

  return parts.map((part, i) => {
    const isHit = unique.some((t) => t.toLowerCase() === part.toLowerCase());
    return isHit ? (
      <mark key={`${keyPrefix}-h-${i}`} className="term-mark">
        {part}
      </mark>
    ) : (
      <span key={`${keyPrefix}-t-${i}`}>{part}</span>
    );
  });
}

function isLikelyMath(inner: string): boolean {
  const s = inner.trim();
  if (!s) return false;
  if (/^\d+(?:[.,]\d+)?$/.test(s)) return false;
  return /[\\_=^a-zA-Z]/.test(s);
}

function renderInline(
  text: string,
  opts: {
    highlightTerms?: string[];
    maxSourceIndex: number;
    onClickCitation?: (idx: number) => void;
    keyPrefix: string;
  }
): ReactNode[] {
  const tokenRegex =
    /(`?\[来源\s*\d+\]`?|\*\*[^*\n]+?\*\*|`[^`\n]+`|\$(?!\s)[^$\n]+?(?<!\s)\$)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, i) => {
    if (!part) return null;
    const key = `${opts.keyPrefix}-${i}`;

    const citeMatch = part.match(/^`?\[来源\s*(\d+)\]`?$/);
    if (citeMatch && opts.onClickCitation) {
      const idx = Number(citeMatch[1]);
      if (idx >= 1 && idx <= opts.maxSourceIndex) {
        return (
          <button
            key={key}
            type="button"
            className="citation-pill"
            onClick={(e) => {
              e.stopPropagation();
              opts.onClickCitation?.(idx);
            }}
            title={`定位到右侧 [来源 ${idx}] 原文`}
          >
            来源 {idx}
          </button>
        );
      }
    }

    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      const inner = part.slice(2, -2);
      return (
        <strong key={key}>
          {renderInline(inner, { ...opts, keyPrefix: `${key}-b` })}
        </strong>
      );
    }

    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={key} className="inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
      const inner = part.slice(1, -1);
      if (isLikelyMath(inner)) {
        return <KatexFormula key={key} expr={inner} display={false} />;
      }
    }

    return (
      <span key={key}>
        {highlightPlainText(part, opts.highlightTerms, key)}
      </span>
    );
  });
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="rt-code-block">
      <div className="rt-code-head">
        <span className="rt-code-lang">{lang || "code"}</span>
        <button
          type="button"
          className="rt-code-copy"
          onClick={handleCopy}
          aria-label="复制代码"
        >
          {copied ? (
            <>
              <Check size={12} /> 已复制
            </>
          ) : (
            <>
              <Copy size={12} /> 复制
            </>
          )}
        </button>
      </div>
      <pre className="rt-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = parseTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export default function RichText({
  content,
  highlightTerms,
  maxSourceIndex = 0,
  onClickCitation,
  compact = false,
}: RichTextProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const inlineOpts = { highlightTerms, maxSourceIndex, onClickCitation };
  const blocks: ReactNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Display math block: $$ ... $$ (single-line or multi-line)
    if (trimmed.startsWith("$$")) {
      if (trimmed.endsWith("$$") && trimmed.length > 4) {
        blocks.push(
          <KatexFormula key={`math-${i}`} expr={trimmed.slice(2, -2)} display />
        );
        i += 1;
        continue;
      }
      const mathLines: string[] = [trimmed.slice(2)];
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith("$$")) {
        mathLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        mathLines.push(lines[i].trim().slice(0, -2));
        i += 1;
      }
      blocks.push(
        <KatexFormula key={`math-${i}`} expr={mathLines.join("\n")} display />
      );
      continue;
    }

    // Fenced code block: ```lang ... ```
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+#.-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(<CodeBlock key={`code-${i}`} lang={lang} code={codeLines.join("\n")} />);
      continue;
    }

    // Markdown table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim()) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="rt-table-wrap">
          <table className="rt-table">
            <thead>
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi}>
                    {renderInline(h, { ...inlineOpts, keyPrefix: `th-${i}-${hi}` })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci}>
                      {renderInline(row[ci] ?? "", {
                        ...inlineOpts,
                        keyPrefix: `td-${i}-${ri}-${ci}`,
                      })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (!trimmed) {
      blocks.push(<div key={`sp-${i}`} className="rt-spacer" />);
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div key={`h-${i}`} className={`rt-heading level-${headingMatch[1].length}`}>
          {renderInline(headingMatch[2], { ...inlineOpts, keyPrefix: `l${i}` })}
        </div>
      );
      i += 1;
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      blocks.push(
        <div key={`ul-${i}`} className="rt-li">
          <span className="rt-bullet" aria-hidden="true" />
          <div className="rt-li-body">
            {renderInline(bulletMatch[1], { ...inlineOpts, keyPrefix: `l${i}` })}
          </div>
        </div>
      );
      i += 1;
      continue;
    }

    const orderedMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (orderedMatch) {
      blocks.push(
        <div key={`ol-${i}`} className="rt-oli">
          <span className="rt-num tabular">{orderedMatch[1]}.</span>
          <div className="rt-li-body">
            {renderInline(orderedMatch[2], { ...inlineOpts, keyPrefix: `l${i}` })}
          </div>
        </div>
      );
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="rt-p">
        {renderInline(rawLine, { ...inlineOpts, keyPrefix: `l${i}` })}
      </p>
    );
    i += 1;
  }

  return <div className={`rt-root ${compact ? "compact" : ""}`}>{blocks}</div>;
}
