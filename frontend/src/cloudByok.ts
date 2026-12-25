import type {
  ChunkItem,
  ConfigUpdatePayload,
  DocumentDetail,
  DocumentSummary,
  EvalItemResult,
  EvalSummary,
  ModelInfo,
  ProviderPreset,
  ProviderPublicEntry,
  PublicConfig,
  ThinkingLevel,
} from "./types";

const VALID_THINKING_LEVELS = new Set<string>([
  "",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
]);

function normalizeThinkingLevel(raw: unknown): ThinkingLevel {
  if (typeof raw !== "string") return "";
  const s = raw.trim().toLowerCase();
  return VALID_THINKING_LEVELS.has(s) ? (s as ThinkingLevel) : "";
}

const CONFIG_STORAGE_KEY = "ic-rag-byok-config-v1";
const DOCS_STORAGE_KEY = "ic-rag-byok-docs-v1";
const MAX_CUSTOM_STORAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_CHUNK_CHARS = 420;
const CHUNK_OVERLAP_CHARS = 60;
const KEEP_EXISTING_SENTINEL = "__KEEP_EXISTING__";
const PASSING_THRESHOLD = 0.6;

export const CLOUD_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "gemini_native",
    label: "Google Gemini",
    category: "vendor",
    protocol: "gemini_native",
    default_base_url: "https://generativelanguage.googleapis.com",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description: "Google AI Studio 官方原生接口，云端边缘直连免代理，自动过滤思考过程。",
    docs_url: "https://ai.google.dev/gemini-api/docs",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    category: "vendor",
    protocol: "openai_compatible",
    default_base_url: "https://api.deepseek.com/v1",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description: "DeepSeek 官方接口。",
    docs_url: "https://api-docs.deepseek.com/",
  },
  {
    id: "qwen",
    label: "通义千问",
    category: "vendor",
    protocol: "openai_compatible",
    default_base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description: "阿里云百炼 DashScope 官方接口。",
    docs_url: "https://help.aliyun.com/zh/model-studio/",
  },
  {
    id: "zhipu",
    label: "智谱 GLM",
    category: "vendor",
    protocol: "openai_compatible",
    default_base_url: "https://open.bigmodel.cn/api/paas/v4",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description: "智谱 BigModel 官方接口。",
    docs_url: "https://open.bigmodel.cn/dev/api",
  },
  {
    id: "kimi",
    label: "Kimi",
    category: "vendor",
    protocol: "openai_compatible",
    default_base_url: "https://api.moonshot.cn/v1",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description: "月之暗面 Kimi 官方接口（国际版可将地址改为 https://api.moonshot.ai/v1）。",
    docs_url: "https://platform.moonshot.cn/docs",
  },
  {
    id: "minimax",
    label: "MiniMax",
    category: "vendor",
    protocol: "openai_compatible",
    default_base_url: "https://api.minimaxi.com/v1",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description: "MiniMax 官方接口（国际版可将地址改为 https://api.minimax.io/v1）。",
    docs_url: "https://platform.minimaxi.com/document/",
  },
  {
    id: "custom_openai",
    label: "OpenAI 兼容接口",
    category: "openai",
    protocol: "openai_compatible",
    default_base_url: "",
    default_model: "",
    suggested_models: [],
    requires_key: true,
    description:
      "独立兼容任意支持 HTTPS /v1/chat/completions 与 /v1/models 的接口、中转站或 Gemini OpenAI 端点。",
    docs_url: "https://platform.openai.com/docs/api-reference/chat",
  },
];

interface StoredProviderEntry {
  api_key: string;
  base_url: string;
  model: string;
  thinking_level: ThinkingLevel;
  fetched_models: ModelInfo[];
  models_fetched_at: string;
  verified: boolean;
}

interface StoredByokConfig {
  provider: string;
  provider_configs: Record<string, StoredProviderEntry>;
  top_k: number;
  min_score: number;
  temperature: number;
  max_tokens: number;
}

interface StoredCustomDoc {
  doc_id: string;
  filename: string;
  content: string;
  size_bytes: number;
}

export function maskApiKey(key: string): string {
  const cleaned = (key || "").trim();
  if (!cleaned) return "";
  if (cleaned.length <= 8) return `••••${cleaned.slice(-2)}`;
  return `${cleaned.slice(0, 4)}••••${cleaned.slice(-4)}`;
}

export function isMaskedKey(value: string | undefined): boolean {
  if (value === undefined) return true;
  const s = value.trim();
  return s === KEEP_EXISTING_SENTINEL || s.includes("••••");
}

