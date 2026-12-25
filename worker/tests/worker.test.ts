import assert from "node:assert/strict";
import test from "node:test";
import { getPreset, validateUpstreamUrl } from "../src/config.ts";
import { gradeAnswer, summarizeResults } from "../src/eval/grader.ts";
import { BUILTIN_DOCS, EVAL_QUESTIONS } from "../src/generated/builtinData.ts";
import worker from "../src/index.ts";
import {
  buildGeminiThinkingConfig,
  isNonChatGeminiModel,
  normalizeGeminiModelId,
  normalizeGeminiRoot,
} from "../src/llm/client.ts";
import {
  buildMessages,
  buildRetrievalQuery,
  extractCitations,
  isRefusalAnswer,
} from "../src/rag/prompts.ts";
import { HybridRetriever } from "../src/rag/retriever.ts";

const retriever = new HybridRetriever(BUILTIN_DOCS);

test("built-in docs chunk cleanly (10 docs, 62 chunks)", () => {
  const docs = retriever.listDocuments();
  assert.equal(docs.length, 10);
  assert.equal(retriever.chunks.length, 62);
  for (const d of docs) {
    assert.equal(d.is_builtin, true);
    assert.ok(d.chunk_count > 0);
  }
});

test("all 20 eval questions pass retrieval recall and pre-LLM refusal gate", () => {
  const threshold = 0.18;
  assert.equal(EVAL_QUESTIONS.length, 20);

  for (const q of EVAL_QUESTIONS) {
    const hits = retriever.retrieve(q.question, 4);
    assert.ok(hits.length > 0, `${q.id} returned no chunks`);
    const topScore = hits[0].score;

    if (q.expected_refusal) {
      assert.ok(
        topScore < threshold,
        `${q.id} expected refusal (< ${threshold}) but got top_score=${topScore} (${hits[0].doc_name})`
      );
    } else {
      assert.ok(
        topScore >= threshold,
        `${q.id} expected hit (>= ${threshold}) but got top_score=${topScore}`
      );
      const docHit = hits.some((h) => h.doc_name === q.expected_doc);
      assert.ok(
        docHit,
        `${q.id} expected doc ${q.expected_doc} in Top-4, got ${hits.map((h) => h.doc_name).join(", ")}`
      );
    }
  }
});

test("SSRF validator blocks private/loopback/non-HTTPS URLs and allows HTTPS APIs", () => {
  const allowed = [
    "https://generativelanguage.googleapis.com",
    "https://api.deepseek.com/v1",
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "https://open.bigmodel.cn/api/paas/v4",
    "https://api.moonshot.cn/v1",
  ];
  for (const url of allowed) {
    assert.doesNotThrow(() => validateUpstreamUrl(url), `Should allow ${url}`);
  }

  const blocked = [
    "",
    "not-a-url",
    "http://api.deepseek.com/v1",
    "http://127.0.0.1:8000",
    "https://127.0.0.1:8000",
    "https://localhost:11434/v1",
    "https://sub.localhost/v1",
    "https://10.0.0.1/v1",
    "https://192.168.1.1/v1",
    "https://172.16.0.5/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/v1",
    "https://[::1]/v1",
    "https://[fc00::1]/v1",
    "https://[fe80::1]/v1",
    "https://user:pass@api.openai.com/v1",
    "https://printer.local/v1",
    "https://service.internal/v1",
    "https://localhost./v1",
    "https://printer.local./v1",
    "https://service.internal./v1",
    "https://[fe81::1]/v1",
    "https://[64:ff9b::7f00:1]/v1",
    "https://[2002:7f00:0001::]/v1",
    "https://[::ffff:7f00:1]/v1",
    "https://[::127.0.0.1]/v1",
    "https://api.deepseek.com:8080/v1",
  ];
  for (const url of blocked) {
    assert.throws(() => validateUpstreamUrl(url), `Should block ${url}`);
  }

  // Prototype property lookup guard
  assert.equal(getPreset("constructor"), undefined);
  assert.equal(getPreset("__proto__"), undefined);
  assert.equal(getPreset("toString"), undefined);
  assert.equal(getPreset("gemini_native")?.id, "gemini_native");
});

