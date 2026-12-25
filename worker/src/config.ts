import type { ProviderPreset } from "./types.ts";

export class LLMError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LLMError";
  }
}

export const DEFAULT_TOP_K = 4;
export const DEFAULT_MIN_SCORE = 0.18;
export const DEFAULT_TEMPERATURE = 0.1;
export const DEFAULT_MAX_TOKENS = 4096;

export const CLOUD_PROVIDER_PRESETS: Record<string, ProviderPreset> = {
  gemini_native: {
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
  deepseek: {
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
  qwen: {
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
  zhipu: {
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
  kimi: {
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
  minimax: {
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
  custom_openai: {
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
};

export function getPreset(providerId: string): ProviderPreset | undefined {
  return Object.hasOwn(CLOUD_PROVIDER_PRESETS, providerId)
    ? CLOUD_PROVIDER_PRESETS[providerId]
    : undefined;
}

function isBlockedIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const parts = match.slice(1).map((n) => Number(n));
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (!bare.includes(":")) return false;
  if (bare === "::1" || bare === "::" || bare === "0:0:0:0:0:0:0:1") return true;
  // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8), NAT64, 6to4
  if (
    bare.startsWith("fc") ||
    bare.startsWith("fd") ||
    /^fe[89ab][0-9a-f]?:/.test(bare) ||
    bare.startsWith("ff") ||
    bare.startsWith("64:ff9b:") ||
    bare.startsWith("2002:")
  ) {
    return true;
  }
  if (bare.startsWith("::ffff:")) {
    const mapped = bare.slice("::ffff:".length);
    if (isBlockedIpv4(mapped)) return true;
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      if (isBlockedIpv4(ipv4)) return true;
    }
  }
  // Reject deprecated IPv4-compatible IPv6 addresses (including WHATWG hex-normalized ::7f00:1)
  if (/^::[0-9a-f.:]+$/.test(bare)) return true;
  return false;
}

export function validateUpstreamUrl(rawUrl: string): URL {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    throw new LLMError("未配置 Base URL，请先在右上角「模型设置」中填写接口地址。");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new LLMError(`Base URL 格式无效：${trimmed}`);
  }

  if (parsed.protocol !== "https:") {
    throw new LLMError("出于公网安全考虑，云端代理仅允许 HTTPS 协议的外部接口地址。");
  }
  if (parsed.username || parsed.password) {
    throw new LLMError("接口地址不允许包含内嵌用户名或密码。");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new LLMError(`出于安全限制，云端代理仅允许标准 443 端口：${parsed.port}`);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new LLMError(`出于安全限制，不允许代理请求本地或内网地址：${host}`);
  }

  if (isBlockedIpv4(host) || isBlockedIpv6(host)) {
    throw new LLMError(`出于安全限制，不允许代理请求私有/回环 IP 地址：${host}`);
  }

  return parsed;
}