function getPresetById(id: string): ProviderPreset {
  return (
    CLOUD_PROVIDER_PRESETS.find((p) => p.id === id) ?? CLOUD_PROVIDER_PRESETS[0]
  );
}

function emptyStoredConfig(): StoredByokConfig {
  return {
    provider: "gemini_native",
    provider_configs: {},
    top_k: 4,
    min_score: 0.18,
    temperature: 0.1,
    max_tokens: 4096,
  };
}

function loadStoredConfig(): StoredByokConfig {
  const base = emptyStoredConfig();
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<StoredByokConfig>;
    if (!parsed || typeof parsed !== "object") return base;

    const legacyMap: Record<string, string> = {
      siliconflow: "custom_openai",
      gemini_openai: "custom_openai",
    };
    const rawProvider = String(parsed.provider ?? "");
    const mappedProvider = legacyMap[rawProvider] ?? rawProvider;
    const validProvider = CLOUD_PROVIDER_PRESETS.some(
      (p) => p.id === mappedProvider
    )
      ? mappedProvider
      : "gemini_native";

    const map: Record<string, StoredProviderEntry> = {};
    if (parsed.provider_configs && typeof parsed.provider_configs === "object") {
      for (const preset of CLOUD_PROVIDER_PRESETS) {
        const entry = parsed.provider_configs[preset.id];
        if (!entry || typeof entry !== "object") continue;
        map[preset.id] = {
          api_key: String(entry.api_key ?? ""),
          base_url: String(entry.base_url ?? ""),
          model: String(entry.model ?? ""),
          thinking_level: normalizeThinkingLevel(entry.thinking_level),
          fetched_models: Array.isArray(entry.fetched_models)
            ? entry.fetched_models
            : [],
          models_fetched_at: String(entry.models_fetched_at ?? ""),
          verified: Boolean(entry.verified),
        };
      }
    }

    const rawMaxTokens = Number(parsed.max_tokens);
    return {
      provider: validProvider,
      provider_configs: map,
      top_k:
        typeof parsed.top_k === "number"
          ? Math.max(1, Math.min(8, Math.round(parsed.top_k)))
          : 4,
      min_score:
        typeof parsed.min_score === "number"
          ? Math.max(0.05, Math.min(0.6, parsed.min_score))
          : 0.18,
      temperature:
        typeof parsed.temperature === "number"
          ? Math.max(0, Math.min(1.5, parsed.temperature))
          : 0.1,
      max_tokens:
        Number.isFinite(rawMaxTokens) && rawMaxTokens > 1024
          ? Math.min(16384, Math.floor(rawMaxTokens))
          : 4096,
    };
  } catch {
    return base;
  }
}

function saveStoredConfig(cfg: StoredByokConfig): void {
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    throw new Error("浏览器本地存储写入失败，请清理部分空间后重试。");
  }
}

function getEntry(cfg: StoredByokConfig, providerId: string): StoredProviderEntry {
  const preset = getPresetById(providerId);
  const saved = cfg.provider_configs[providerId];
  return {
    api_key: saved?.api_key ?? "",
    base_url: (saved?.base_url ?? "").trim() || preset.default_base_url,
    model: (saved?.model ?? "").trim() || preset.default_model,
    thinking_level: normalizeThinkingLevel(saved?.thinking_level),
    fetched_models: saved?.fetched_models ? [...saved.fetched_models] : [],
    models_fetched_at: saved?.models_fetched_at ?? "",
    verified: Boolean(saved?.verified),
  };
}

function toPublicConfig(cfg: StoredByokConfig): PublicConfig {
  const activePreset = getPresetById(cfg.provider);
  const active = getEntry(cfg, activePreset.id);
  const publicMap: Record<string, ProviderPublicEntry> = {};

  for (const preset of CLOUD_PROVIDER_PRESETS) {
    const e = getEntry(cfg, preset.id);
    publicMap[preset.id] = {
      base_url: e.base_url,
      model: e.model,
      api_key_masked: maskApiKey(e.api_key),
      has_api_key: Boolean(e.api_key.trim()),
      proxy_url: "",
      thinking_level: normalizeThinkingLevel(e.thinking_level),
      fetched_models: e.fetched_models,
      models_fetched_at: e.models_fetched_at,
      verified: e.verified,
    };
  }

  return {
    deployment_mode: "cloud_byok",
    provider: activePreset.id,
    provider_label: activePreset.label,
    protocol: activePreset.protocol,
    base_url: active.base_url,
    model: active.model,
    api_key_masked: maskApiKey(active.api_key),
    has_api_key: Boolean(active.api_key.trim()),
    requires_key: activePreset.requires_key,
    proxy_url: "",
    thinking_level: normalizeThinkingLevel(active.thinking_level),
    provider_configs: publicMap,
    top_k: cfg.top_k,
    min_score: cfg.min_score,
    temperature: cfg.temperature,
    max_tokens: cfg.max_tokens,
    presets: CLOUD_PROVIDER_PRESETS,
  };
}