test("citations, refusal detection, Gemini helpers, and grader behave correctly", () => {
  assert.deepEqual(
    extractCitations("结论 A [来源 1]，结论 B `[来源 2]` 和 [来源 9]。", 3),
    [1, 2]
  );
  assert.equal(isRefusalAnswer("【资料未涵盖，无法作答】缺少相关数据"), true);
  assert.equal(isRefusalAnswer("硅的禁带宽度约为 1.12 eV [来源 1]。"), false);

  assert.equal(normalizeGeminiModelId("models/gemini-4-helium"), "gemini-4-helium");
  assert.equal(
    normalizeGeminiRoot("https://generativelanguage.googleapis.com/v1beta/"),
    "https://generativelanguage.googleapis.com"
  );
  assert.equal(isNonChatGeminiModel("gemini-2.5-flash-tts"), true);
  assert.equal(isNonChatGeminiModel("imagen-3.0"), true);
  assert.equal(isNonChatGeminiModel("gemini-2.5-flash-image"), true);
  assert.equal(isNonChatGeminiModel("gemini-4-helium"), false);

  const q1 = EVAL_QUESTIONS[0];
  const r1 = gradeAnswer({
    item: q1,
    answer: "硅禁带宽度约为 1.12 eV，N型掺入五价元素多子为自由电子，P型掺入三价元素多子为空穴 [来源 1]。",
    refused: false,
    refusal_reason: null,
    sources: retriever.retrieve(q1.question, 4),
    cited_indices: [1],
    top_score: 0.72,
    latency_ms: 1200,
  });
  assert.equal(r1.passed, true);
  assert.equal(r1.doc_hit, true);

  const q9 = EVAL_QUESTIONS[8];
  const r9 = gradeAnswer({
    item: q9,
    answer: "【资料未涵盖，无法作答】",
    refused: true,
    refusal_reason: "retrieval_below_threshold",
    sources: [],
    cited_indices: [],
    top_score: 0.1,
    latency_ms: 2,
  });
  assert.equal(r9.passed, true);

  const sum = summarizeResults([r1, r9], "gemini_native", "gemini-4-helium");
  assert.equal(sum.passed, 2);
  assert.equal(sum.accuracy, 1);
  assert.equal(sum.passed_gate, true);
});

test("buildGeminiThinkingConfig maps Gemini 3/4 thinkingLevel and 2.5 thinkingBudget", () => {
  assert.equal(buildGeminiThinkingConfig("gemini-4-helium", ""), undefined);
  assert.equal(buildGeminiThinkingConfig("gemini-4-helium", "invalid"), undefined);
  assert.deepEqual(buildGeminiThinkingConfig("gemini-4-helium", "high"), {
    thinkingLevel: "high",
  });
  assert.deepEqual(buildGeminiThinkingConfig("models/gemini-4-helium", "xhigh"), {
    thinkingLevel: "xhigh",
  });
  assert.deepEqual(buildGeminiThinkingConfig("gemini-2.5-flash", "minimal"), {
    thinkingBudget: 0,
  });
  assert.deepEqual(buildGeminiThinkingConfig("gemini-2.5-pro", "minimal"), {
    thinkingBudget: 128,
  });
  assert.deepEqual(buildGeminiThinkingConfig("gemini-2.5-flash", "medium"), {
    thinkingBudget: 4096,
  });
});

function createMockEnv() {
  return {
    ASSETS: {
      async fetch(input: Request | string): Promise<Response> {
        const url = new URL(typeof input === "string" ? input : input.url);
        if (url.pathname === "/favicon.png") {
          return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), {
            status: 200,
            headers: { "Content-Type": "image/png" },
          });
        }
        return new Response("<!doctype html><title>IC-RAG Workbench</title>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      },
    } as unknown as Fetcher,
  };
}

