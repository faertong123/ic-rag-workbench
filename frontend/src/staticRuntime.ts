import {
  DEFAULT_MIN_SCORE,
  DEFAULT_TOP_K,
  getPreset,
} from "../../worker/src/config.ts";
import { gradeAnswer } from "../../worker/src/eval/grader.ts";
import {
  listModels,
  streamChatCompletion,
  testConnection,
  chatCompletion,
} from "../../worker/src/llm/client.ts";
import {
  REFUSAL_PREFIX,
  SYSTEM_PROMPT,
  buildMessages,
  buildRetrievalQuery,
  buildThresholdRefusalMessage,
  extractCitations,
  isRefusalAnswer,
  sanitizeHistory,
} from "../../worker/src/rag/prompts.ts";
import { HybridRetriever } from "../../worker/src/rag/retriever.ts";
import type { BuiltinDocSeed, CustomDocInput } from "../../worker/src/types.ts";
import {
  buildEvalSummary,
  cacheLocalProviderModels,
  getActiveLlmRequestConfig,
  getCustomDocDetail,
  getCustomDocInputs,
  getCustomDocSummaries,
  getLocalPublicConfig,
  markLocalProviderVerified,
  resolveDraftForWorker,
} from "./cloudByok";
import type {
  ChatResponse,
  ConfigUpdatePayload,
  DocumentDetail,
  DocumentSummary,
  EvalItemResult,
  EvalQuestion,
  FetchModelsResponse,
  PromptInfo,
  RetrievedChunk,
  TestConnectionResponse,
} from "./types";

interface StaticKbBundle {
  docs: BuiltinDocSeed[];
  evalQuestions: EvalQuestion[];
}

export interface StaticChatStreamHandlers {
  onRetrieval: (payload: {
    sources: RetrievedChunk[];
    top_score: number;
    min_score: number;
    threshold_passed: boolean;
  }) => void;
  onDelta: (text: string) => void;
  onDone: (resp: ChatResponse) => void;
  onError: (message: string) => void;
}

export interface StaticEvalStreamHandlers {
  onStart: (total: number) => void;
  onProgress: (index: number, total: number, id: string, question: string) => void;
  onItem: (
    index: number,
    total: number,
    result: EvalItemResult,
    passedSoFar: number
  ) => void;
  onSummary: (summary: ReturnType<typeof buildEvalSummary>) => void;
}

let kbPromise: Promise<StaticKbBundle> | null = null;
let builtinRetrieverCache: HybridRetriever | null = null;

async function loadKb(): Promise<StaticKbBundle> {
  if (!kbPromise) {
    const baseUrl = import.meta.env.BASE_URL || "/";
    kbPromise = fetch(`${baseUrl}static-kb.json`).then(async (resp) => {
      if (!resp.ok) {
        throw new Error(`加载内置知识库失败（HTTP ${resp.status}）`);
      }
      return (await resp.json()) as StaticKbBundle;
    });
  }
  return kbPromise;
}

async function getBuiltinRetriever(): Promise<HybridRetriever> {
  if (!builtinRetrieverCache) {
    const kb = await loadKb();
    builtinRetrieverCache = new HybridRetriever(kb.docs);
  }
  return builtinRetrieverCache;
}

async function getRetriever(customDocs: CustomDocInput[]): Promise<HybridRetriever> {
  if (customDocs.length === 0) return getBuiltinRetriever();
  const kb = await loadKb();
  return new HybridRetriever(kb.docs, customDocs);
}

function formatCorsAwareError(rawMessage: string): string {
  const low = rawMessage.toLowerCase();
  if (
    low.includes("failed to fetch") ||
    low.includes("networkerror") ||
    low.includes("load failed") ||
    low.includes("cors")
  ) {
    return `${rawMessage}（提示：浏览器直连模式受目标接口 CORS 跨域策略限制。建议使用支持浏览器直连的 Google Gemini / DeepSeek / 支持跨域的中转端点，或在本地运行 FastAPI / Cloudflare Workers 版本。）`;
  }
  return rawMessage;
}

