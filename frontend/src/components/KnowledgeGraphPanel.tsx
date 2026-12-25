import { useMemo, useState } from "react";
import { ArrowUpRight, Network, Search, Sparkles, X } from "lucide-react";
import {
  GRAPH_DOMAINS,
  GRAPH_EDGES,
  GRAPH_NODES,
  type DomainId,
  type GraphNode,
} from "../data/knowledgeGraph";

interface KnowledgeGraphPanelProps {
  onAskQuestion: (question: string) => void;
}

export default function KnowledgeGraphPanel({
  onAskQuestion,
}: KnowledgeGraphPanelProps) {
  const [activeDomain, setActiveDomain] = useState<DomainId | "all">("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("cmos_inv");
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const domainMap = useMemo(
    () => Object.fromEntries(GRAPH_DOMAINS.map((d) => [d.id, d])),
    []
  );
  const nodeMap = useMemo(
    () => Object.fromEntries(GRAPH_NODES.map((n) => [n.id, n])),
    []
  );

  const focusId = hoveredId ?? selectedId;

  const matchedIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    return new Set(
      GRAPH_NODES.filter((n) => {
        if (activeDomain !== "all" && n.domain !== activeDomain) return false;
        if (!q) return true;
        return (
          n.label.toLowerCase().includes(q) ||
          n.summary.toLowerCase().includes(q) ||
          n.specs.some((s) => s.toLowerCase().includes(q))
        );
      }).map((n) => n.id)
    );
  }, [activeDomain, query]);

  const neighborIds = useMemo(() => {
    const set = new Set<string>([focusId]);
    for (const e of GRAPH_EDGES) {
      if (e.from === focusId) set.add(e.to);
      if (e.to === focusId) set.add(e.from);
    }
    return set;
  }, [focusId]);

  const selectedNode: GraphNode | undefined = nodeMap[selectedId] ?? GRAPH_NODES[0];
  const selectedDomain = selectedNode ? domainMap[selectedNode.domain] : undefined;

  const relatedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return GRAPH_EDGES.filter(
      (e) => e.from === selectedNode.id || e.to === selectedNode.id
    ).map((e) => {
      const isOut = e.from === selectedNode.id;
      const otherId = isOut ? e.to : e.from;
      return {
        key: `${e.from}-${e.to}`,
        label: e.label,
        direction: isOut ? "→" : "←",
        other: nodeMap[otherId],
      };
    });
  }, [selectedNode, nodeMap]);

  return (
    <div className="kg-view">
      <div className="kg-toolbar">
        <div className="kg-title-block">
          <h2>
            <Network size={18} className="text-primary" />
            <span>集成电路专业知识图谱</span>
          </h2>
          <p className="eval-subtitle">
            {GRAPH_NODES.length} 个核心术语 · {GRAPH_EDGES.length} 条原理/工艺关联；点击节点查看详情并一键追问。
          </p>
        </div>

        <div className="kg-search-wrap">
          <Search size={14} className="text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索术语（如 EUV / CDS / TSV）..."
          />
          {query && (
            <button
              type="button"
              className="icon-btn-sm"
              onClick={() => setQuery("")}
              aria-label="清空搜索"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="kg-domain-pills">
        <button
          type="button"
          className={`kg-filter-pill ${activeDomain === "all" ? "active" : ""}`}
          onClick={() => setActiveDomain("all")}
        >
          全部领域（{GRAPH_NODES.length}）
        </button>
        {GRAPH_DOMAINS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`kg-filter-pill ${activeDomain === d.id ? "active" : ""}`}
            onClick={() => setActiveDomain(d.id)}
          >
            <span className="kg-dot" style={{ background: d.color }} />
            <span>{d.label}</span>
          </button>
        ))}
      </div>

      <div className="kg-layout">
        <div className="kg-canvas-card">
          <svg
            viewBox="0 0 1000 570"
            className="kg-svg"
            role="img"
            aria-label="集成电路知识关系图谱"
          >
            <defs>
              <marker
                id="kg-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
              </marker>
            </defs>

            {/* Edges */}
            {GRAPH_EDGES.map((edge) => {
              const from = nodeMap[edge.from];
              const to = nodeMap[edge.to];
              if (!from || !to) return null;
              const isHighlighted =
                edge.from === focusId || edge.to === focusId;
              const isDimmed =
                (!matchedIds.has(edge.from) && !matchedIds.has(edge.to)) ||
                (focusId && !isHighlighted);

              const dx = to.x - from.x;
              const dy = to.y - from.y;
              const len = Math.hypot(dx, dy) || 1;
              const padStart = 28;
              const padEnd = 34;
              const x1 = from.x + (dx / len) * padStart;
              const y1 = from.y + (dy / len) * padStart;
              const x2 = to.x - (dx / len) * padEnd;
              const y2 = to.y - (dy / len) * padEnd;
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;

              return (
                <g
                  key={`${edge.from}-${edge.to}`}
                  className={`kg-edge ${isHighlighted ? "active" : ""} ${
                    isDimmed ? "dim" : ""
                  }`}
                >
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    markerEnd="url(#kg-arrow)"
                  />
                  {isHighlighted && (
                    <g transform={`translate(${mx}, ${my})`}>
                      <rect
                        x={-28}
                        y={-9}
                        width={56}
                        height={18}
                        rx={9}
                        className="kg-edge-label-bg"
                      />
                      <text textAnchor="middle" dy="3.5" className="kg-edge-label">
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {GRAPH_NODES.map((node) => {
              const color = domainMap[node.domain]?.color ?? "#f97316";
              const isSelected = node.id === selectedId;
              const isFocused = neighborIds.has(node.id);
              const isMatched = matchedIds.has(node.id);
              const dimmed = !isMatched || (focusId && !isFocused);

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  className={`kg-node ${isSelected ? "selected" : ""} ${
                    dimmed ? "dim" : ""
                  }`}
                  onClick={() => setSelectedId(node.id)}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(node.id);
                    }
                  }}
                >
                  <rect
                    x={-58}
                    y={-21}
                    width={116}
                    height={42}
                    rx={12}
                    className="kg-node-bg"
                    style={{
                      stroke: isSelected ? color : undefined,
                      boxShadow: isSelected ? `0 0 18px ${color}` : undefined,
                    }}
                  />
                  <circle cx={-42} cy={0} r={5} fill={color} />
                  <text x={-30} y={4.5} className="kg-node-text">
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {selectedNode && selectedDomain && (
          <aside className="kg-inspector">
            <div className="kg-inspector-head">
              <span
                className="kg-domain-badge"
                style={{
                  color: selectedDomain.color,
                  borderColor: `${selectedDomain.color}55`,
                  background: `${selectedDomain.color}18`,
                }}
              >
                <span
                  className="kg-dot"
                  style={{ background: selectedDomain.color }}
                />
                {selectedDomain.label}
              </span>
              <span className="kg-source-name">{selectedDomain.doc}</span>
            </div>

            <h3>{selectedNode.label}</h3>
            <p className="kg-summary">{selectedNode.summary}</p>

            <div className="kg-spec-list">
              {selectedNode.specs.map((spec) => (
                <span key={spec} className="meta-badge">
                  {spec}
                </span>
              ))}
            </div>

            <div className="kg-rel-section">
              <div className="detail-label">关联概念（{relatedEdges.length}）</div>
              <div className="kg-rel-list">
                {relatedEdges.map((rel) =>
                  rel.other ? (
                    <button
                      key={rel.key}
                      type="button"
                      className="kg-rel-btn"
                      onClick={() => setSelectedId(rel.other.id)}
                    >
                      <span className="kg-rel-dir">{rel.direction}</span>
                      <span className="kg-rel-name">{rel.other.label}</span>
                      <span className="kg-rel-tag">{rel.label}</span>
                    </button>
                  ) : null
                )}
              </div>
            </div>

            <button
              type="button"
              className="primary-btn kg-ask-btn"
              onClick={() => onAskQuestion(selectedNode.question)}
            >
              <Sparkles size={14} />
              <span>去问答区深入追问</span>
              <ArrowUpRight size={14} />
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