test("Worker fetch handles health, docs, security, favicon, and unknown routes", async () => {
  const env = createMockEnv();

  const h = await worker.fetch(new Request("https://example.com/api/health"), env);
  assert.equal(h.status, 200);
  const hJson = (await h.json()) as Record<string, unknown>;
  assert.equal(hJson.mode, "cloud_byok");
  assert.equal(hJson.docs, 10);
  assert.equal(hJson.chunks, 62);

  const fav = await worker.fetch(new Request("https://example.com/favicon.ico"), env);
  assert.equal(fav.status, 200);
  assert.equal(fav.headers.get("Content-Type"), "image/png");

  const docsResp = await worker.fetch(new Request("https://example.com/api/docs"), env);
  assert.equal(docsResp.status, 200);
  const docs = (await docsResp.json()) as Array<Record<string, unknown>>;
  assert.equal(docs.length, 10);

  const doc1 = await worker.fetch(
    new Request(`https://example.com/api/docs/${encodeURIComponent(String(docs[0].doc_id))}`),
    env
  );
  assert.equal(doc1.status, 200);

  const traversal = await worker.fetch(
    new Request("https://example.com/api/docs/..%2Fsecret.txt"),
    env
  );
  assert.equal(traversal.status, 400);

  const badEncoding = await worker.fetch(
    new Request("https://example.com/api/docs/%E0%A4%A"),
    env
  );
  assert.equal(badEncoding.status, 400);

  const tooLong = await worker.fetch(
    new Request("https://example.com/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "a".repeat(2001) }),
    }),
    env
  );
  assert.equal(tooLong.status, 400);

  const missing = await worker.fetch(
    new Request("https://example.com/api/docs/not-found.md"),
    env
  );
  assert.equal(missing.status, 404);

  const promptResp = await worker.fetch(
    new Request("https://example.com/api/prompt?provider=gemini_native&model=gemini-4-helium"),
    env
  );
  assert.equal(promptResp.status, 200);
  const promptData = (await promptResp.json()) as {
    system_prompt: string;
    attribution: Array<{ name: string }>;
  };
  assert.ok(promptData.attribution[0].name.includes("gemini-4-helium"));
  assert.ok(!promptData.system_prompt.includes("`[来源 X]`"));

  const unknown = await worker.fetch(new Request("https://example.com/api/nope"), env);
  assert.equal(unknown.status, 404);
});

test("Worker fetch handles Q9/Q10 refusal, SSE stream, eval item, custom docs, and SSRF guard", async () => {
  const env = createMockEnv();
  const q9 = EVAL_QUESTIONS[8].question;
  const q10 = EVAL_QUESTIONS[9].question;

  // Q9 & Q10 pre-LLM refusal without API key
  for (const q of [q9, q10]) {
    const resp = await worker.fetch(
      new Request("https://example.com/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      }),
      env
    );
    assert.equal(resp.status, 200);
    const data = (await resp.json()) as Record<string, unknown>;
    assert.equal(data.refused, true);
    assert.equal(data.refusal_reason, "retrieval_below_threshold");
    assert.equal(data.llm_called, false);
  }

  // SSE stream for Q9
  const sseResp = await worker.fetch(
    new Request("https://example.com/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q9 }),
    }),
    env
  );
  assert.equal(sseResp.status, 200);
  assert.ok((sseResp.headers.get("Content-Type") || "").includes("text/event-stream"));
  const sseText = await sseResp.text();
  assert.ok(sseText.includes("event: retrieval"));
  assert.ok(sseText.includes("event: delta"));
  assert.ok(sseText.includes("event: done"));

  // Eval item Q9 & Q10
  for (const qid of ["Q9", "Q10"]) {
    const evalResp = await worker.fetch(
      new Request("https://example.com/api/eval/item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question_id: qid }),
      }),
      env
    );
    assert.equal(evalResp.status, 200);
    const item = (await evalResp.json()) as Record<string, unknown>;
    assert.equal(item.passed, true);
    assert.equal(item.refused, true);
  }

  // Custom doc injection makes a previously unknown query pass retrieval gate
  const customResp = await worker.fetch(
    new Request("https://example.com/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "量子点传感器的峰值波长是多少？",
        custom_docs: [
          {
            doc_id: "custom_qd.md",
            filename: "custom_qd.md",
            content: "# 量子点传感器\n\n本实验量子点传感器的峰值波长为 1450 nm，用于短波红外成像。",
          },
        ],
        llm_config: { provider: "gemini_native", api_key: "", base_url: "", model: "" },
      }),
    }),
    env
  );
  // Retrieval passes the threshold, then hits missing API key error (400) -> proves custom doc was indexed!
  assert.equal(customResp.status, 400);
  const customErr = (await customResp.json()) as { detail: string };
  assert.ok(customErr.detail.includes("API Key"));

  // SSRF rejection via /api/config/test
  for (const badUrl of [
    "http://127.0.0.1:8000",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/v1",
  ]) {
    const ssrfResp = await worker.fetch(
      new Request("https://example.com/api/config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "custom_openai",
          api_key: "fake",
          base_url: badUrl,
          model: "test",
        }),
      }),
      env
    );
    assert.equal(ssrfResp.status, 200);
    const data = (await ssrfResp.json()) as { ok: boolean; error: string };
    assert.equal(data.ok, false);
    assert.ok(data.error.includes("安全") || data.error.includes("HTTPS"));
  }
});