export function buildOfflineRetrievalAnswer(
  question: string,
  sources: RetrievedChunk[]
): string {
  const header = `已从内置与本地知识库检索到 **${sources.length}** 条与「${question.trim()}」最相关的原文片段（当前为**免 Key 离线检索模式**）：\n\n`;
  const body = sources
    .map((s) => {
      const snippet = s.content.replace(/\n{3,}/g, "\n\n").trim();
      return `**[来源 ${s.rank}]** \`${s.doc_name}\` · ${s.section}（相关度 \`${s.score.toFixed(2)}\`）\n${snippet}`;
    })
    .join("\n\n---\n\n");
  const footer =
    "\n\n---\n\n> 💡 当前未配置 API Key / 模型，已直接返回可溯源原文摘录并启用完整门控拒答。点击右上角填入自有 API Key（仅存本机浏览器，支持 CORS 的端点可直接流式调用）即可解锁大模型综合总结。";
  return `${header}${body}${footer}`;
}

export async function staticFetchDocs(): Promise<DocumentSummary[]> {
  const retriever = await getBuiltinRetriever();
  const builtin = retriever.listDocuments();
  const custom = getCustomDocSummaries();
  return [...builtin, ...custom].sort((a, b) => a.doc_id.localeCompare(b.doc_id));
}

export async function staticFetchDocDetail(docId: string): Promise<DocumentDetail> {
  const localDoc = getCustomDocDetail(docId);
  if (localDoc) return localDoc;
  const retriever = await getBuiltinRetriever();
  const doc = retriever.getDocument(docId);
  if (!doc) throw new Error("未找到该文档");
  return doc;
}

export async function staticFetchEvalQuestions(): Promise<EvalQuestion[]> {
  const kb = await loadKb();
  return kb.evalQuestions;
}

export async function staticFetchPromptInfo(): Promise<PromptInfo> {
  const cfg = getLocalPublicConfig();
  const kb = await loadKb();
  const retriever = await getBuiltinRetriever();
  const preset = getPreset(cfg.provider);
  const label = preset?.label ?? (cfg.provider || "未选择服务商");
  const model = cfg.model || "Hybrid-BM25 (Offline)";
  const topK = cfg.top_k || DEFAULT_TOP_K;
  const minScore = cfg.min_score || DEFAULT_MIN_SCORE;

  return {
    system_prompt: SYSTEM_PROMPT,
    refusal_prefix: REFUSAL_PREFIX,
    top_k: topK,
    min_score: minScore,
    retrieval_strategy:
      "混合检索（纯浏览器 TS）：0.45 × BM25(归一化) + 0.35 × 字符 2/3-gram 余弦相似度 + 0.20 × 关键术语覆盖率（Intl.Segmenter + 集成电路领域词表）",
    dual_refusal_layers: [
      {
        layer: "第一道防线：检索门控拒答",
        description: `若 Top-1 片段综合相关度低于阈值 ${minScore.toFixed(2)}，系统直接在浏览器端触发拒答，免 API Key 且零 Token 消耗。`,
      },
      {
        layer: "第二道防线：提示词约束拒答",
        description: `配置自有 Key 并调用大模型时，严格要求仅依据 [来源 X] 作答；证据不足必须以「${REFUSAL_PREFIX}」开头明确拒答。`,
      },
    ],
    attribution: [
      {
        category: "当前运行模式",
        name: `${label} · ${model}`,
        detail:
          "当前为纯浏览器静态网页版（GitHub Pages 托管），零服务端、零数据库；免 Key 时自动启用离线混合检索与拒答门控，填入支持 CORS 的 API Key 后可由浏览器直连模型接口。",
        url: preset?.docs_url ?? "",
      },
      {
        category: "隐私与安全",
        name: "纯前端 BYOK · 浏览器 localStorage 隔离存储",
        detail:
          "站点不留存任何 API Key、对话记录或临时上传文档；所有密钥缓存与自定义 .md / .txt 文档仅保存在访客自己的浏览器本地。",
        url: "",
      },
      {
        category: "专业知识库",
        name: `集成电路工程技术 ${kb.docs.length} 份结构化笔记（${retriever.chunks.length} 切片）`,
        detail:
          "涵盖半导体物理与 PN 结、CMOS 制造工艺、封装测试、光电器件与 CIS、集成电路导论、FinFET/GAA 先进器件、Verilog HDL、模拟集成电路、数字 IC 后端 EDA 与 STA 及半导体存储器。",
        url: "",
      },
      {
        category: "核心架构与开源库",
        name: "TypeScript · React 18 · Vite 6 · KaTeX · Lucide",
        detail:
          "静态网页版复用与边缘 Workers 版相同的纯 TypeScript 检索、分块与评测引擎，并完整保留本地 Python FastAPI 版本（支持 .pdf 与 Ollama）。",
        url: "https://github.com/faertong123/ic-rag-workbench",
      },
    ],
  };
}

