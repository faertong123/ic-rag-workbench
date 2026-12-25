export type ProtocolType = "gemini_native" | "openai_compatible";
export type ProviderCategory = "vendor" | "openai" | "local";
export type ThinkingLevel = "" | "minimal" | "low" | "medium" | "high" | "xhigh";

export const THINKING_TIER_OPTIONS: Array<{
  value: ThinkingLevel;
  label: string;
}> = [
  { value: "", label: "Auto" },
  { value: "minimal", label: "Minimal" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "XHigh" },
];

export function getThinkingTierLabel(level: ThinkingLevel | undefined): string {
  const found = THINKING_TIER_OPTIONS.find((opt) => opt.value === (level ?? ""));
  return found ? found.label : "Auto";
}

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

export interface ProviderPublicEntry {
  base_url: string;
  model: string;
  api_key_masked: string;
  has_api_key: boolean;
  proxy_url: string;
  thinking_level?: ThinkingLevel;
  fetched_models: ModelInfo[];
  models_fetched_at: string;
  verified: boolean;
}

export interface PublicConfig {
  deployment_mode?: "local" | "cloud_byok" | "static_web";
  provider: string;
  provider_label: string;
  protocol: ProtocolType;
  base_url: string;
  model: string;
  api_key_masked: string;
  has_api_key: boolean;
  requires_key: boolean;
  proxy_url: string;
  thinking_level?: ThinkingLevel;
  provider_configs: Record<string, ProviderPublicEntry>;
  top_k: number;
  min_score: number;
  temperature: number;
  max_tokens: number;
  presets: ProviderPreset[];
}

export interface ConfigUpdatePayload {
  provider?: string;
  api_key?: string;
  clear_api_key?: boolean;
  base_url?: string;
  model?: string;
  proxy_url?: string;
  thinking_level?: ThinkingLevel;
  top_k?: number;
  min_score?: number;
  temperature?: number;
  max_tokens?: number;
}

export interface TestConnectionResponse {
  ok: boolean;
  provider: string;
  model: string;
  latency_ms: number;
  reply: string;
  error: string | null;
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

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: RetrievedChunk[];
  cited_indices?: number[];
  refused?: boolean;
  refusal_reason?: "retrieval_below_threshold" | "model_refusal" | null;
  top_score?: number;
  min_score?: number;
  provider?: string;
  model?: string;
  latency_ms?: number;
  llm_called?: boolean;
  streaming?: boolean;
  error?: string;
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
