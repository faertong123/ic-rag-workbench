import {
  DEFAULT_MIN_SCORE,
  DEFAULT_TOP_K,
  LLMError,
  getPreset,
} from "./config.ts";
import { gradeAnswer } from "./eval/grader.ts";
import { BUILTIN_DOCS, EVAL_QUESTIONS } from "./generated/builtinData.ts";
import {
  chatCompletion,
  listModels,
  streamChatCompletion,
  testConnection,
} from "./llm/client.ts";
import {
  REFUSAL_PREFIX,
  SYSTEM_PROMPT,
  buildMessages,
  buildRetrievalQuery,
  buildThresholdRefusalMessage,
  extractCitations,
  isRefusalAnswer,
  sanitizeHistory,
} from "./rag/prompts.ts";
import { HybridRetriever } from "./rag/retriever.ts";
import type {
  ChatResponse,
  CloudLlmConfig,
  CustomDocInput,
  EvalItemResult,
  HistoryTurn,
  PromptInfo,
} from "./types.ts";

export interface Env {
  ASSETS: Fetcher;
}

const MAX_CUSTOM_DOCS = 20;
const MAX_CUSTOM_TOTAL_CHARS = 1_600_000;
const MAX_QUESTION_CHARS = 2000;
const MAX_REQUEST_BODY_BYTES = 2_500_000;

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
};

const builtinRetriever = new HybridRetriever(BUILTIN_DOCS);

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
    },
  });
}

function clampTopK(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_TOP_K;
  return Math.max(1, Math.min(8, Math.round(n)));
}

function clampMinScore(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_MIN_SCORE;
  return Math.max(0.05, Math.min(0.8, n));
}

function sanitizeCustomDocs(raw: unknown): CustomDocInput[] {
  if (!Array.isArray(raw)) return [];
  const valid: CustomDocInput[] = [];
  let totalChars = 0;
  for (const item of raw.slice(0, MAX_CUSTOM_DOCS)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const filename = String(rec.filename ?? "").trim().slice(0, 180);
    const content = String(rec.content ?? "");
    const docId = String(rec.doc_id ?? filename).trim().slice(0, 180);
    if (!filename || !content) continue;
    if (totalChars + content.length > MAX_CUSTOM_TOTAL_CHARS) break;
    totalChars += content.length;
    valid.push({ doc_id: docId || filename, filename, content });
  }
  return valid;
}

function getRetrieverForRequest(customDocs: CustomDocInput[]): HybridRetriever {
  if (customDocs.length === 0) return builtinRetriever;
  return new HybridRetriever(BUILTIN_DOCS, customDocs);
}

function buildAttribution(providerId: string, modelName: string) {
  const preset = getPreset(providerId);
  const label = preset?.label ?? (providerId || "未选择服务商");
  const model = modelName || "尚未选择模型";
  let protoDesc: string;
  if (preset?.protocol === "gemini_native") {
    protoDesc =
      "当前通过 Google AI Studio 官方原生 generateContent 接口调用（Cloudflare 边缘节点直连免代理），自动过滤思考过程块。";
  } else {
    protoDesc =
      "当前通过标准 OpenAI Chat Completions 兼容协议调用（经 Cloudflare 边缘节点安全转发）。";
  }

  return [
    {
      category: "当前使用模型",
      name: `${label} · ${model}`,
      detail: protoDesc,
      url: preset?.docs_url ?? "",
    },
    {
      category: "云端安全模式",
      name: "Cloudflare Workers + 纯访客自填 BYOK",
      detail:
        "站点本身不存储任何 API Key 或个人隐私文档；每位访客填入的密钥、缓存的模型列表及临时上传的 .md/.txt 文档仅保存在各自浏览器 localStorage 中。",
      url: "https://workers.cloudflare.com/",
    },
    {
      category: "核心架构与开源库",
      name: "TypeScript · Cloudflare Workers · React · Vite · Lucide",
      detail:
        "云端版采用轻量级混合检索（Okapi BM25 + 字符 2/3-gram 余弦相似度 + 集成电路领域词表），并完整保留本地 Python FastAPI 版本。",
      url: "https://developers.cloudflare.com/workers/",
    },
    {
      category: "专业知识库",
      name: "集成电路工程技术 10 份结构化笔记（62 切片）",
      detail:
        "涵盖半导体物理与 PN 结、CMOS 制造工艺、封装测试、光电器件与 CIS、集成电路导论、FinFET/GAA 先进器件、Verilog HDL、模拟集成电路、数字 IC 后端 EDA 与 STA 及半导体存储器。支持上传 .md / .txt 扩展（存浏览器本地）。",
      url: "",
    },
  ];
}

function formatSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function readJsonBody<T = Record<string, unknown>>(request: Request): Promise<T> {
  const lenHeader = request.headers.get("content-length");
  if (lenHeader) {
    const parsedLen = Number(lenHeader);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_REQUEST_BODY_BYTES) {
      throw new LLMError("请求体超过大小限制（2.5 MB）");
    }
  }
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw new LLMError("读取请求体失败");
  }
  if (rawText.length > MAX_REQUEST_BODY_BYTES) {
    throw new LLMError("请求体超过大小限制（2.5 MB）");
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new LLMError("请求体 JSON 格式无效");
  }
}

async function runSingleRag(params: {
  question: string;
  topK: number;
  minScore: number;
  llmConfig: Partial<CloudLlmConfig> | undefined;
  customDocs: CustomDocInput[];
  history?: HistoryTurn[];
}): Promise<ChatResponse> {
  const started = Date.now();
  const retriever = getRetrieverForRequest(params.customDocs);
  const retrievalQuery = buildRetrievalQuery(params.question, params.history);
  const sources = retriever.retrieve(retrievalQuery, params.topK);
  const topScore = sources.length > 0 ? sources[0].score : 0;

  if (sources.length === 0 || topScore < params.minScore) {
    return {
      question: params.question,
      answer: buildThresholdRefusalMessage(params.question, topScore, params.minScore),
      sources,
      cited_indices: [],
      refused: true,
      refusal_reason: "retrieval_below_threshold",
      top_score: topScore,
      min_score: params.minScore,
      provider: params.llmConfig?.provider ?? "gemini_native",
      model: params.llmConfig?.model ?? "",
      latency_ms: Date.now() - started,
      llm_called: false,
    };
  }

  const messages = buildMessages(params.question, sources, params.history);
  const llmRes = await chatCompletion(params.llmConfig, messages);
  const refused = isRefusalAnswer(llmRes.content);
  const cited = extractCitations(llmRes.content, sources.length);

  return {
    question: params.question,
    answer: llmRes.content,
    sources,
    cited_indices: cited,
    refused,
    refusal_reason: refused ? "model_refusal" : null,
    top_score: topScore,
    min_score: params.minScore,
    provider: llmRes.provider,
    model: llmRes.model,
    latency_ms: Date.now() - started,
    llm_called: true,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const method = request.method.toUpperCase();

    if (pathname === "/favicon.ico" && method === "GET") {
      const iconUrl = new URL("/favicon.png", request.url);
      const assetResp = await env.ASSETS.fetch(new Request(iconUrl.toString()));
      if (!assetResp.ok) return new Response(null, { status: 404 });
      return new Response(assetResp.body, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "no-cache",
        },
      });
    }

    if (!pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (pathname === "/api/health" && method === "GET") {
        return jsonResponse({
          status: "ok",
          mode: "cloud_byok",
          byok: true,
          docs: BUILTIN_DOCS.length,
          chunks: builtinRetriever.chunks.length,
        });
      }

      if (pathname === "/api/prompt" && method === "GET") {
        const provider = searchParams.get("provider") ?? "gemini_native";
        const model = searchParams.get("model") ?? "";
        const minScore = clampMinScore(searchParams.get("min_score") ?? DEFAULT_MIN_SCORE);
        const topK = clampTopK(searchParams.get("top_k") ?? DEFAULT_TOP_K);
        const info: PromptInfo = {
          system_prompt: SYSTEM_PROMPT,
          refusal_prefix: REFUSAL_PREFIX,
          top_k: topK,
          min_score: minScore,
          retrieval_strategy:
            "混合检索（云端 TS）：0.45 × BM25(归一化) + 0.35 × 字符 2/3-gram 余弦相似度 + 0.20 × 关键术语覆盖率（Intl.Segmenter + 集成电路领域词表）",
          dual_refusal_layers: [
            {
              layer: "第一道防线：检索门控拒答",
              description: `若 Top-1 片段综合相关度低于阈值 ${minScore.toFixed(2)}，系统直接触发拒答并跳过大模型调用，从源头杜绝幻觉且零 API 浪费。`,
            },
            {
              layer: "第二道防线：提示词约束拒答",
              description: `通过严格 System Prompt 要求模型仅依据 [来源 X] 作答；若片段仍不足以支撑答案，必须以「${REFUSAL_PREFIX}」开头明确拒答。`,
            },
          ],
          attribution: buildAttribution(provider, model),
        };
        return jsonResponse(info);
      }

      if (pathname === "/api/docs" && method === "GET") {
        return jsonResponse(builtinRetriever.listDocuments());
      }

      if (pathname.startsWith("/api/docs/") && method === "GET") {
        let docId: string;
        try {
          docId = decodeURIComponent(pathname.slice("/api/docs/".length));
        } catch {
          return jsonResponse({ detail: "非法的文档 ID 编码" }, 400);
        }
        if (!docId || docId.includes("/") || docId.includes("\\") || docId.includes("..")) {
          return jsonResponse({ detail: "非法的文档 ID" }, 400);
        }
        const doc = builtinRetriever.getDocument(docId);
        if (!doc) return jsonResponse({ detail: "未找到该文档" }, 404);
        return jsonResponse(doc);
      }

      if (pathname === "/api/eval/questions" && method === "GET") {
        return jsonResponse(EVAL_QUESTIONS);
      }

      if (pathname === "/api/config/test" && method === "POST") {
        const body = await readJsonBody<Partial<CloudLlmConfig>>(request);
        const res = await testConnection(body);
        return jsonResponse(res);
      }

      if (pathname === "/api/config/models" && method === "POST") {
        const body = await readJsonBody<Partial<CloudLlmConfig>>(request);
        const res = await listModels(body);
        return jsonResponse(res);
      }

      if (pathname === "/api/chat" && method === "POST") {
        const body = await readJsonBody<{
          question?: string;
          top_k?: number;
          min_score?: number;
          llm_config?: Partial<CloudLlmConfig>;
          custom_docs?: CustomDocInput[];
          history?: HistoryTurn[];
        }>(request);
        const question = String(body.question ?? "").trim();
        if (!question) {
          return jsonResponse({ detail: "问题不能为空" }, 400);
        }
        if (question.length > MAX_QUESTION_CHARS) {
          return jsonResponse({ detail: `问题长度不能超过 ${MAX_QUESTION_CHARS} 字符` }, 400);
        }
        const resp = await runSingleRag({
          question,
          topK: clampTopK(body.top_k),
          minScore: clampMinScore(body.min_score),
          llmConfig: body.llm_config,
          customDocs: sanitizeCustomDocs(body.custom_docs),
          history: sanitizeHistory(body.history),
        });
        return jsonResponse(resp);
      }

      if (pathname === "/api/chat/stream" && method === "POST") {
        const body = await readJsonBody<{
          question?: string;
          top_k?: number;
          min_score?: number;
          llm_config?: Partial<CloudLlmConfig>;
          custom_docs?: CustomDocInput[];
          history?: HistoryTurn[];
        }>(request);
        const question = String(body.question ?? "").trim();
        if (!question) {
          return jsonResponse({ detail: "问题不能为空" }, 400);
        }
        if (question.length > MAX_QUESTION_CHARS) {
          return jsonResponse({ detail: `问题长度不能超过 ${MAX_QUESTION_CHARS} 字符` }, 400);
        }

        const topK = clampTopK(body.top_k);
        const minScore = clampMinScore(body.min_score);
        const customDocs = sanitizeCustomDocs(body.custom_docs);
        const llmConfig = body.llm_config;
        const history = sanitizeHistory(body.history);

        const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
        const writer = writable.getWriter();
        const encoder = new TextEncoder();
        let closed = false;

        const send = async (event: string, data: unknown) => {
          if (closed) return;
          try {
            await writer.write(encoder.encode(formatSse(event, data)));
          } catch {
            closed = true;
          }
        };

        (async () => {
          const started = Date.now();
          try {
            const retriever = getRetrieverForRequest(customDocs);
            const retrievalQuery = buildRetrievalQuery(question, history);
            const sources = retriever.retrieve(retrievalQuery, topK);
            const topScore = sources.length > 0 ? sources[0].score : 0;

            await send("retrieval", {
              sources,
              top_score: topScore,
              min_score: minScore,
              threshold_passed: sources.length > 0 && topScore >= minScore,
            });

            if (sources.length === 0 || topScore < minScore) {
              const answer = buildThresholdRefusalMessage(question, topScore, minScore);
              await send("delta", { text: answer });
              const donePayload: ChatResponse = {
                question,
                answer,
                sources,
                cited_indices: [],
                refused: true,
                refusal_reason: "retrieval_below_threshold",
                top_score: topScore,
                min_score: minScore,
                provider: llmConfig?.provider ?? "gemini_native",
                model: llmConfig?.model ?? "",
                latency_ms: Date.now() - started,
                llm_called: false,
              };
              await send("done", donePayload);
              return;
            }

            const messages = buildMessages(question, sources, history);
            const streamRes = await streamChatCompletion(
              llmConfig,
              messages,
              async (delta) => {
                await send("delta", { text: delta });
              },
              { signal: request.signal }
            );
            const refused = isRefusalAnswer(streamRes.content);
            const cited = extractCitations(streamRes.content, sources.length);
            const donePayload: ChatResponse = {
              question,
              answer: streamRes.content,
              sources,
              cited_indices: cited,
              refused,
              refusal_reason: refused ? "model_refusal" : null,
              top_score: topScore,
              min_score: minScore,
              provider: streamRes.provider,
              model: streamRes.model,
              latency_ms: Date.now() - started,
              llm_called: true,
            };
            await send("done", donePayload);
          } catch (err) {
            await send("error", {
              message: err instanceof Error ? err.message : String(err),
            });
          } finally {
            if (!closed) {
              closed = true;
              await writer.close().catch(() => {});
            }
          }
        })();

        return new Response(readable, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
            ...SECURITY_HEADERS,
          },
        });
      }

      if (pathname === "/api/eval/item" && method === "POST") {
        const body = await readJsonBody<{
          question_id?: string;
          top_k?: number;
          min_score?: number;
          llm_config?: Partial<CloudLlmConfig>;
          custom_docs?: CustomDocInput[];
        }>(request);

        const qid = String(body.question_id ?? "").trim();
        const item = EVAL_QUESTIONS.find((q) => q.id === qid);
        if (!item) {
          return jsonResponse({ detail: `未找到评测题目：${qid}` }, 404);
        }

        let result: EvalItemResult;
        try {
          const resp = await runSingleRag({
            question: item.question,
            topK: clampTopK(body.top_k),
            minScore: clampMinScore(body.min_score),
            llmConfig: body.llm_config,
            customDocs: sanitizeCustomDocs(body.custom_docs),
          });
          result = gradeAnswer({
            item,
            answer: resp.answer,
            refused: resp.refused,
            refusal_reason: resp.refusal_reason,
            sources: resp.sources,
            cited_indices: resp.cited_indices,
            top_score: resp.top_score,
            latency_ms: resp.latency_ms,
          });
        } catch (err) {
          result = gradeAnswer({
            item,
            answer: "",
            refused: false,
            refusal_reason: null,
            sources: [],
            cited_indices: [],
            top_score: 0,
            latency_ms: 0,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return jsonResponse(result);
      }

      return jsonResponse({ detail: "API endpoint not found" }, 404);
    } catch (err) {
      if (err instanceof LLMError) {
        return jsonResponse({ detail: err.message }, 400);
      }
      return jsonResponse({ detail: "服务端内部错误，请稍后重试" }, 500);
    }
  },
};