export async function staticTestConnection(
  payload: Partial<ConfigUpdatePayload>
): Promise<TestConnectionResponse> {
  const resolved = resolveDraftForWorker(payload);
  const res = await testConnection(resolved);
  if (res.ok) {
    markLocalProviderVerified(resolved.provider, resolved.api_key);
    return res;
  }
  return {
    ...res,
    error: res.error ? formatCorsAwareError(res.error) : null,
  };
}

export async function staticFetchProviderModels(
  payload: Partial<ConfigUpdatePayload>
): Promise<FetchModelsResponse> {
  const resolved = resolveDraftForWorker(payload);
  const res = await listModels(resolved);
  if (res.ok) {
    cacheLocalProviderModels(
      resolved.provider,
      resolved.api_key,
      res.models,
      res.fetched_at
    );
    return res;
  }
  return {
    ...res,
    error: res.error ? formatCorsAwareError(res.error) : null,
  };
}

export async function staticAskChat(
  question: string,
  history: Array<{ role: "user" | "assistant"; content: string }> = []
): Promise<ChatResponse> {
  const started = Date.now();
  const reqCfg = getActiveLlmRequestConfig();
  const customDocs = getCustomDocInputs();
  const safeHist = sanitizeHistory(history);
  const retriever = await getRetriever(customDocs);
  const retrievalQuery = buildRetrievalQuery(question, safeHist);
  const sources = retriever.retrieve(retrievalQuery, reqCfg.top_k);
  const topScore = sources.length > 0 ? sources[0].score : 0;

  if (sources.length === 0 || topScore < reqCfg.min_score) {
    return {
      question,
      answer: buildThresholdRefusalMessage(question, topScore, reqCfg.min_score),
      sources,
      cited_indices: [],
      refused: true,
      refusal_reason: "retrieval_below_threshold",
      top_score: topScore,
      min_score: reqCfg.min_score,
      provider: reqCfg.llm_config.provider,
      model: reqCfg.llm_config.model || "Hybrid-BM25 (Offline)",
      latency_ms: Date.now() - started,
      llm_called: false,
    };
  }

  const hasByok = Boolean(reqCfg.llm_config.api_key && reqCfg.llm_config.model);
  if (!hasByok) {
    const answer = buildOfflineRetrievalAnswer(question, sources);
    return {
      question,
      answer,
      sources,
      cited_indices: extractCitations(answer, sources.length),
      refused: false,
      refusal_reason: null,
      top_score: topScore,
      min_score: reqCfg.min_score,
      provider: "offline_rag",
      model: "Hybrid-BM25 (Offline)",
      latency_ms: Date.now() - started,
      llm_called: false,
    };
  }

  const messages = buildMessages(question, sources, safeHist);
  try {
    const llmRes = await chatCompletion(reqCfg.llm_config, messages);
    const refused = isRefusalAnswer(llmRes.content);
    return {
      question,
      answer: llmRes.content,
      sources,
      cited_indices: extractCitations(llmRes.content, sources.length),
      refused,
      refusal_reason: refused ? "model_refusal" : null,
      top_score: topScore,
      min_score: reqCfg.min_score,
      provider: llmRes.provider,
      model: llmRes.model,
      latency_ms: Date.now() - started,
      llm_called: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(formatCorsAwareError(msg));
  }
}

export async function staticStreamChat(
  question: string,
  handlers: StaticChatStreamHandlers,
  signal?: AbortSignal,
  history: Array<{ role: "user" | "assistant"; content: string }> = []
): Promise<void> {
  const started = Date.now();
  const reqCfg = getActiveLlmRequestConfig();
  const customDocs = getCustomDocInputs();
  const safeHist = sanitizeHistory(history);
  const retriever = await getRetriever(customDocs);
  const retrievalQuery = buildRetrievalQuery(question, safeHist);
  const sources = retriever.retrieve(retrievalQuery, reqCfg.top_k);
  const topScore = sources.length > 0 ? sources[0].score : 0;

  handlers.onRetrieval({
    sources,
    top_score: topScore,
    min_score: reqCfg.min_score,
    threshold_passed: sources.length > 0 && topScore >= reqCfg.min_score,
  });

  if (sources.length === 0 || topScore < reqCfg.min_score) {
    const answer = buildThresholdRefusalMessage(question, topScore, reqCfg.min_score);
    handlers.onDelta(answer);
    handlers.onDone({
      question,
      answer,
      sources,
      cited_indices: [],
      refused: true,
      refusal_reason: "retrieval_below_threshold",
      top_score: topScore,
      min_score: reqCfg.min_score,
      provider: reqCfg.llm_config.provider,
      model: reqCfg.llm_config.model || "Hybrid-BM25 (Offline)",
      latency_ms: Date.now() - started,
      llm_called: false,
    });
    return;
  }

  const hasByok = Boolean(reqCfg.llm_config.api_key && reqCfg.llm_config.model);
  if (!hasByok) {
    const answer = buildOfflineRetrievalAnswer(question, sources);
    handlers.onDelta(answer);
    handlers.onDone({
      question,
      answer,
      sources,
      cited_indices: extractCitations(answer, sources.length),
      refused: false,
      refusal_reason: null,
      top_score: topScore,
      min_score: reqCfg.min_score,
      provider: "offline_rag",
      model: "Hybrid-BM25 (Offline)",
      latency_ms: Date.now() - started,
      llm_called: false,
    });
    return;
  }

  const messages = buildMessages(question, sources, safeHist);
  try {
    const streamRes = await streamChatCompletion(
      reqCfg.llm_config,
      messages,
      async (delta) => {
        handlers.onDelta(delta);
      },
      { signal }
    );
    const refused = isRefusalAnswer(streamRes.content);
    handlers.onDone({
      question,
      answer: streamRes.content,
      sources,
      cited_indices: extractCitations(streamRes.content, sources.length),
      refused,
      refusal_reason: refused ? "model_refusal" : null,
      top_score: topScore,
      min_score: reqCfg.min_score,
      provider: streamRes.provider,
      model: streamRes.model,
      latency_ms: Date.now() - started,
      llm_called: true,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    handlers.onError(formatCorsAwareError(msg));
  }
}

export async function staticStreamEvaluation(
  handlers: StaticEvalStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const questions = await staticFetchEvalQuestions();
  const total = questions.length;
  const reqCfg = getActiveLlmRequestConfig();
  const hasByok = Boolean(reqCfg.llm_config.api_key && reqCfg.llm_config.model);
  const results: EvalItemResult[] = [];

  handlers.onStart(total);

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const q = questions[i];
    handlers.onProgress(i + 1, total, q.id, q.question);

    let itemResult: EvalItemResult;
    try {
      const resp = await staticAskChat(q.question, []);
      itemResult = gradeAnswer({
        item: q,
        answer: resp.answer,
        refused: resp.refused,
        refusal_reason: resp.refusal_reason,
        sources: resp.sources,
        cited_indices: resp.cited_indices,
        top_score: resp.top_score,
        latency_ms: resp.latency_ms,
      });
    } catch (err) {
      itemResult = gradeAnswer({
        item: q,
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

    results.push(itemResult);
    const passedSoFar = results.filter((r) => r.passed).length;
    handlers.onItem(i + 1, total, itemResult, passedSoFar);
  }

  handlers.onSummary(
    buildEvalSummary(
      results,
      hasByok ? reqCfg.llm_config.provider : "offline_rag",
      hasByok ? reqCfg.llm_config.model : "Hybrid-BM25 (Offline)"
    )
  );
}
