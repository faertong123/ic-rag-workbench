import {
  buildEvalSummary,
  cacheLocalProviderModels,
  deleteLocalDoc,
  getActiveLlmRequestConfig,
  getCustomDocDetail,
  getCustomDocInputs,
  getCustomDocSummaries,
  getLocalPublicConfig,
  markLocalProviderVerified,
  resolveDraftForWorker,
  revealLocalKey,
  saveLocalConfig,
  uploadLocalDoc,
} from "./cloudByok";
import type {
  ChatResponse,
  ConfigUpdatePayload,
  DocumentDetail,
  DocumentSummary,
  EvalItemResult,
  EvalQuestion,
  EvalSummary,
  FetchModelsResponse,
  PromptInfo,
  PublicConfig,
  RetrievedChunk,
  TestConnectionResponse,
} from "./types";

const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === "1";

const loadStaticRuntime = () => import("./staticRuntime");

let cachedModePromise: Promise<"local" | "cloud_byok" | "static_web"> | null = null;

export function getRuntimeMode(): Promise<"local" | "cloud_byok" | "static_web"> {
  if (IS_STATIC_MODE) {
    return Promise.resolve("static_web");
  }
  if (!cachedModePromise) {
    cachedModePromise = fetch("/api/health")
      .then(async (resp) => {
        if (!resp.ok) return "local" as const;
        const data = (await resp.json()) as { mode?: string };
        return data?.mode === "cloud_byok"
          ? ("cloud_byok" as const)
          : ("local" as const);
      })
      .catch(() => "local" as const);
  }
  return cachedModePromise;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init);
  if (!resp.ok) {
    let message = `请求失败（HTTP ${resp.status}）`;
    try {
      const err = await resp.json();
      if (err?.detail) message = String(err.detail);
    } catch {
      // keep default
    }
    throw new Error(message);
  }
  return resp.json() as Promise<T>;
}

export async function fetchConfig(): Promise<PublicConfig> {
  if (IS_STATIC_MODE) {
    return { ...getLocalPublicConfig(), deployment_mode: "static_web" };
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    return getLocalPublicConfig();
  }
  const cfg = await requestJson<PublicConfig>("/api/config");
  return { ...cfg, deployment_mode: "local" };
}

export async function saveConfig(
  payload: ConfigUpdatePayload
): Promise<PublicConfig> {
  if (IS_STATIC_MODE) {
    return { ...saveLocalConfig(payload), deployment_mode: "static_web" };
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    return saveLocalConfig(payload);
  }
  const cfg = await requestJson<PublicConfig>("/api/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { ...cfg, deployment_mode: "local" };
}

export async function testConnection(
  payload: Partial<ConfigUpdatePayload>
): Promise<TestConnectionResponse> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticTestConnection(payload);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    const resolved = resolveDraftForWorker(payload);
    const res = await requestJson<TestConnectionResponse>("/api/config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(resolved),
    });
    if (res.ok) {
      markLocalProviderVerified(resolved.provider, resolved.api_key);
    }
    return res;
  }
  return requestJson("/api/config/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function fetchProviderModels(
  payload: Partial<ConfigUpdatePayload>
): Promise<FetchModelsResponse> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticFetchProviderModels(payload);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    const resolved = resolveDraftForWorker(payload);
    const res = await requestJson<FetchModelsResponse>("/api/config/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(resolved),
    });
    if (res.ok) {
      cacheLocalProviderModels(
        resolved.provider,
        resolved.api_key,
        res.models,
        res.fetched_at
      );
    }
    return res;
  }
  return requestJson("/api/config/models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function revealProviderKey(
  providerId: string
): Promise<{ provider: string; api_key: string }> {
  if (IS_STATIC_MODE) {
    return revealLocalKey(providerId);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    return revealLocalKey(providerId);
  }
  return requestJson(`/api/config/key/${encodeURIComponent(providerId)}`);
}

export async function fetchPromptInfo(): Promise<PromptInfo> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticFetchPromptInfo();
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    const cfg = getLocalPublicConfig();
    const params = new URLSearchParams({
      provider: cfg.provider,
      model: cfg.model,
      top_k: String(cfg.top_k),
      min_score: String(cfg.min_score),
    });
    return requestJson(`/api/prompt?${params.toString()}`);
  }
  return requestJson("/api/prompt");
}

export async function fetchDocs(): Promise<DocumentSummary[]> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticFetchDocs();
  }
  const mode = await getRuntimeMode();
  const serverDocs = await requestJson<DocumentSummary[]>("/api/docs");
  if (mode !== "cloud_byok") {
    return serverDocs;
  }
  const customDocs = getCustomDocSummaries();
  return [...serverDocs, ...customDocs].sort((a, b) =>
    a.doc_id.localeCompare(b.doc_id)
  );
}

export async function fetchDocDetail(docId: string): Promise<DocumentDetail> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticFetchDocDetail(docId);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    const localDoc = getCustomDocDetail(docId);
    if (localDoc) return localDoc;
  }
  return requestJson(`/api/docs/${encodeURIComponent(docId)}`);
}

