import { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  PlugZap,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import {
  fetchProviderModels,
  revealProviderKey,
  saveConfig,
  testConnection,
} from "../api";
import {
  THINKING_TIER_OPTIONS,
  type ModelInfo,
  type ProviderCategory,
  type PublicConfig,
  type TestConnectionResponse,
  type ThinkingLevel,
} from "../types";

interface SettingsModalProps {
  config: PublicConfig;
  onClose: () => void;
  onSaved: (next: PublicConfig) => void;
}

interface ProviderDraft {
  apiKey: string;
  baseUrl: string;
  model: string;
  proxyUrl: string;
  thinkingLevel: ThinkingLevel;
}

interface CachedModelBucket {
  models: ModelInfo[];
  fetchedAt: string;
}

function buildInitialDrafts(config: PublicConfig): Record<string, ProviderDraft> {
  const drafts: Record<string, ProviderDraft> = {};
  for (const p of config.presets) {
    const saved = config.provider_configs?.[p.id];
    drafts[p.id] = {
      apiKey: saved?.api_key_masked ?? "",
      baseUrl: saved?.base_url || p.default_base_url,
      model: saved?.model || p.default_model,
      proxyUrl: saved?.proxy_url ?? "",
      thinkingLevel: (saved?.thinking_level ?? "") as ThinkingLevel,
    };
  }
  return drafts;
}

function buildInitialModels(
  config: PublicConfig
): Record<string, CachedModelBucket> {
  const map: Record<string, CachedModelBucket> = {};
  for (const p of config.presets) {
    const saved = config.provider_configs?.[p.id];
    map[p.id] = {
      models: saved?.fetched_models ?? [],
      fetchedAt: saved?.models_fetched_at ?? "",
    };
  }
  return map;
}

function formatContextLimit(tokens: number | null): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`;
  }
  if (tokens >= 1_024) {
    return `${Math.round(tokens / 1_024)}K`;
  }
  return `${tokens}`;
}

export default function SettingsModal({
  config,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const vendorPresets = useMemo(
    () => config.presets.filter((p) => p.category === "vendor"),
    [config.presets]
  );
  const openaiPreset = useMemo(
    () => config.presets.find((p) => p.category === "openai"),
    [config.presets]
  );
  const localPreset = useMemo(
    () => config.presets.find((p) => p.category === "local"),
    [config.presets]
  );

  const initialPreset = config.presets.find((p) => p.id === config.provider);
  const initialCategory: ProviderCategory = initialPreset?.category ?? "vendor";

  const [category, setCategory] = useState<ProviderCategory>(initialCategory);
  const [provider, setProvider] = useState(config.provider);
  const [lastVendorId, setLastVendorId] = useState(
    initialCategory === "vendor"
      ? config.provider
      : vendorPresets[0]?.id ?? "gemini_native"
  );

  const [drafts, setDrafts] = useState<Record<string, ProviderDraft>>(() =>
    buildInitialDrafts(config)
  );
  const [modelsByProvider, setModelsByProvider] = useState<
    Record<string, CachedModelBucket>
  >(() => buildInitialModels(config));
  const [verifiedMap, setVerifiedMap] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const p of config.presets) {
      map[p.id] = Boolean(config.provider_configs?.[p.id]?.verified);
    }
    return map;
  });

  const [showKey, setShowKey] = useState(false);
  const [revealingKey, setRevealingKey] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, string>>({});
  const [topK, setTopK] = useState(config.top_k);
  const [minScore, setMinScore] = useState(config.min_score);

  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelFilter, setModelFilter] = useState("");
  const [showAllModels, setShowAllModels] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeProviderRef = useRef(provider);

  useEffect(() => {
    activeProviderRef.current = provider;
  }, [provider]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const preset = config.presets.find((p) => p.id === provider);
  const savedEntry = config.provider_configs?.[provider];
  const currentDraft: ProviderDraft = drafts[provider] ?? {
    apiKey: "",
    baseUrl: preset?.default_base_url ?? "",
    model: preset?.default_model ?? "",
    proxyUrl: "",
    thinkingLevel: "",
  };
  const { apiKey, baseUrl, model, proxyUrl, thinkingLevel } = currentDraft;

  const modelBucket = modelsByProvider[provider] ?? {
    models: [],
    fetchedAt: "",
  };
  const currentModels = modelBucket.models;

  const isKeyModified =
    apiKey.trim() !== (savedEntry?.api_key_masked ?? "").trim() &&
    apiKey.trim() !== (revealedKeys[provider] ?? "").trim();

  function patchCurrentDraft(patch: Partial<ProviderDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [provider]: {
        ...(prev[provider] ?? {
          apiKey: "",
          baseUrl: preset?.default_base_url ?? "",
          model: preset?.default_model ?? "",
          proxyUrl: "",
          thinkingLevel: "" as ThinkingLevel,
        }),
        ...patch,
      },
    }));
  }

  useEffect(() => {
    setTestResult(null);
    setError(null);
    setShowKey(false);
    setModelFilter("");
    setShowAllModels(false);
  }, [provider]);

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return currentModels;
    return currentModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.raw_id.toLowerCase().includes(q) ||
        m.display_name.toLowerCase().includes(q)
    );
  }, [currentModels, modelFilter]);

  const visibleModels = showAllModels
    ? filteredModels
    : filteredModels.slice(0, 8);
  const hiddenCount = Math.max(0, filteredModels.length - visibleModels.length);

  const anyVendorConfigured = vendorPresets.some((p) =>
    Boolean(drafts[p.id]?.apiKey?.trim())
  );

  function handleSelectCategory(nextCat: ProviderCategory) {
    setCategory(nextCat);
    if (nextCat === "vendor") {
      setProvider(lastVendorId);
    } else if (nextCat === "openai" && openaiPreset) {
      setProvider(openaiPreset.id);
    } else if (nextCat === "local" && localPreset) {
      setProvider(localPreset.id);
    }
  }

  function handleSelectVendor(vendorId: string) {
    setCategory("vendor");
    setLastVendorId(vendorId);
    setProvider(vendorId);
  }

  async function handleToggleRevealKey() {
    if (showKey) {
      setShowKey(false);
      return;
    }
    if (apiKey.includes("••••") && savedEntry?.has_api_key) {
      setRevealingKey(true);
      try {
        const res = await revealProviderKey(provider);
        if (res.api_key) {
          setRevealedKeys((prev) => ({ ...prev, [provider]: res.api_key }));
          patchCurrentDraft({ apiKey: res.api_key });
        }
        setShowKey(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "读取已保存密钥失败");
      } finally {
        setRevealingKey(false);
      }
      return;
    }
    setShowKey(true);
  }

  async function handleFetchModels() {
    const reqProvider = provider;
    const reqModel = model;
    setFetchingModels(true);
    setError(null);
    try {
      const res = await fetchProviderModels({
        provider: reqProvider,
        api_key: apiKey,
        base_url: baseUrl,
        proxy_url: proxyUrl,
      });
      if (!res.ok) {
        if (activeProviderRef.current === reqProvider) {
          setError(res.error || "获取模型列表失败");
        }
        return;
      }
      setModelsByProvider((prev) => ({
        ...prev,
        [reqProvider]: {
          models: res.models,
          fetchedAt: res.fetched_at || "刚刚",
        },
      }));
      setVerifiedMap((prev) => ({
        ...prev,
        [reqProvider]: true,
      }));
      if (activeProviderRef.current === reqProvider) {
        setShowAllModels(false);
      }
      if (
        res.models.length > 0 &&
        !res.models.some((m) => m.id === reqModel || m.raw_id === reqModel)
      ) {
        setDrafts((prev) => ({
          ...prev,
          [reqProvider]: {
            ...(prev[reqProvider] ?? {
              apiKey: "",
              baseUrl: preset?.default_base_url ?? "",
              model: "",
              proxyUrl: "",
              thinkingLevel: "" as ThinkingLevel,
            }),
            model: res.models[0].id,
          },
        }));
      }
    } catch (err) {
      if (activeProviderRef.current === reqProvider) {
        setError(err instanceof Error ? err.message : "获取模型列表失败");
      }
    } finally {
      if (activeProviderRef.current === reqProvider) {
        setFetchingModels(false);
      }
    }
  }

  async function handleTest() {
    const reqProvider = provider;
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const res = await testConnection({
        provider: reqProvider,
        api_key: apiKey,
        base_url: baseUrl,
        model,
        proxy_url: proxyUrl,
        thinking_level: thinkingLevel,
      });
      if (res.ok) {
        setVerifiedMap((prev) => ({ ...prev, [reqProvider]: true }));
      }
      if (activeProviderRef.current === reqProvider) {
        setTestResult(res);
      }
    } catch (err) {
      if (activeProviderRef.current === reqProvider) {
        setError(err instanceof Error ? err.message : "测试连接失败");
      }
    } finally {
      if (activeProviderRef.current === reqProvider) {
        setTesting(false);
      }
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const updated = await saveConfig({
        provider,
        api_key: apiKey,
        clear_api_key: apiKey.trim() === "" && Boolean(savedEntry?.has_api_key),
        base_url: baseUrl,
        model,
        proxy_url: proxyUrl,
        thinking_level: thinkingLevel,
        top_k: topK,
        min_score: minScore,
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  const keyIsSaved = Boolean(savedEntry?.has_api_key) && !isKeyModified;
  const keyIsVerified = keyIsSaved && Boolean(verifiedMap[provider]);

  const isStaticWeb = config.deployment_mode === "static_web";
  const isCloudByok =
    config.deployment_mode === "cloud_byok" || isStaticWeb;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-settings"
        role="dialog"
        aria-modal="true"
        aria-label="模型接口与检索参数设置"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3>模型接口与检索参数设置</h3>
            <p className="modal-subtitle">
              {isStaticWeb
                ? "纯浏览器静态版（GitHub Pages）：知识库检索、图谱、刷题与拒答门控免 Key 即用；填入自有 API Key 后仅存浏览器本地，直连支持 CORS 的接口。"
                : isCloudByok
                  ? "纯访客自填模式（BYOK）：API Key 与模型缓存仅保存在你的浏览器本地，服务器不留存任何密钥。"
                  : "官方厂商聚合分类、OpenAI 兼容接口独立管理；各家密钥独立保存，模型列表拉取后永久缓存。"}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body settings-body">
          <div className="form-group">
            <label>接入方式</label>
            <div className="provider-group-tabs">
              <button
                type="button"
                className={`provider-group-tab ${category === "vendor" ? "active" : ""}`}
                onClick={() => handleSelectCategory("vendor")}
              >
                <Building2 size={14} />
                <span>官方厂商</span>
                {anyVendorConfigured && <span className="preset-configured-dot" />}
              </button>

              {openaiPreset && (
                <button
                  type="button"
                  className={`provider-group-tab ${category === "openai" ? "active" : ""}`}
                  onClick={() => handleSelectCategory("openai")}
                >
                  <Sparkles size={14} />
                  <span>OpenAI 兼容接口</span>
                  {Boolean(drafts[openaiPreset.id]?.apiKey?.trim()) && (
                    <span className="preset-configured-dot" />
                  )}
                </button>
              )}

              {localPreset && (
                <button
                  type="button"
                  className={`provider-group-tab ${category === "local" ? "active" : ""}`}
                  onClick={() => handleSelectCategory("local")}
                >
                  <HardDrive size={14} />
                  <span>本地 Ollama</span>
                  <span className="preset-configured-dot" title="本地免 Key" />
                </button>
              )}
            </div>

            {category === "vendor" && (
              <div className="vendor-pill-grid">
                {vendorPresets.map((p) => {
                  const configured = Boolean(drafts[p.id]?.apiKey?.trim());
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectVendor(p.id)}
                      className={`vendor-pill ${provider === p.id ? "active" : ""}`}
                    >
                      <span className="vendor-pill-name">{p.label}</span>
                      {configured && (
                        <span
                          className="preset-configured-dot"
                          title="已配置 API Key"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {preset?.description && (
              <p className="field-hint">{preset.description}</p>
            )}
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <div className="key-label-row">
                <label>
                  API Key{" "}
                  {!preset?.requires_key && (
                    <span className="field-optional">（免填写）</span>
                  )}
                </label>
                {preset?.requires_key &&
                  (keyIsVerified ? (
                    <span className="key-status-badge verified">
                      <CheckCircle2 size={11} /> 已保存 · 已验证生效
                    </span>
                  ) : keyIsSaved ? (
                    <span className="key-status-badge saved">
                      <Check size={11} /> 已保存
                    </span>
                  ) : apiKey.trim() ? (
                    <span className="key-status-badge unsaved">未保存</span>
                  ) : null)}
              </div>
              <div className="input-with-btn">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => patchCurrentDraft({ apiKey: e.target.value })}
                  placeholder={
                    preset?.requires_key
                      ? "仅用于当前接口，与其他服务商隔离"
                      : "本地 Ollama 无需填写"
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleToggleRevealKey}
                  disabled={revealingKey}
                  title={showKey ? "隐藏 API Key" : "显示真实已保存的 API Key"}
                  aria-label="切换显示"
                >
                  {revealingKey ? (
                    <Loader2 size={14} className="spin" />
                  ) : showKey ? (
                    <EyeOff size={15} />
                  ) : (
                    <Eye size={15} />
                  )}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label>
                {isCloudByok ? "网络通道" : "HTTP 代理"}{" "}
                {!isCloudByok && <span className="field-optional">（可选）</span>}
              </label>
              {isCloudByok ? (
                <input
                  type="text"
                  value="云端边缘节点直连（海外直连 Gemini，免配置代理）"
                  readOnly
                  disabled
                  title="Cloudflare 边缘节点可直接访问 Google Gemini 与各大厂商 HTTPS 接口"
                />
              ) : (
                <input
                  type="text"
                  value={proxyUrl}
                  onChange={(e) => patchCurrentDraft({ proxyUrl: e.target.value })}
                  placeholder="例如 http://127.0.0.1:7897（直连国内接口留空）"
                />
              )}
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label>Base URL 接口地址</label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => patchCurrentDraft({ baseUrl: e.target.value })}
                placeholder="输入接口地址（留空则使用当前预设默认地址）"
              />
            </div>

            <div className="form-group">
              <label>当前选中模型（Model ID）</label>
              <div className="input-with-btn">
                <input
                  type="text"
                  value={model}
                  onChange={(e) => patchCurrentDraft({ model: e.target.value })}
                  placeholder="输入模型 ID，或点击右侧「获取模型列表」"
                />
                <button
                  type="button"
                  className="fetch-models-btn"
                  onClick={handleFetchModels}
                  disabled={fetchingModels}
                  title="拉取后自动缓存到本地，保存/关闭不会丢失"
                >
                  {fetchingModels ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <RefreshCw size={14} />
                  )}
                  <span>{currentModels.length > 0 ? "刷新模型" : "获取模型列表"}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="model-picker">
            <div className="model-picker-head">
              <span className="model-picker-title">
                {currentModels.length > 0 ? "已缓存的模型列表" : "可用模型列表"}
              </span>
              {currentModels.length > 0 && (
                <span className="meta-badge tabular">
                  共 {currentModels.length} 个
                  {modelBucket.fetchedAt ? ` · 缓存于 ${modelBucket.fetchedAt}` : ""}
                </span>
              )}
            </div>

            {currentModels.length > 0 ? (
              <>
                <div className="model-picker-toolbar">
                  <div className="model-filter-wrap">
                    <Search size={13} className="text-muted" />
                    <input
                      type="text"
                      className="model-filter-input"
                      value={modelFilter}
                      onChange={(e) => {
                        setModelFilter(e.target.value);
                        setShowAllModels(false);
                      }}
                      placeholder={`筛选 ${currentModels.length} 个模型...`}
                    />
                    {modelFilter && (
                      <button
                        type="button"
                        className="icon-btn-sm"
                        onClick={() => setModelFilter("")}
                        aria-label="清空筛选"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="model-pill-list">
                  {visibleModels.map((m) => {
                    const active = model === m.id || model === m.raw_id;
                    const ctx = formatContextLimit(m.input_token_limit);
                    return (
                      <button
                        key={m.raw_id}
                        type="button"
                        className={`remote-model-btn ${active ? "active" : ""}`}
                        onClick={() => patchCurrentDraft({ model: m.id })}
                        title={m.description || m.raw_id}
                      >
                        {active && <Check size={12} />}
                        <span className="remote-model-name">{m.display_name}</span>
                        {m.raw_id !== m.display_name && (
                          <span className="remote-model-id">{m.raw_id}</span>
                        )}
                        {ctx && <span className="ctx-badge tabular">{ctx}</span>}
                      </button>
                    );
                  })}

                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      className="expand-models-btn"
                      onClick={() => setShowAllModels(true)}
                    >
                      显示其余 {hiddenCount} 个
                    </button>
                  )}

                  {showAllModels && filteredModels.length > 8 && (
                    <button
                      type="button"
                      className="expand-models-btn"
                      onClick={() => setShowAllModels(false)}
                    >
                      收起
                    </button>
                  )}

                  {filteredModels.length === 0 && (
                    <span className="field-hint">没有匹配「{modelFilter}」的模型</span>
                  )}
                </div>
              </>
            ) : (
              <div className="model-empty-hint">
                尚未拉取模型，点击右侧「获取模型列表」后会自动本地缓存，无需重复获取。
              </div>
            )}
          </div>

          <div className="form-group">
            <label>Thinking Level</label>
            <div className="thinking-tier-grid" role="radiogroup" aria-label="Thinking Level">
              {THINKING_TIER_OPTIONS.map((opt) => {
                const active = thinkingLevel === opt.value;
                return (
                  <button
                    key={opt.value || "default"}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`tier-option-btn ${active ? "active" : ""}`}
                    onClick={() => patchCurrentDraft({ thinkingLevel: opt.value })}
                  >
                    <span className="tier-option-label">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label className="tabular">
                召回片段数 Top-K：<strong>{topK}</strong>
              </label>
              <input
                type="range"
                min={1}
                max={8}
                step={1}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
              />
            </div>
            <div className="form-group">
              <label className="tabular">
                拒答门控阈值：<strong>{minScore.toFixed(2)}</strong>
              </label>
              <input
                type="range"
                min={0.05}
                max={0.6}
                step={0.01}
                value={minScore}
                onChange={(e) => setMinScore(Number(e.target.value))}
              />
            </div>
          </div>

          {error && <div className="inline-error">{error}</div>}

          {testResult && (
            <div className={`test-result ${testResult.ok ? "ok" : "fail"}`}>
              {testResult.ok ? (
                <>
                  <CheckCircle2 size={16} />
                  <span>
                    连接成功！（{testResult.latency_ms} ms）模型回复：
                    <strong>{testResult.reply}</strong>
                  </span>
                </>
              ) : (
                <>
                  <XCircle size={16} />
                  <span>{testResult.error}</span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="ghost-btn-bordered"
            onClick={handleTest}
            disabled={testing}
          >
            {testing ? <Loader2 size={15} className="spin" /> : <PlugZap size={15} />}
            <span>{testing ? "测试中..." : "测试连接"}</span>
          </button>
          <div className="footer-right">
            <button type="button" className="ghost-btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="primary-btn"
              onClick={handleSave}
              disabled={saving}
            >
              <Save size={15} />
              <span>{saving ? "保存中..." : "保存配置"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
