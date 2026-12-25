import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  LLMError,
  getPreset,
  validateUpstreamUrl,
} from "../config.ts";
import type {
  ChatMessageParam,
  CloudLlmConfig,
  FetchModelsResponse,
  ModelInfo,
  TestConnectionResponse,
  ThinkingLevel,
} from "../types.ts";

export { LLMError };

const VALID_THINKING_LEVELS = new Set<string>([
  "",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
]);

export function normalizeThinkingLevel(raw: unknown): ThinkingLevel {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().toLowerCase();
  return VALID_THINKING_LEVELS.has(cleaned) ? (cleaned as ThinkingLevel) : "";
}

export function buildGeminiThinkingConfig(
  model: string,
  level: string
): Record<string, unknown> | undefined {
  const norm = normalizeThinkingLevel(level);
  if (!norm) return undefined;
  const low = normalizeGeminiModelId(model).toLowerCase();
  if (low.includes("gemini-2.5")) {
    const budgets: Record<Exclude<ThinkingLevel, "">, number> = {
      minimal: low.includes("pro") ? 128 : 0,
      low: 1024,
      medium: 4096,
      high: 8192,
      xhigh: 16384,
    };
    return { thinkingBudget: budgets[norm] };
  }
  return { thinkingLevel: norm };
}

export function normalizeGeminiRoot(baseUrl: string): string {
  let url = (baseUrl || "https://generativelanguage.googleapis.com")
    .trim()
    .replace(/\/+$/, "");
  for (const suffix of ["/v1beta/openai", "/v1beta", "/v1"]) {
    if (url.endsWith(suffix)) {
      url = url.slice(0, -suffix.length);
    }
  }
  return url.replace(/\/+$/, "");
}

export function normalizeGeminiModelId(model: string): string {
  let cleaned = (model || "").trim();
  if (cleaned.startsWith("models/")) {
    cleaned = cleaned.slice("models/".length);
  }
  return cleaned.trim();
}

export function isNonChatGeminiModel(modelId: string): boolean {
  const low = modelId.toLowerCase();
  const blocked = [
    "-tts",
    "-audio",
    "imagen",
    "veo",
    "embedding",
    "aqa",
    "lyria",
  ];
  if (blocked.some((token) => low.includes(token))) return true;
  if (low.endsWith("-image") || low.endsWith("-image-preview")) return true;
  return false;
}

function modelSortRank(info: ModelInfo): [number, string] {
  const low = info.id.toLowerCase();
  if (low.includes("gemini-4")) return [0, low];
  if (low.includes("gemini-helium") || (low.includes("helium") && low.includes("gemini"))) {
    return [1, low];
  }
  if (low.includes("gemini-3")) return [2, low];
  if (low.includes("gemini-2.5")) return [3, low];
  if (low.includes("gemini-2")) return [4, low];
  if (low.includes("gemini")) return [5, low];
  return [6, low];
}

function sortModels(models: ModelInfo[]): ModelInfo[] {
  const seen = new Set<string>();
  const unique: ModelInfo[] = [];
  for (const m of models) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      unique.push(m);
    }
  }
  unique.sort((a, b) => {
    const [ra, la] = modelSortRank(a);
    const [rb, lb] = modelSortRank(b);
    if (ra !== rb) return ra - rb;
    return la.localeCompare(lb);
  });
  return unique;
}

export function normalizeOpenAiBase(baseUrl: string): string {
  let url = (baseUrl || "").trim().replace(/\/+$/, "");
  if (url.endsWith("/chat/completions")) {
    url = url.slice(0, -"/chat/completions".length);
  }
  return url.replace(/\/+$/, "");
}

function extractGeminiText(payload: Record<string, unknown>): string {
  const candidates = (payload.candidates as Array<Record<string, unknown>>) ?? [];
  if (candidates.length === 0) {
    const feedback = payload.promptFeedback as Record<string, unknown> | undefined;
    const block = feedback?.blockReason;
    if (block) {
      throw new LLMError(`Gemini 拒绝了本次请求（原因：${String(block)}）。`);
    }
    return "";
  }
  const content = candidates[0].content as Record<string, unknown> | undefined;
  const parts = (content?.parts as Array<Record<string, unknown>>) ?? [];
  const texts: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    if (part.thought === true) continue;
    if (typeof part.text === "string" && part.text) {
      texts.push(part.text);
    }
  }
  return texts.join("");
}