test("streamChatCompletion uses redirect:manual, blocks 3xx SSRF redirects, and flushes trailing CRLF SSE chunk", async () => {
  const { streamChatCompletion, LLMError } = await import("../src/llm/client.ts");
  const origFetch = globalThis.fetch;
  let capturedRedirect: RequestRedirect | undefined;
  try {
    globalThis.fetch = (async (_url: URL | RequestInfo, init?: RequestInit) => {
      capturedRedirect = init?.redirect;
      const body =
        'data: {"choices":[{"delta":{"content":"你好"}}]}\r\n' +
        'data: {"choices":[{"delta":{"content":"，集成电路！"}}]}';
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }) as typeof fetch;

    const parts: string[] = [];
    const res = await streamChatCompletion(
      {
        provider: "deepseek",
        api_key: "TEST_KEY",
        base_url: "https://api.deepseek.com/v1",
        model: "deepseek-chat",
        thinking_level: "low",
      },
      [{ role: "user", content: "hi" }],
      (d) => {
        parts.push(d);
      }
    );
    assert.equal(capturedRedirect, "manual");
    assert.equal(res.content, "你好，集成电路！");
    assert.equal(res.provider, "deepseek");
    assert.equal(res.model, "deepseek-chat");
    assert.deepEqual(parts, ["你好", "，集成电路！"]);

    // Verify 302 redirect is explicitly blocked for SSRF protection
    globalThis.fetch = (async (_url: URL | RequestInfo, init?: RequestInit) => {
      capturedRedirect = init?.redirect;
      return new Response("", {
        status: 302,
        headers: { Location: "http://127.0.0.1:8000/secret" },
      });
    }) as typeof fetch;
    await assert.rejects(
      () =>
        streamChatCompletion(
          {
            provider: "deepseek",
            api_key: "TEST_KEY",
            base_url: "https://api.deepseek.com/v1",
            model: "deepseek-chat",
          },
          [{ role: "user", content: "hi" }],
          () => {}
        ),
      (err: unknown) => err instanceof LLMError && err.message.includes("重定向")
    );
    assert.equal(capturedRedirect, "manual");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("multi-turn buildRetrievalQuery and buildMessages keep context cleanly", () => {
  const hist = [
    { role: "user" as const, content: "CMOS 反相器静态功耗为什么低？" },
    { role: "assistant" as const, content: "任意稳态总有一管截止。" },
  ];
  assert.ok(buildRetrievalQuery("它有什么优点？", hist).includes("CMOS"));
  const longQ = "请说明标准光刻工艺的五个主要步骤顺序，并指出DUV和EUV波长分别是多少？";
  assert.equal(buildRetrievalQuery(longQ, hist), longQ);

  const msgs = buildMessages("它有什么优点？", [], hist);
  assert.equal(msgs.length, 4);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[1].role, "user");
  assert.equal(msgs[2].role, "assistant");
  assert.equal(msgs[3].role, "user");
});