export function getLocalPublicConfig(): PublicConfig {
  return toPublicConfig(loadStoredConfig());
}

export function saveLocalConfig(payload: ConfigUpdatePayload): PublicConfig {
  const cfg = loadStoredConfig();
  const targetId = payload.provider
    ? getPresetById(payload.provider).id
    : cfg.provider;
  const preset = getPresetById(targetId);
  const existing = getEntry(cfg, targetId);

  let resolvedKey: string;
  if (payload.clear_api_key) {
    resolvedKey = "";
  } else if (payload.api_key !== undefined && !isMaskedKey(payload.api_key)) {
    resolvedKey = payload.api_key.trim();
  } else {
    resolvedKey = existing.api_key;
  }

  const resolvedUrl =
    (payload.base_url !== undefined ? payload.base_url.trim() : existing.base_url) ||
    preset.default_base_url;
  const resolvedModel =
    (payload.model !== undefined ? payload.model.trim() : existing.model) ||
    preset.default_model;
  const resolvedThinking =
    payload.thinking_level !== undefined
      ? normalizeThinkingLevel(payload.thinking_level)
      : normalizeThinkingLevel(existing.thinking_level);

  cfg.provider = targetId;
  cfg.provider_configs[targetId] = {
    api_key: resolvedKey,
    base_url: resolvedUrl,
    model: resolvedModel,
    thinking_level: resolvedThinking,
    fetched_models: existing.fetched_models,
    models_fetched_at: existing.models_fetched_at,
    verified: resolvedKey === existing.api_key ? existing.verified : false,
  };

  if (payload.top_k !== undefined) {
    cfg.top_k = Math.max(1, Math.min(8, Math.round(Number(payload.top_k) || 4)));
  }
  if (payload.min_score !== undefined) {
    cfg.min_score = Math.max(0.05, Math.min(0.8, Number(payload.min_score) || 0.18));
  }
  if (payload.temperature !== undefined) {
    cfg.temperature = Math.max(0, Math.min(1.5, Number(payload.temperature) || 0.1));
  }
  if (payload.max_tokens !== undefined) {
    cfg.max_tokens = Math.max(128, Math.min(16384, Math.floor(Number(payload.max_tokens) || 4096)));
  }

  saveStoredConfig(cfg);
  return toPublicConfig(cfg);
}

export function revealLocalKey(providerId: string): {
  provider: string;
  api_key: string;
} {
  const cfg = loadStoredConfig();
  const entry = getEntry(cfg, providerId);
  return { provider: providerId, api_key: entry.api_key };
}

export function resolveDraftForWorker(payload: Partial<ConfigUpdatePayload>): {
  provider: string;
  api_key: string;
  base_url: string;
  model: string;
  thinking_level: ThinkingLevel;
  temperature: number;
  max_tokens: number;
} {
  const cfg = loadStoredConfig();
  const targetId = payload.provider
    ? getPresetById(payload.provider).id
    : cfg.provider;
  const preset = getPresetById(targetId);
  const existing = getEntry(cfg, targetId);

  const apiKey =
    payload.api_key !== undefined && !isMaskedKey(payload.api_key)
      ? payload.api_key.trim()
      : existing.api_key;
  const baseUrl =
    (payload.base_url !== undefined ? payload.base_url.trim() : existing.base_url) ||
    preset.default_base_url;
  const model =
    (payload.model !== undefined ? payload.model.trim() : existing.model) ||
    preset.default_model;
  const thinkingLevel =
    payload.thinking_level !== undefined
      ? normalizeThinkingLevel(payload.thinking_level)
      : normalizeThinkingLevel(existing.thinking_level);

  return {
    provider: targetId,
    api_key: apiKey,
    base_url: baseUrl,
    model,
    thinking_level: thinkingLevel,
    temperature: cfg.temperature,
    max_tokens: cfg.max_tokens,
  };
}

export function markLocalProviderVerified(
  providerId: string,
  usedApiKey: string
): void {
  const cfg = loadStoredConfig();
  const existing = getEntry(cfg, providerId);
  if (existing.api_key && existing.api_key === usedApiKey.trim()) {
    cfg.provider_configs[providerId] = { ...existing, verified: true };
    saveStoredConfig(cfg);
  }
}

