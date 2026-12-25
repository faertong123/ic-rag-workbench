export type ProtocolType = "gemini_native" | "openai_compatible";
export type ProviderCategory = "vendor" | "openai" | "local";
export type ThinkingLevel = "" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface ProviderPreset {
  id: string;
  label: string;
  category: ProviderCategory;
  protocol: ProtocolType;
  default_base_url: string;
  default_model: string;
  suggested_models: string[];
  requires_key: boolean;
  description: string;
  docs_url: string;
}

export interface ModelInfo {
  id: string;
  raw_id: string;
  display_name: string;
  input_token_limit: number | null;
  output_token_limit: number | null;
  description: string;
}

export interface FetchModelsResponse {
  ok: boolean;
  provider: string;
  models: ModelInfo[];
  total: number;
  latency_ms: number;
  fetched_at: string;
  error: string | null;
}

export interface TestConnectionResponse {
  ok: boolean;
  provider: string;
  model: string;
  latency_ms: number;
  reply: string;
  error: string | null;
}

export interface ChunkItem {
  chunk_id: string;
  doc_id: string;
  doc_name: string;
  section: string;
  content: string;
  char_count: number;
}

export interface RetrievedChunk extends ChunkItem {
  rank: number;
  score: number;
  bm25_score: number;
  char_sim: number;
  coverage: number;
  matched_terms: string[];
}

export interface DocumentSummary {
  doc_id: string;
  filename: string;
  title: string;
  size_bytes: number;
  char_count: number;
  chunk_count: number;
  extension: string;
  is_builtin: boolean;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
  chunks: ChunkItem[];
}

export interface ChatResponse {
  question: string;
  answer: string;
  sources: RetrievedChunk[];
  cited_indices: number[];
  refused: boolean;
  refusal_reason: "retrieval_below_threshold" | "model_refusal" | null;
  top_score: number;
  min_score: number;
  provider: string;
  model: string;
  latency_ms: number;
  llm_called: boolean;
}

export interface EvalQuestion {
  id: string;
  category: string;
  question: string;
  expected_doc: string | null;
  expected_refusal: boolean;
  reference_answer: string;
  key_points: string[][];
}

export interface EvalItemResult {
  id: string;
  category: string;
  question: string;
  expected_doc: string | null;
  expected_refusal: boolean;
  reference_answer: string;
  answer: string;
  passed: boolean;
  refused: boolean;
  refusal_reason: string | null;
  doc_hit: boolean;
  has_citation: boolean;
  cited_indices: number[];
  matched_points: string[];
  missed_points: string[];
  point_hit_rate: number;
  top_score: number;
  sources: RetrievedChunk[];
  latency_ms: number;
  error: string | null;
}

export interface EvalSummary {
  total: number;
  passed: number;
  accuracy: number;
  passing_threshold: number;
  passed_gate: boolean;
  in_domain_total: number;
  in_domain_passed: number;
  in_domain_doc_recall: number;
  refusal_total: number;
  refusal_passed: number;
  avg_latency_ms: number;
  provider: string;
  model: string;
  items: EvalItemResult[];
}

export interface PromptInfo {
  system_prompt: string;
  refusal_prefix: string;
  top_k: number;
  min_score: number;
  retrieval_strategy: string;
  dual_refusal_layers: Array<{ layer: string; description: string }>;
  attribution: Array<{
    category: string;
    name: string;
    detail: string;
    url: string;
  }>;
}

export interface BuiltinDocSeed {
  filename: string;
  content: string;
  size_bytes: number;
}

export interface CustomDocInput {
  doc_id: string;
  filename: string;
  content: string;
}

export interface CloudLlmConfig {
  provider: string;
  api_key: string;
  base_url: string;
  model: string;
  thinking_level?: ThinkingLevel | string;
  temperature?: number;
  max_tokens?: number;
}

export interface ChatMessageParam {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}
