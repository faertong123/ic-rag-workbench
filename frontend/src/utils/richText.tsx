import type { ReactNode } from "react";

interface RichTextProps {
  content: string;
  highlightTerms?: string[];
  maxSourceIndex?: number;
  onClickCitation?: (sourceIndex: number) => void;
  compact?: boolean;
}

const LATEX_SYMBOLS: Array<[RegExp, string]> = [
  [/\\alpha\b/g, "α"],
  [/\\beta\b/g, "β"],
  [/\\gamma\b/g, "γ"],
  [/\\lambda\b/g, "λ"],
  [/\\mu\b/g, "μ"],
  [/\\nu\b/g, "ν"],
  [/\\omega\b/g, "ω"],
  [/\\Delta\b/g, "Δ"],
  [/\\ge\b/g, "≥"],
  [/\\le\b/g, "≤"],
  [/\\approx\b/g, "≈"],
  [/\\times\b/g, "×"],
  [/\\cdot\b/g, "·"],
  [/\\pm\b/g, "±"],
  [/\\to\b/g, "→"],
];

function normalizeLatexExpr(raw: string): string {
  let s = raw.trim();
  // Unwrap \text{...} first so nested braces inside \frac simplify cleanly
  while (/\\text\{([^{}]*)\}/.test(s)) {
    s = s.replace(/\\text\{([^{}]*)\}/g, "$1");
  }
  // Convert \frac{num}{den}
  s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1 / ($2)");
  for (const [re, sym] of LATEX_SYMBOLS) {
    s = s.replace(re, sym);
  }
  // Clean remaining escaped spaces/braces
  s = s.replace(/\\[,;! ]/g, " ");
  return s;
}

function renderMathNodes(rawExpr: string, keyPrefix: string): ReactNode {
  const expr = normalizeLatexExpr(rawExpr);
  const parts = expr.split(/(_\{[^{}]+\}|_[A-Za-z0-9]|\^\{[^{}]+\}|\^[A-Za-z0-9])/g);
  return (
    <span key={keyPrefix} className="math-inline">
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith("_{") && part.endsWith("}")) {
          return <sub key={idx}>{part.slice(2, -1)}</sub>;
        }
        if (part.startsWith("_") && part.length === 2) {
          return <sub key={idx}>{part[1]}</sub>;
        }
        if (part.startsWith("^{") && part.endsWith("}")) {
          return <sup key={idx}>{part.slice(2, -1)}</sup>;
        }
        if (part.startsWith("^") && part.length === 2) {
          return <sup key={idx}>{part[1]}</sup>;
        }
        return <span key={idx}>{part}</span>;
      })}
    </span>
  );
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
  // Avoid matching plain prices like $9.50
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
        return renderMathNodes(inner, key);
      }
    }

    return (
      <span key={key}>
        {highlightPlainText(part, opts.highlightTerms, key)}
      </span>
    );
  });
}

export default function RichText({
  content,
  highlightTerms,
  maxSourceIndex = 0,
  onClickCitation,
  compact = false,
}: RichTextProps) {
  const lines = content.split("\n");
  const inlineOpts = { highlightTerms, maxSourceIndex, onClickCitation };

  return (
    <div className={`rt-root ${compact ? "compact" : ""}`}>
      {lines.map((rawLine, lineIdx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={lineIdx} className="rt-spacer" />;
        }

        const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          return (
            <div key={lineIdx} className="rt-heading">
              {renderInline(headingMatch[2], {
                ...inlineOpts,
                keyPrefix: `l${lineIdx}`,
              })}
            </div>
          );
        }

        const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={lineIdx} className="rt-li">
              <span className="rt-bullet" aria-hidden="true" />
              <div className="rt-li-body">
                {renderInline(bulletMatch[1], {
                  ...inlineOpts,
                  keyPrefix: `l${lineIdx}`,
                })}
              </div>
            </div>
          );
        }

        const orderedMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
        if (orderedMatch) {
          return (
            <div key={lineIdx} className="rt-oli">
              <span className="rt-num tabular">{orderedMatch[1]}.</span>
              <div className="rt-li-body">
                {renderInline(orderedMatch[2], {
                  ...inlineOpts,
                  keyPrefix: `l${lineIdx}`,
                })}
              </div>
            </div>
          );
        }

        return (
          <p key={lineIdx} className="rt-p">
            {renderInline(rawLine, {
              ...inlineOpts,
              keyPrefix: `l${lineIdx}`,
            })}
          </p>
        );
      })}
    </div>
  );
}