export function cacheLocalProviderModels(
  providerId: string,
  usedApiKey: string,
  models: ModelInfo[],
  fetchedAt: string
): void {
  const cfg = loadStoredConfig();
  const existing = getEntry(cfg, providerId);
  cfg.provider_configs[providerId] = {
    ...existing,
    fetched_models: models,
    models_fetched_at: fetchedAt,
    verified:
      existing.api_key && existing.api_key === usedApiKey.trim()
        ? true
        : existing.verified,
  };
  saveStoredConfig(cfg);
}

export function getActiveLlmRequestConfig(): {
  top_k: number;
  min_score: number;
  llm_config: {
    provider: string;
    api_key: string;
    base_url: string;
    model: string;
    thinking_level: ThinkingLevel;
    temperature: number;
    max_tokens: number;
  };
} {
  const cfg = loadStoredConfig();
  const active = getEntry(cfg, cfg.provider);
  return {
    top_k: cfg.top_k,
    min_score: cfg.min_score,
    llm_config: {
      provider: cfg.provider,
      api_key: active.api_key,
      base_url: active.base_url,
      model: active.model,
      thinking_level: normalizeThinkingLevel(active.thinking_level),
      temperature: cfg.temperature,
      max_tokens: cfg.max_tokens,
    },
  };
}

// ------------------------------------------------------------------
// Browser-local Custom Docs (.md / .txt)
// ------------------------------------------------------------------
function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx <= 0) return "";
  return filename.slice(idx).toLowerCase();
}

function sanitizeFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop()?.trim() ?? "";
  if (!base) throw new Error("文件名不能为空");
  const ext = getExtension(base);
  if (ext === ".pdf") {
    throw new Error(
      "云端版（纯浏览器本地存储）暂支持上传 .md / .txt 文档；如需解析 .pdf 请使用本地 Python 版本。"
    );
  }
  if (ext !== ".md" && ext !== ".txt") {
    throw new Error(`不支持的文件格式：${ext}（云端版支持 .md / .txt）`);
  }
  const stem = base.slice(0, -ext.length);
  const safeStem =
    stem.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").replace(/^[ .]+|[ .]+$/g, "") ||
    "uploaded_doc";
  return `${safeStem}${ext}`;
}

function extractDocTitle(filename: string, text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const stripped = line.trim();
    if (stripped.startsWith("# ") && stripped.length > 2) {
      return stripped.slice(2).trim();
    }
  }
  const idx = filename.lastIndexOf(".");
  const stem = idx > 0 ? filename.slice(0, idx) : filename;
  return stem.replace(/^\d+_/, "") || stem;
}