function convertMessagesForGemini(messages: ChatMessageParam[]) {
  const systemParts: Array<{ text: string }> = [];
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content) systemParts.push({ text: msg.content });
    } else if (msg.role === "assistant") {
      contents.push({ role: "model", parts: [{ text: msg.content }] });
    } else {
      contents.push({ role: "user", parts: [{ text: msg.content }] });
    }
  }

  return {
    systemInstruction: systemParts.length > 0 ? { parts: systemParts } : undefined,
    contents,
  };
}

function friendlyHttpError(
  status: number,
  body: string,
  provider: string,
  model: string
): string {
  let detail = (body || "").trim();
  if (detail.length > 280) detail = `${detail.slice(0, 280)}...`;
  if (status === 401 || status === 403) {
    return `API 鉴权失败（HTTP ${status}）：请检查 ${provider} 的 API Key 是否正确或已启用权限。详情：${detail}`;
  }
  if (status === 404) {
    return `接口或模型不存在（HTTP 404）：请检查 Base URL 与模型名 \`${model}\` 是否匹配。详情：${detail}`;
  }
  if (status === 429) {
    return `触发 API 速率限制或额度不足（HTTP 429）：请稍后重试或检查配额。详情：${detail}`;
  }
  if (status === 400 && detail.includes("User location is not supported")) {
    return `当前云端出口节点所在地区暂不支持 Google Gemini API（HTTP 400）：建议稍后重试或切换支持该地区的服务商/中转端点。详情：${detail}`;
  }
  return `模型接口请求失败（HTTP ${status}）：${detail}`;
}

function resolveEffectiveConfig(raw: Partial<CloudLlmConfig> | undefined) {
  const provider = (raw?.provider || "gemini_native").trim();
  const preset = getPreset(provider);
  const protocol = preset?.protocol ?? "openai_compatible";
  const baseUrl = (raw?.base_url || preset?.default_base_url || "").trim();
  const model = (raw?.model || preset?.default_model || "").trim();
  const apiKey = (raw?.api_key || "").trim();
  const label = preset?.label ?? provider;
  const temperature =
    typeof raw?.temperature === "number" && Number.isFinite(raw.temperature)
      ? Math.max(0, Math.min(1.5, raw.temperature))
      : DEFAULT_TEMPERATURE;
  const maxTokens =
    typeof raw?.max_tokens === "number" && Number.isFinite(raw.max_tokens)
      ? Math.max(128, Math.min(16384, Math.floor(raw.max_tokens)))
      : DEFAULT_MAX_TOKENS;
  const thinkingLevel = normalizeThinkingLevel(raw?.thinking_level);

  return {
    provider,
    protocol,
    baseUrl,
    model,
    apiKey,
    label,
    temperature,
    maxTokens,
    thinkingLevel,
  };
}

function validateReady(cfg: ReturnType<typeof resolveEffectiveConfig>, requireModel: boolean) {
  validateUpstreamUrl(cfg.baseUrl);
  if (!cfg.apiKey) {
    throw new LLMError(
      `当前服务商「${cfg.label}」尚未填写 API Key，请点击右上角「模型设置」填入你自己的 Key 后再试。`
    );
  }
  if (requireModel && !cfg.model) {
    throw new LLMError("未配置模型名称，请先在右上角「模型设置」中填写或选择 Model。");
  }
}

function buildGeminiPayload(
  model: string,
  messages: ChatMessageParam[],
  temperature: number,
  maxTokens: number,
  thinkingLevel: ThinkingLevel
) {
  const { systemInstruction, contents } = convertMessagesForGemini(messages);
  const floor = thinkingLevel === "xhigh" ? 16384 : thinkingLevel === "high" ? 8192 : 4096;
  const effectiveMaxTokens = Math.max(maxTokens, floor);
  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens: effectiveMaxTokens,
  };
  const thinkingConfig = buildGeminiThinkingConfig(model, thinkingLevel);
  if (thinkingConfig) {
    generationConfig.thinkingConfig = thinkingConfig;
  }
  const payload: Record<string, unknown> = {
    contents,
    generationConfig,
  };
  if (systemInstruction) payload.systemInstruction = systemInstruction;
  return payload;
}

