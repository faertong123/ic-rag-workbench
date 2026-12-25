import type {
  EvalItemResult,
  EvalQuestion,
  EvalSummary,
  RetrievedChunk,
} from "../types.ts";

export const PASSING_THRESHOLD = 0.6;

export function gradeAnswer(params: {
  item: EvalQuestion;
  answer: string;
  refused: boolean;
  refusal_reason: string | null;
  sources: RetrievedChunk[];
  cited_indices: number[];
  top_score: number;
  latency_ms: number;
  error?: string | null;
}): EvalItemResult {
  const {
    item,
    answer,
    refused,
    refusal_reason,
    sources,
    cited_indices,
    top_score,
    latency_ms,
    error = null,
  } = params;

  if (error) {
    return {
      id: item.id,
      category: item.category,
      question: item.question,
      expected_doc: item.expected_doc,
      expected_refusal: item.expected_refusal,
      reference_answer: item.reference_answer,
      answer,
      passed: false,
      refused,
      refusal_reason,
      doc_hit: false,
      has_citation: false,
      cited_indices,
      matched_points: [],
      missed_points: item.key_points.map((g) => g.slice(0, 2).join(" / ")),
      point_hit_rate: 0,
      top_score,
      sources,
      latency_ms,
      error,
    };
  }

  if (item.expected_refusal) {
    return {
      id: item.id,
      category: item.category,
      question: item.question,
      expected_doc: null,
      expected_refusal: true,
      reference_answer: item.reference_answer,
      answer,
      passed: refused,
      refused,
      refusal_reason,
      doc_hit: true,
      has_citation: cited_indices.length > 0,
      cited_indices,
      matched_points: refused ? ["成功触发拒答保护"] : [],
      missed_points: refused ? [] : ["未能拒答超纲问题"],
      point_hit_rate: refused ? 1 : 0,
      top_score,
      sources,
      latency_ms,
      error: null,
    };
  }

  const answerLower = answer.toLowerCase();
  const matchedPoints: string[] = [];
  const missedPoints: string[] = [];

  for (const group of item.key_points) {
    const hitTerm = group.find((t) => answerLower.includes(t.toLowerCase()));
    if (hitTerm) {
      matchedPoints.push(hitTerm);
    } else {
      missedPoints.push(group.slice(0, 2).join(" / "));
    }
  }

  const hitRate =
    item.key_points.length > 0
      ? Math.round((matchedPoints.length / item.key_points.length) * 10000) / 10000
      : refused
        ? 0
        : 1;
  const docHit = item.expected_doc
    ? sources.some((s) => s.doc_name === item.expected_doc)
    : true;
  const passed = !refused && hitRate >= PASSING_THRESHOLD;

  return {
    id: item.id,
    category: item.category,
    question: item.question,
    expected_doc: item.expected_doc,
    expected_refusal: false,
    reference_answer: item.reference_answer,
    answer,
    passed,
    refused,
    refusal_reason,
    doc_hit: docHit,
    has_citation: cited_indices.length > 0,
    cited_indices,
    matched_points: matchedPoints,
    missed_points: missedPoints,
    point_hit_rate: hitRate,
    top_score,
    sources,
    latency_ms,
    error: null,
  };
}

export function summarizeResults(
  results: EvalItemResult[],
  provider: string,
  model: string
): EvalSummary {
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const accuracy = total > 0 ? Math.round((passed / total) * 10000) / 10000 : 0;

  const inDomain = results.filter((r) => !r.expected_refusal);
  const inDomainPassed = inDomain.filter((r) => r.passed).length;
  const docHits = inDomain.filter((r) => r.doc_hit).length;
  const docRecall =
    inDomain.length > 0 ? Math.round((docHits / inDomain.length) * 10000) / 10000 : 0;

  const refusalItems = results.filter((r) => r.expected_refusal);
  const refusalPassed = refusalItems.filter((r) => r.passed).length;

  const avgLatency =
    total > 0
      ? Math.floor(results.reduce((sum, r) => sum + r.latency_ms, 0) / total)
      : 0;

  return {
    total,
    passed,
    accuracy,
    passing_threshold: PASSING_THRESHOLD,
    passed_gate: accuracy >= PASSING_THRESHOLD,
    in_domain_total: inDomain.length,
    in_domain_passed: inDomainPassed,
    in_domain_doc_recall: docRecall,
    refusal_total: refusalItems.length,
    refusal_passed: refusalPassed,
    avg_latency_ms: avgLatency,
    provider,
    model,
    items: results,
  };
}