function splitLongParagraph(text: string): string[] {
  const cleaned = text.trim();
  if (cleaned.length <= MAX_CHUNK_CHARS) return cleaned ? [cleaned] : [];
  const sentences = cleaned.split(/(?<=[。！？；\n])/);
  const pieces: string[] = [];
  let current = "";
  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (!sent) continue;
    if (current.length + sent.length + 1 <= MAX_CHUNK_CHARS) {
      current = current ? `${current}\n${sent}` : sent;
    } else {
      if (current) {
        pieces.push(current);
        const tail =
          current.length > CHUNK_OVERLAP_CHARS
            ? current.slice(-CHUNK_OVERLAP_CHARS)
            : "";
        current = tail ? `${tail}${sent}` : sent;
      } else {
        const step = MAX_CHUNK_CHARS - CHUNK_OVERLAP_CHARS;
        for (let start = 0; start < sent.length; start += step) {
          pieces.push(sent.slice(start, start + MAX_CHUNK_CHARS));
        }
        current = "";
      }
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function chunkText(docId: string, filename: string, text: string): ChunkItem[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const isMd = getExtension(filename) === ".md";
  const sections: Array<[string, string]> = [];

  if (isMd) {
    let docTitle = extractDocTitle(filename, normalized);
    let currentSection = docTitle;
    let currentLines: string[] = [];
    for (const line of normalized.split("\n")) {
      const m = line.trim().match(/^(#{1,3})\s+(.+)$/);
      if (m) {
        if (currentLines.length > 0) {
          const body = currentLines.join("\n").trim();
          if (body) sections.push([currentSection, body]);
          currentLines = [];
        }
        if (m[1].length === 1) {
          docTitle = m[2].trim();
          currentSection = docTitle;
        } else {
          currentSection = `${docTitle} / ${m[2].trim()}`;
        }
      } else {
        currentLines.push(line);
      }
    }
    if (currentLines.length > 0) {
      const body = currentLines.join("\n").trim();
      if (body) sections.push([currentSection, body]);
    }
  } else {
    sections.push([extractDocTitle(filename, normalized), normalized]);
  }

  const chunks: ChunkItem[] = [];
  let idx = 1;
  for (const [section, body] of sections) {
    const paragraphs = body
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    let buffer = "";
    const pieces: string[] = [];
    for (const para of paragraphs) {
      if (para.length > MAX_CHUNK_CHARS) {
        if (buffer) {
          pieces.push(buffer);
          buffer = "";
        }
        pieces.push(...splitLongParagraph(para));
        continue;
      }
      const cand = buffer ? `${buffer}\n\n${para}` : para;
      if (cand.length <= MAX_CHUNK_CHARS) {
        buffer = cand;
      } else {
        if (buffer) pieces.push(buffer);
        buffer = para;
      }
    }
    if (buffer) pieces.push(buffer);

    for (const piece of pieces) {
      chunks.push({
        chunk_id: `${docId}#c${idx}`,
        doc_id: docId,
        doc_name: filename,
        section,
        content: piece,
        char_count: piece.length,
      });
      idx += 1;
    }
  }
  return chunks;
}

function loadCustomDocs(): StoredCustomDoc[] {
  try {
    const raw = localStorage.getItem(DOCS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (d): d is StoredCustomDoc =>
        d &&
        typeof d.doc_id === "string" &&
        typeof d.filename === "string" &&
        typeof d.content === "string"
    );
  } catch {
    return [];
  }
}

function saveCustomDocs(docs: StoredCustomDoc[]): void {
  const serialized = JSON.stringify(docs);
  const bytes = new TextEncoder().encode(serialized).byteLength;
  if (bytes > MAX_CUSTOM_STORAGE_BYTES) {
    throw new Error("浏览器本地文档容量已超过 1.5 MB 上限，请先删除部分自定义文档。");
  }
  try {
    localStorage.setItem(DOCS_STORAGE_KEY, serialized);
  } catch {
    throw new Error("浏览器 localStorage 空间不足，无法保存该文档。");
  }
}

export function getCustomDocSummaries(): DocumentSummary[] {
  return loadCustomDocs().map((doc) => {
    const chunks = chunkText(doc.doc_id, doc.filename, doc.content);
    return {
      doc_id: doc.doc_id,
      filename: doc.filename,
      title: extractDocTitle(doc.filename, doc.content),
      size_bytes: doc.size_bytes,
      char_count: doc.content.length,
      chunk_count: chunks.length,
      extension: getExtension(doc.filename),
      is_builtin: false,
    };
  });
}

export function getCustomDocDetail(docId: string): DocumentDetail | null {
  const doc = loadCustomDocs().find((d) => d.doc_id === docId);
  if (!doc) return null;
  const chunks = chunkText(doc.doc_id, doc.filename, doc.content);
  return {
    doc_id: doc.doc_id,
    filename: doc.filename,
    title: extractDocTitle(doc.filename, doc.content),
    size_bytes: doc.size_bytes,
    char_count: doc.content.length,
    chunk_count: chunks.length,
    extension: getExtension(doc.filename),
    is_builtin: false,
    content: doc.content,
    chunks,
  };
}

export function getCustomDocInputs(): Array<{
  doc_id: string;
  filename: string;
  content: string;
}> {
  return loadCustomDocs().map((d) => ({
    doc_id: d.doc_id,
    filename: d.filename,
    content: d.content,
  }));
}

export async function uploadLocalDoc(file: File): Promise<DocumentDetail> {
  const safeName = sanitizeFilename(file.name);
  const content = (await file.text()).trim();
  if (!content) {
    throw new Error("上传文件为空");
  }
  const sizeBytes = new TextEncoder().encode(content).byteLength;
  const existing = loadCustomDocs().filter((d) => d.doc_id !== safeName);
  const nextDoc: StoredCustomDoc = {
    doc_id: safeName,
    filename: safeName,
    content,
    size_bytes: sizeBytes,
  };
  saveCustomDocs([...existing, nextDoc]);
  const chunks = chunkText(safeName, safeName, content);
  return {
    doc_id: safeName,
    filename: safeName,
    title: extractDocTitle(safeName, content),
    size_bytes: sizeBytes,
    char_count: content.length,
    chunk_count: chunks.length,
    extension: getExtension(safeName),
    is_builtin: false,
    content,
    chunks,
  };
}

export function deleteLocalDoc(docId: string): { deleted: string } {
  const docs = loadCustomDocs();
  const next = docs.filter((d) => d.doc_id !== docId);
  if (next.length === docs.length) {
    throw new Error("未找到该文档");
  }
  saveCustomDocs(next);
  return { deleted: docId };
}

export function buildEvalSummary(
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