export async function uploadDoc(file: File): Promise<DocumentDetail> {
  if (IS_STATIC_MODE) {
    return uploadLocalDoc(file);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    return uploadLocalDoc(file);
  }
  const form = new FormData();
  form.append("file", file);
  return requestJson("/api/docs/upload", { method: "POST", body: form });
}

export async function deleteDoc(docId: string): Promise<{ deleted: string }> {
  if (IS_STATIC_MODE) {
    return deleteLocalDoc(docId);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    return deleteLocalDoc(docId);
  }
  return requestJson(`/api/docs/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
}

export async function fetchEvalQuestions(): Promise<EvalQuestion[]> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticFetchEvalQuestions();
  }
  return requestJson("/api/eval/questions");
}

async function consumeSseStream(
  response: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void
): Promise<void> {
  if (!response.ok || !response.body) {
    throw new Error(`流式请求失败（HTTP ${response.status}）`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const processBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    try {
      const parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
      onEvent(eventName, parsed);
    } catch {
      // ignore malformed chunk
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      processBlock(block);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    processBlock(buffer);
  }
}

export interface ChatStreamHandlers {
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

export interface HistoryTurnPayload {
  role: "user" | "assistant";
  content: string;
}

export async function askChat(
  question: string,
  history: HistoryTurnPayload[] = [],
  signal?: AbortSignal
): Promise<ChatResponse> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticAskChat(question, history);
  }
  const mode = await getRuntimeMode();
  const body =
    mode === "cloud_byok"
      ? {
          question,
          history,
          ...getActiveLlmRequestConfig(),
          custom_docs: getCustomDocInputs(),
        }
      : { question, history };

  return requestJson<ChatResponse>("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export async function streamChat(
  question: string,
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
  history: HistoryTurnPayload[] = []
): Promise<void> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticStreamChat(question, handlers, signal, history);
  }
  const mode = await getRuntimeMode();
  const body =
    mode === "cloud_byok"
      ? {
          question,
          history,
          ...getActiveLlmRequestConfig(),
          custom_docs: getCustomDocInputs(),
        }
      : { question, history };

  const resp = await fetch("/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  await consumeSseStream(resp, (event, data) => {
    if (event === "retrieval") {
      handlers.onRetrieval(
        data as unknown as Parameters<ChatStreamHandlers["onRetrieval"]>[0]
      );
    } else if (event === "delta") {
      handlers.onDelta(String(data.text ?? ""));
    } else if (event === "done") {
      handlers.onDone(data as unknown as ChatResponse);
    } else if (event === "error") {
      handlers.onError(String(data.message ?? "未知错误"));
    }
  });
}

export interface EvalStreamHandlers {
  onStart: (total: number) => void;
  onProgress: (index: number, total: number, id: string, question: string) => void;
  onItem: (
    index: number,
    total: number,
    result: EvalItemResult,
    passedSoFar: number
  ) => void;
  onSummary: (summary: EvalSummary) => void;
}

export async function streamEvaluation(
  handlers: EvalStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  if (IS_STATIC_MODE) {
    const rt = await loadStaticRuntime();
    return rt.staticStreamEvaluation(handlers, signal);
  }
  const mode = await getRuntimeMode();
  if (mode === "cloud_byok") {
    const questions = await fetchEvalQuestions();
    const total = questions.length;
    handlers.onStart(total);

    const reqCfg = getActiveLlmRequestConfig();
    const customDocs = getCustomDocInputs();
    const results: EvalItemResult[] = [];

    for (let i = 0; i < total; i++) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const q = questions[i];
      handlers.onProgress(i + 1, total, q.id, q.question);
      const itemResult = await requestJson<EvalItemResult>("/api/eval/item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_id: q.id,
          ...reqCfg,
          custom_docs: customDocs,
        }),
        signal,
      });
      results.push(itemResult);
      const passedSoFar = results.filter((r) => r.passed).length;
      handlers.onItem(i + 1, total, itemResult, passedSoFar);
    }

    handlers.onSummary(
      buildEvalSummary(results, reqCfg.llm_config.provider, reqCfg.llm_config.model)
    );
    return;
  }

  const resp = await fetch("/api/eval/run/stream", {
    method: "POST",
    signal,
  });

  await consumeSseStream(resp, (event, data) => {
    if (event === "start") {
      handlers.onStart(Number(data.total ?? 10));
    } else if (event === "progress") {
      handlers.onProgress(
        Number(data.index ?? 0),
        Number(data.total ?? 10),
        String(data.id ?? ""),
        String(data.question ?? "")
      );
    } else if (event === "item") {
      handlers.onItem(
        Number(data.index ?? 0),
        Number(data.total ?? 10),
        data.result as EvalItemResult,
        Number(data.passed_so_far ?? 0)
      );
    } else if (event === "summary") {
      handlers.onSummary(data as unknown as EvalSummary);
    }
  });
}