function formatNow(): string {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

async function readSseLines(
  body: ReadableStream<Uint8Array>,
  onData: (dataStr: string) => Promise<void> | void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const stripped = line.trim();
      if (!stripped.startsWith("data:")) continue;
      const dataStr = stripped.slice(5).trim();
      if (!dataStr) continue;
      if (dataStr === "[DONE]") {
        await reader.cancel().catch(() => {});
        return;
      }
      await onData(dataStr);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim().startsWith("data:")) {
    const dataStr = buffer.trim().slice(5).trim();
    if (dataStr && dataStr !== "[DONE]") await onData(dataStr);
  }
}

function combineSignals(timeoutMs: number, external?: AbortSignal): AbortSignal {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!external) return timeoutSig;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([timeoutSig, external]);
  }
  return timeoutSig;
}

async function safeUpstreamFetch(url: string, init: RequestInit): Promise<Response> {
  const resp = await fetch(url, { ...init, redirect: "manual" });
  if (String(resp.type) === "opaqueredirect" || (resp.status >= 300 && resp.status < 400)) {
    throw new LLMError(`上游接口返回重定向（HTTP ${resp.status || "3xx"}），已出于 SSRF 安全策略拦截。`);
  }
  return resp;
}

export async function chatCompletion(
  rawCfg: Partial<CloudLlmConfig> | undefined,
  messages: ChatMessageParam[],
  opts?: { temperature?: number; max_tokens?: number; timeoutMs?: number }
): Promise<{ content: string; provider: string; model: string; latency_ms: number }> {
  const cfg = resolveEffectiveConfig(rawCfg);
  validateReady(cfg, true);

  const temperature = opts?.temperature ?? cfg.temperature;
  const maxTokens = opts?.max_tokens ?? cfg.maxTokens;
  const timeoutMs = opts?.timeoutMs ?? 60000;
  const started = Date.now();

  try {
    if (cfg.protocol === "gemini_native") {
      const root = normalizeGeminiRoot(cfg.baseUrl);
      const model = normalizeGeminiModelId(cfg.model);
      const url = `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const resp = await safeUpstreamFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        body: JSON.stringify(
          buildGeminiPayload(model, messages, temperature, maxTokens, cfg.thinkingLevel)
        ),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.status >= 400) {
        const text = await resp.text();
        throw new LLMError(friendlyHttpError(resp.status, text, cfg.provider, model));
      }
      const data = (await resp.json()) as Record<string, unknown>;
      const content = extractGeminiText(data);
      if (!content.trim()) {
        const cands = (data.candidates as Array<Record<string, unknown>>) ?? [];
        const finish = cands[0]?.finishReason ? String(cands[0].finishReason) : "";
        if (finish === "MAX_TOKENS") {
          throw new LLMError(
            "模型思考过程耗尽了输出上限（finishReason=MAX_TOKENS），未生成正文，请重试或提高 max_tokens。"
          );
        }
        const reason = finish ? `（finishReason=${finish}）` : "";
        throw new LLMError(`模型未返回有效文本${reason}，请重试。`);
      }
      return {
        content: content.trim(),
        provider: cfg.provider,
        model: cfg.model,
        latency_ms: Date.now() - started,
      };
    } else {
      const base = normalizeOpenAiBase(cfg.baseUrl);
      const url = `${base}/chat/completions`;
      const oaiPayload: Record<string, unknown> = {
        model: cfg.model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
      };
      if (cfg.thinkingLevel) oaiPayload.reasoning_effort = cfg.thinkingLevel;
      const resp = await safeUpstreamFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(oaiPayload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.status >= 400) {
        const text = await resp.text();
        throw new LLMError(friendlyHttpError(resp.status, text, cfg.provider, cfg.model));
      }
      const data = (await resp.json()) as Record<string, unknown>;
      const choices = (data.choices as Array<Record<string, unknown>>) ?? [];
      if (choices.length === 0) {
        throw new LLMError("模型未返回有效文本，请重试。");
      }
      const message = choices[0].message as Record<string, unknown> | undefined;
      const rawContent = message?.content;
      const content = Array.isArray(rawContent)
        ? rawContent
            .map((p) => (p && typeof p === "object" ? String((p as Record<string, unknown>).text ?? "") : ""))
            .join("")
        : String(rawContent ?? "");
      if (!content.trim()) {
        throw new LLMError("模型未返回有效文本，请重试。");
      }
      return {
        content: content.trim(),
        provider: cfg.provider,
        model: cfg.model,
        latency_ms: Date.now() - started,
      };
    }
  } catch (err) {
    if (err instanceof LLMError) throw err;
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new LLMError(`请求模型超时（${Math.round(timeoutMs / 1000)}s），请重试。`);
    }
    throw new LLMError(`网络请求异常：${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function streamChatCompletion(
  rawCfg: Partial<CloudLlmConfig> | undefined,
  messages: ChatMessageParam[],
  onDelta: (delta: string) => Promise<void> | void,
  opts?: {
    temperature?: number;
    max_tokens?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<{ content: string; provider: string; model: string }> {
  const cfg = resolveEffectiveConfig(rawCfg);
  validateReady(cfg, true);

  const temperature = opts?.temperature ?? cfg.temperature;
  const maxTokens = opts?.max_tokens ?? cfg.maxTokens;
  const timeoutMs = opts?.timeoutMs ?? 60000;
  const signal = combineSignals(timeoutMs, opts?.signal);

  try {
    if (cfg.protocol === "gemini_native") {
      const root = normalizeGeminiRoot(cfg.baseUrl);
      const model = normalizeGeminiModelId(cfg.model);
      const url = `${root}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const resp = await safeUpstreamFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cfg.apiKey,
        },
        body: JSON.stringify(
          buildGeminiPayload(model, messages, temperature, maxTokens, cfg.thinkingLevel)
        ),
        signal,
      });
      if (resp.status >= 400) {
        const body = (await resp.text()).slice(0, 1000);
        throw new LLMError(friendlyHttpError(resp.status, body, cfg.provider, model));
      }
      if (!resp.body) {
        throw new LLMError("模型流式接口未返回响应体，请重试。");
      }

      const chunks: string[] = [];
      let lastFinish = "";
      await readSseLines(resp.body, async (dataStr) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          return;
        }
        const cands = (data.candidates as Array<Record<string, unknown>>) ?? [];
        if (cands[0]?.finishReason) lastFinish = String(cands[0].finishReason);
        const text = extractGeminiText(data);
        if (text) {
          chunks.push(text);
          await onDelta(text);
        }
      });

      const full = chunks.join("").trim();
      if (!full) {
        if (lastFinish === "MAX_TOKENS") {
          throw new LLMError(
            "模型思考过程耗尽了输出上限（finishReason=MAX_TOKENS），未生成正文，请重试或提高 max_tokens。"
          );
        }
        const reason = lastFinish ? `（finishReason=${lastFinish}）` : "";
        throw new LLMError(`模型流式响应未返回有效文本${reason}，请重试。`);
      }
      return { content: full, provider: cfg.provider, model: cfg.model };
    } else {
      const base = normalizeOpenAiBase(cfg.baseUrl);
      const url = `${base}/chat/completions`;
      const oaiStreamPayload: Record<string, unknown> = {
        model: cfg.model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: true,
      };
      if (cfg.thinkingLevel) oaiStreamPayload.reasoning_effort = cfg.thinkingLevel;
      const resp = await safeUpstreamFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(oaiStreamPayload),
        signal,
      });
      if (resp.status >= 400) {
        const body = (await resp.text()).slice(0, 1000);
        throw new LLMError(friendlyHttpError(resp.status, body, cfg.provider, cfg.model));
      }
      if (!resp.body) {
        throw new LLMError("模型流式接口未返回响应体，请重试。");
      }

      const chunks: string[] = [];
      await readSseLines(resp.body, async (dataStr) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          return;
        }
        const choices = (data.choices as Array<Record<string, unknown>>) ?? [];
        if (choices.length === 0) return;
        const deltaObj = choices[0].delta as Record<string, unknown> | undefined;
        const delta = deltaObj?.content;
        if (typeof delta === "string" && delta) {
          chunks.push(delta);
          await onDelta(delta);
        }
      });

      const full = chunks.join("").trim();
      if (!full) {
        throw new LLMError(
          "模型未返回有效文本，请重试（若使用思考模型，可能因输出额度被思考过程占满）。"
        );
      }
      return { content: full, provider: cfg.provider, model: cfg.model };
    }
  } catch (err) {
    if (err instanceof LLMError) throw err;
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new LLMError(`流式请求超时（${Math.round(timeoutMs / 1000)}s），请重试。`);
    }
    throw new LLMError(`网络请求异常：${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function testConnection(
  rawCfg: Partial<CloudLlmConfig> | undefined
): Promise<TestConnectionResponse> {
  const cfg = resolveEffectiveConfig(rawCfg);
  const started = Date.now();
  try {
    const res = await chatCompletion(
      rawCfg,
      [{ role: "user", content: "请只回复四个字：连接成功" }],
      { temperature: 0, max_tokens: 2048, timeoutMs: 25000 }
    );
    return {
      ok: true,
      provider: res.provider,
      model: res.model,
      latency_ms: res.latency_ms,
      reply: res.content.slice(0, 120),
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.model,
      latency_ms: Date.now() - started,
      reply: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listModels(
  rawCfg: Partial<CloudLlmConfig> | undefined
): Promise<FetchModelsResponse> {
  const cfg = resolveEffectiveConfig(rawCfg);
  const started = Date.now();
  try {
    validateReady(cfg, false);
    const models: ModelInfo[] = [];

    if (cfg.protocol === "gemini_native") {
      const root = normalizeGeminiRoot(cfg.baseUrl);
      let pageToken: string | null = null;
      for (let page = 0; page < 5; page++) {
        const u = new URL(`${root}/v1beta/models`);
        u.searchParams.set("pageSize", "200");
        if (pageToken) u.searchParams.set("pageToken", pageToken);

        const resp = await safeUpstreamFetch(u.toString(), {
          method: "GET",
          headers: { "x-goog-api-key": cfg.apiKey },
          signal: AbortSignal.timeout(25000),
        });
        if (resp.status >= 400) {
          const text = await resp.text();
          throw new LLMError(friendlyHttpError(resp.status, text, cfg.provider, "models"));
        }
        const data = (await resp.json()) as Record<string, unknown>;
        const items = (data.models as Array<Record<string, unknown>>) ?? [];
        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          const methods = item.supportedGenerationMethods;
          if (Array.isArray(methods) && !methods.includes("generateContent")) {
            continue;
          }
          const rawId = String(item.name ?? "").trim();
          if (!rawId) continue;
          const modelId = normalizeGeminiModelId(rawId);
          if (isNonChatGeminiModel(modelId)) continue;
          models.push({
            id: modelId,
            raw_id: rawId,
            display_name: String(item.displayName || modelId).trim(),
            input_token_limit:
              typeof item.inputTokenLimit === "number" ? item.inputTokenLimit : null,
            output_token_limit:
              typeof item.outputTokenLimit === "number" ? item.outputTokenLimit : null,
            description: String(item.description ?? "").slice(0, 160),
          });
        }
        const nextToken = data.nextPageToken;
        if (!nextToken) break;
        pageToken = String(nextToken);
      }
    } else {
      const base = normalizeOpenAiBase(cfg.baseUrl);
      const resp = await safeUpstreamFetch(`${base}/models`, {
        method: "GET",
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        signal: AbortSignal.timeout(25000),
      });
      if (resp.status >= 400) {
        const text = await resp.text();
        throw new LLMError(friendlyHttpError(resp.status, text, cfg.provider, "models"));
      }
      const data = (await resp.json()) as Record<string, unknown>;
      const items = (data.data as Array<Record<string, unknown>>) ?? [];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const rawId = String(item.id ?? "").trim();
        if (!rawId) continue;
        const display = rawId.startsWith("models/")
          ? rawId.slice("models/".length)
          : rawId;
        const ctxLimit =
          typeof item.context_length === "number"
            ? item.context_length
            : typeof item.inputTokenLimit === "number"
              ? item.inputTokenLimit
              : null;
        models.push({
          id: rawId,
          raw_id: rawId,
          display_name: String(item.display_name || display),
          input_token_limit: ctxLimit,
          output_token_limit: null,
          description: "",
        });
      }
    }

    const sorted = sortModels(models);
    return {
      ok: true,
      provider: cfg.provider,
      models: sorted,
      total: sorted.length,
      latency_ms: Date.now() - started,
      fetched_at: formatNow(),
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      provider: cfg.provider,
      models: [],
      total: 0,
      latency_ms: Date.now() - started,
      fetched_at: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
