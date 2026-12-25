# IC-RAG Workbench 云端部署指南（Cloudflare Workers）

本指南介绍如何将 **IC-RAG Workbench** 免费、24 小时在线地部署到 Cloudflare Workers，并可选绑定你自己的域名 **`your-domain.example.com`**。

> **架构说明**：
> - **纯访客自填 BYOK 模式**：网站与 Worker 不存储任何 API Key 或个人隐私文档。每位访客在设置里填入的 Key、缓存的模型列表、临时上传的 `.md/.txt` 资料，全部仅保存在各自的浏览器 `localStorage` 中。
> - **美西节点显式调度**：默认配置已开启 `"placement": { "region": "gcp:us-west1" }`，前端静态资源依然全球就近加载，而 `/api/*` 请求自动从美西机房出口调用 Google Gemini 等海外接口，免代理且避免香港出口地区限制。
> - **本机 Python 版完全保留**：`run_web.py` 与桌面启动脚本依然可用（支持 `.pdf` 解析和本地 `Ollama`）。

---

## 第一步：把你的域名接入 Cloudflare（可选，免费版）

如果只想先用 Cloudflare 分配的 `*.workers.dev` 免费地址，可直接跳到第二步。

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/) → 点击 **Add a site / 添加站点**。
2. 输入你的域名（例如 `your-domain.example.com`）→ 选择 **Free（免费计划）**。
3. 将域名注册商处的 **Nameservers（域名服务器）** 替换为 Cloudflare 分配的两条地址。
4. 等待 DNS 生效，直至 Cloudflare 控制台显示 **Active** 状态。

---

## 第二步：安装依赖并登录 Wrangler

```powershell
# 安装 Worker 依赖（国内网络可加 --registry=https://registry.npmmirror.com）
npm --prefix worker install
npm --prefix frontend install

# 首次登录 Cloudflare 授权
npx --prefix worker wrangler login
```

> 如本地终端访问 `dash.cloudflare.com` 超时，可在 PowerShell 中先设置代理环境变量：
> ```powershell
> $env:HTTP_PROXY='http://127.0.0.1:7897'
> $env:HTTPS_PROXY='http://127.0.0.1:7897'
> $env:NO_PROXY='127.0.0.1,localhost'
> $env:NODE_USE_ENV_PROXY='1'
> ```

---

## 第三步：部署上线

### 1. 部署到免费预览子域（`*.workers.dev`）

```powershell
npm --prefix worker run deploy
```

也可直接双击根目录的 **`部署到Cloudflare.bat`**（检测到 `worker/wrangler.domain.jsonc` 存在时会自动使用自定义域名配置）。

### 2. 绑定你自己的域名

1. 复制模板文件（该文件已加入 `.gitignore`，不会误提交你的个人域名）：
   ```powershell
   Copy-Item worker\wrangler.domain.example.jsonc worker\wrangler.domain.jsonc
   ```
2. 编辑 `worker/wrangler.domain.jsonc`，将 `your-domain.example.com` 替换为你已接入 Cloudflare 且处于 `Active` 状态的域名。
3. 执行自定义域名部署：
   ```powershell
   npm --prefix worker run deploy:domain
   ```

Cloudflare 会自动签发免费 HTTPS 证书并将域名路由至 Worker。

---

## 常用维护命令

| 命令 | 作用 |
| --- | --- |
| `npm --prefix worker run sync-data` | 将 `data/knowledge_base/` 和 `data/eval_questions.json` 同步进 Worker 包 |
| `npm --prefix worker run typecheck` | TypeScript 类型检查 |
| `npm --prefix worker test` | 运行 Worker 检索门控、SSRF 防护、思考档位与接口测试 |
| `npm --prefix worker run dev` | 构建前端并启动本地 `wrangler dev` 预览 |
| `npm --prefix worker run deploy` | 同步知识库 + 构建前端 + 部署到 `*.workers.dev` |
| `npm --prefix worker run deploy:domain` | 同步知识库 + 构建前端 + 使用 `wrangler.domain.jsonc` 部署并绑定域名 |

---

## 安全与限制说明

- **SSRF 防护**：云端代理仅允许标准 `https://` 外部地址，自动拦截 `http://`、`localhost`、`127.0.0.1`、私有网段与内网域名。
- **自定义文档**：云端版支持上传 `.md` / `.txt`（保存在浏览器本地，上限 1.5 MB）；`.pdf` 解析和本地 `Ollama` 请使用本机 Python 版。
- **免费额度**：Cloudflare Workers 免费计划提供每天 10 万次请求，足够个人作品展示和课程/招新评测使用。
