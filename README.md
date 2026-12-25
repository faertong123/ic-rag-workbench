<div align="center">

![IC-RAG Workbench Banner](docs/assets/banner.jpg)

# IC-RAG Workbench

**集成电路工程技术三模知识库问答工作台（GitHub Pages 静态版 + Cloudflare Workers BYOK + Local Python）**

[![在线运行](https://img.shields.io/badge/在线运行-GitHub_Pages-f97316?style=flat-square&logo=githubpages&logoColor=white)](https://faertong123.github.io/ic-rag-workbench/)
[![CI](https://github.com/faertong123/ic-rag-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/faertong123/ic-rag-workbench/actions/workflows/ci.yml)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-f97316.svg)](LICENSE)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)

**[→ 在线运行（GitHub Pages）](https://faertong123.github.io/ic-rag-workbench/)** · **[English](README_EN.md)** · **[架构说明](docs/ARCHITECTURE.md)** · **[云端部署](docs/CLOUDFLARE_DEPLOY.md)** · **[安全策略](SECURITY.md)**

</div>

---

IC-RAG Workbench 是面向**集成电路工程技术**与**半导体光电器件**领域的轻量级混合检索增强（RAG）问答工作台。采用 **「单前端 + 双后端」** 架构，同一套 React 工作台既可在本地搭配 Python FastAPI（支持 `.pdf` 与离线 `Ollama`）运行，也可零数据库免费部署到 Cloudflare Workers（纯访客自填 BYOK，浏览器本地存 Key）。

```mermaid
flowchart LR
  UI["React 18 + Vite 工作台<br/>（桌面三栏 / 手机滑出抽屉）"] -->|GET /api/health| Mode{运行模式}
  Mode -->|local| Py["FastAPI 后端<br/>（jieba + pypdf + httpx）"]
  Mode -->|cloud_byok| CF["Cloudflare Workers (TS)<br/>（Intl.Segmenter + gcp:us-west1）"]
  Py --> KB["本地知识库<br/>(.md / .txt / .pdf)"]
  CF --> BYOK["内置知识库 + 浏览器 localStorage<br/>(.md / .txt BYOK)"]
  Py --> LLM["Gemini / 国产厂商 /<br/>OpenAI 兼容 / 本地 Ollama"]
  CF -->|"HTTPS + SSRF 防护"| CloudLLM["Gemini / 国产厂商 /<br/>OpenAI 兼容"]
```

---

## 核心亮点

- **轻量级混合检索（无需向量库）**：`0.45 × BM25(归一化) + 0.35 × 字符 2/3-gram 余弦 + 0.20 × 术语覆盖率` + 单通用词低覆盖度抑制，毫秒级建库与检索。
- **双重防幻觉拒答保护**：
  1. **检索门控（Pre-LLM）**：Top-1 低于阈值（默认 `0.18`）直接拦截拒答，零 Token 浪费（无 API Key 也能演示拒答）；
  2. **提示词约束（Post-LLM）**：强制 `[来源 X]` 内联引用，证据不足必须以 `【资料未涵盖，无法作答】` 开头明确拒答。
- **可点击溯源与富文本公式渲染**：回答中的 `[来源 X]` 角标可一键定位高亮右侧原文片段；内置轻量 Markdown 与 `$...$` 行内公式渲染（Warm Obsidian Dark + Copper-Orange 主题，Telegram 式纯 CSS 圆形昼夜切换）。
- **完整手机端适配与流畅动效**：小屏自动切换滑出式「知识库」「溯源」抽屉，点击引用自动弹开溯源卡片；滑动式模式切换 Pill、波浪流式等待指示器、级联入场动画并支持 `prefers-reduced-motion`。
- **多接口隔离 + 思考档位切换**：支持 **Google Gemini 原生**、**DeepSeek**、**通义千问**、**智谱 GLM**、**Kimi**、**MiniMax**、**独立 OpenAI 兼容接口** 与 **本地 Ollama**；各家密钥独立保存，模型列表拉取后永久缓存，并支持 **`Auto / Minimal / Low / Medium / High / XHigh`** 一键切换思考档位。
- **20 题自动化评测面板**：18 道专业问答 + 2 道超纲拒答测试，流式实时展示通过率、要点命中率、文档召回率，支持一键导出 Markdown 评测报告与随时停止评测；纯静态网页版免 Key 亦可离线运行检索与拒答门控评测。
- **v3.0 学习工作流拓展**：
  - **多轮上下文追问**：短追问（如「它有什么缺点？」）自动结合上一轮主题检索，并带上最近 6 轮历史对话；
  - **交互式知识图谱**：**45 个核心术语 × 53 条原理/工艺关联**，按 10 大领域过滤、悬停联动高亮、一键去问答区追问；
  - **集电刷题 + 错题本**：内置 **30 道离线单选题**（免 Key 可刷）、本地持久化错题本、Markdown 导出及 AI 现场出题；
  - **RichText v3.0**：真 **KaTeX** 论文级数学公式渲染、带复制按钮的代码块与 Markdown 表格渲染；
  - **5 分钟招新互动演示稿**：[`docs/presentation/index.html`](docs/presentation/index.html)（含键盘翻页、倒计时、演讲备注与实时门控滑块实验）。

---

## 本地模式 vs 云端 BYOK 模式

| 能力 | 本地 Python 版 (`backend/`) | 云端 Workers 版 (`worker/`) |
| --- | :---: | :---: |
| 知识库上传格式 | `.md` / `.txt` / `.pdf` | `.md` / `.txt`（存浏览器本地，上限 1.5 MB） |
| 中文分词 | `jieba` + IC 领域词典 | `Intl.Segmenter` + IC 领域词表 |
| API Key 存储 | 本地 `data/runtime_config.json`（已 gitignore） | 访客浏览器 `localStorage`（服务器零留存） |
| 本地离线 `Ollama` | 支持 | 不支持（公网无法直连本机） |
| 海外直连 Gemini | 可配 HTTP 代理 | 默认 `gcp:us-west1` 显式调度，免代理 |
| SSRF 安全防护 | 本地单机使用 | 强制 `https:`，拦截回环/私有/内网地址 |

---

## 思考档位（Thinking Level）协议映射

| 档位 | Gemini 3 / 4 / Helium / Neon | Gemini 2.5 Flash / Pro | OpenAI 兼容接口 |
| --- | --- | --- | --- |
| `Auto` | 省略 `thinkingConfig` | 省略 `thinkingConfig` | 省略 `reasoning_effort` |
| `Minimal` | `thinkingLevel: "minimal"` | `thinkingBudget: 0`（Pro: `128`） | `reasoning_effort: "minimal"` |
| `Low` | `thinkingLevel: "low"` | `thinkingBudget: 1024` | `reasoning_effort: "low"` |
| `Medium` | `thinkingLevel: "medium"` | `thinkingBudget: 4096` | `reasoning_effort: "medium"` |
| `High` | `thinkingLevel: "high"` | `thinkingBudget: 8192` | `reasoning_effort: "high"` |
| `XHigh` | `thinkingLevel: "xhigh"` | `thinkingBudget: 16384` | `reasoning_effort: "xhigh"` |

> 系统会自动按档位提升 Gemini `maxOutputTokens` 保底值（默认～`Medium`: `4096`，`High`: `8192`，`XHigh`: `16384`），避免思考过程耗尽输出额度。

---

## 内置专业知识库（10 份 · 62 切片）

- `01_半导体物理与PN结基础.md`
- `02_CMOS集成电路制造工艺流程.md`
- `03_集成电路封装与测试技术.md`
- `04_半导体光电器件与CMOS图像传感器.md`
- `05_集成电路导论与数字模拟电路基础.md`
- `06_MOSFET进阶与先进FinFET_GAA器件.md`
- `07_Verilog_HDL数字设计与时序基础.md`
- `08_模拟集成电路与运放电流镜基础.md`
- `09_数字IC后端EDA与RTL到GDSII流程.md`
- `10_半导体存储器原理与SRAM_DRAM_Flash.md`

---

## 快速开始

### 1. 本机运行（Windows / Python）

```powershell
# 推荐：一键脚本（自动启动/重启并打开浏览器）
.\start.ps1

# 或手动安装并启动
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
npm --prefix frontend install
npm --prefix frontend run build
.\.venv\Scripts\python.exe run_web.py --open
```

访问 `http://127.0.0.1:8000`；也可直接使用命令行版：

```powershell
.\.venv\Scripts\python.exe cli_qa.py
.\.venv\Scripts\python.exe eval_10q.py
```

### 2. 部署到 Cloudflare Workers（免费 24h 在线）

详见 [docs/CLOUDFLARE_DEPLOY.md](docs/CLOUDFLARE_DEPLOY.md)：

```powershell
npm --prefix worker install
npx --prefix worker wrangler login
npm --prefix worker run deploy
```

如需绑定自定义域名，复制 `worker/wrangler.domain.example.jsonc` 为 `worker/wrangler.domain.jsonc`（已加入 `.gitignore`），修改域名后执行 `npm --prefix worker run deploy:domain`。

---

## 运行测试

```powershell
# Python 后端测试
.\.venv\Scripts\python.exe -m pytest -v

# 前端类型检查与生产构建
npm --prefix frontend run build

# Cloudflare Worker 同步、类型检查与单元测试
npm --prefix worker run sync-data
npm --prefix worker run typecheck
npm --prefix worker test
```

---

## 许可证（License）

本项目采用 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`）发布。

除 `LICENSE` 中定义的 Excluded Party（Anthropic, PBC 及其关联方、爬虫与训练/评估管线等）外，任何个人、研究者、高校、初创公司及商业实体均可自由使用、修改、分发和商用本项目。
