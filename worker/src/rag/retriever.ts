import type {
  BuiltinDocSeed,
  ChunkItem,
  CustomDocInput,
  DocumentDetail,
  DocumentSummary,
  RetrievedChunk,
} from "../types.ts";
import { chunkDocument, extractDocTitle, getExtension } from "./chunker.ts";

const IC_DOMAIN_WORDS = [
  "集成电路",
  "光刻胶",
  "等离子体",
  "湿法刻蚀",
  "干法刻蚀",
  "反应离子刻蚀",
  "离子注入",
  "快速热退火",
  "薄膜沉积",
  "化学气相沉积",
  "物理气相沉积",
  "化学机械抛光",
  "全局平坦化",
  "晶圆测试",
  "成品测试",
  "引线键合",
  "倒装焊",
  "微凸点",
  "光电二极管",
  "图像传感器",
  "相关双采样",
  "背照式",
  "前照式",
  "量子效率",
  "固定模式噪声",
  "复位噪声",
  "静态功耗",
  "动态功耗",
  "阈值电压",
  "反型层",
  "耗尽层",
  "空间电荷区",
  "内建电场",
  "禁带宽度",
  "单向导电性",
  "多数载流子",
  "少数载流子",
  "探针卡",
  "探针台",
  "分选机",
  "前道工艺",
  "后道工艺",
  "大马士革",
  "光刻工艺",
  "深紫外",
  "极紫外",
  "浸没式",
  "各向异性",
  "各向同性",
  "系统级封装",
  "先进封装",
  "硅通孔",
  "硅中介层",
  "互补反相器",
  "内光电效应",
  "自发辐射",
  "受激辐射",
  "激光二极管",
  "发光二极管",
  "电荷耦合器件",
  "暗电流",
  "响应度",
  "热氧化",
  "晶格损伤",
  "电激活",
  "高温工作寿命",
  "温度循环",
  "静电放电",
  "人体模型",
  "充电器件模型",
  "数字电路",
  "模拟电路",
  "混合信号",
  "摩尔定律",
  "逻辑门",
  "组合逻辑",
  "时序逻辑",
  "触发器",
  "寄存器",
  "计数器",
  "运算放大器",
  "模数转换器",
  "数模转换器",
  "微控制器",
  "可编程门阵列",
  "专用集成电路",
  "片上系统",
  "电子设计自动化",
  "逻辑综合",
  "门级网表",
  "布局布线",
  "静态时序分析",
  "物理验证",
  "晶圆代工",
  "流片",
  "短沟道效应",
  "沟道夹断",
  "沟道长度调制",
  "亚阈值摆幅",
  "热载流子注入",
  "全环绕栅极",
  "纳米片",
  "背面供电",
  "等效氧化层厚度",
  "阻塞赋值",
  "非阻塞赋值",
  "有限状态机",
  "竞争冒险",
  "亚稳态",
  "跨时钟域",
  "异步复位",
  "建立时间",
  "保持时间",
  "两级触发器",
  "格雷码",
  "虚短",
  "虚断",
  "增益带宽积",
  "相位裕度",
  "共模抑制比",
  "压摆率",
  "输入失调电压",
  "电流镜",
  "带隙基准",
  "差分对",
  "时钟树综合",
  "时钟偏斜",
  "设计规则检查",
  "版图与原理图一致性",
  "寄生参数提取",
  "易失性存储器",
  "非易失性存储器",
  "破坏性读出",
  "灵敏放大器",
  "高带宽内存",
  "浮栅",
  "电荷俘获",
  "量子隧穿",
  "读静态噪声容限",
];

const STOPWORDS = new Set([
  "的",
  "了",
  "是",
  "在",
  "和",
  "与",
  "及",
  "或",
  "有",
  "吗",
  "呢",
  "吧",
  "啊",
  "呀",
  "什",
  "么",
  "什么",
  "怎么",
  "怎样",
  "如何",
  "为什么",
  "为何",
  "哪个",
  "哪些",
  "多少",
  "请问",
  "请",
  "说明",
  "指出",
  "分别",
  "各自",
  "主要",
  "具有",
  "之间",
  "方面",
  "以及",
  "对比",
  "相比",
  "区别",
  "优势",
  "作用",
  "问题",
  "解决",
  "进行",
  "必须",
  "通常",
  "常见",
  "一般",
  "这个",
  "那个",
  "这些",
  "那些",
  "我们",
  "你们",
  "它们",
  "可以",
  "能够",
  "关于",
  "对于",
  "通过",
  "因为",
  "所以",
  "但是",
  "如果",
  "一个",
  "两个",
  "五个",
  "今天",
  "今年",
  "the",
  "is",
  "are",
  "of",
  "and",
  "or",
  "in",
  "to",
  "for",
  "with",
  "vs",
]);

const BUILTIN_DOC_PREFIXES = [
  "01_半导体物理",
  "02_CMOS集成电路",
  "03_集成电路封装",
  "04_半导体光电器件",
  "05_集成电路导论",
  "06_MOSFET进阶",
  "07_Verilog_HDL",
  "08_模拟集成电路",
  "09_数字IC后端",
  "10_半导体存储器",
];

const ASCII_RE = /[a-zA-Z0-9]+(?:[-.][a-zA-Z0-9]+)*/g;
const CLEAN_RE = /[^\u4e00-\u9fa5a-zA-Z0-9]+/g;
const CJK_FULL_RE = /^[\u4e00-\u9fa5]+$/;
const ALNUM_FULL_RE = /^[a-z0-9]+$/;

const segmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh-CN", { granularity: "word" })
    : null;

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const lowered = text.toLowerCase();

  for (const match of lowered.matchAll(ASCII_RE)) {
    const term = match[0];
    if (term.length >= 2 && !STOPWORDS.has(term)) {
      tokens.push(term);
    }
  }

  if (segmenter) {
    for (const seg of segmenter.segment(lowered)) {
      if (!seg.isWordLike) continue;
      const w = seg.segment.trim();
      if (!w || STOPWORDS.has(w)) continue;
      if (CJK_FULL_RE.test(w)) {
        if (w.length >= 2) tokens.push(w);
      } else if (ALNUM_FULL_RE.test(w) && w.length >= 2) {
        tokens.push(w);
      }
    }
  } else {
    // Fallback for environments without Intl.Segmenter
    for (const m of lowered.matchAll(/[\u4e00-\u9fa5]{2,}/g)) {
      const run = m[0];
      for (let i = 0; i <= run.length - 2; i++) {
        const bi = run.slice(i, i + 2);
        if (!STOPWORDS.has(bi)) tokens.push(bi);
      }
    }
  }

  // Reinforce IC domain compound words so they act like jieba.add_word + cut_for_search
  for (const domainWord of IC_DOMAIN_WORDS) {
    let start = 0;
    while (true) {
      const idx = lowered.indexOf(domainWord, start);
      if (idx === -1) break;
      tokens.push(domainWord);
      start = idx + domainWord.length;
    }
  }

  return tokens;
}

export function charNgrams(text: string): Map<string, number> {
  const cleaned = text.toLowerCase().replace(CLEAN_RE, "");
  const grams = new Map<string, number>();
  if (cleaned.length < 2) {
    if (cleaned) grams.set(cleaned, 1);
    return grams;
  }
  for (const n of [2, 3]) {
    if (cleaned.length >= n) {
      for (let i = 0; i <= cleaned.length - n; i++) {
        const g = cleaned.slice(i, i + n);
        grams.set(g, (grams.get(g) ?? 0) + 1);
      }
    }
  }
  return grams;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  for (const [k, v] of a.entries()) {
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  if (dot === 0) return 0;
  let normA = 0;
  for (const v of a.values()) normA += v * v;
  let normB = 0;
  for (const v of b.values()) normB += v * v;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function countMap(items: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(item, (map.get(item) ?? 0) + 1);
  }
  return map;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

interface DocMeta {
  filename: string;
  title: string;
  content: string;
  size_bytes: number;
  is_builtin: boolean;
}

export class HybridRetriever {
  readonly chunks: ChunkItem[] = [];
  private readonly docMeta = new Map<string, DocMeta>();
  private readonly chunkTokens: string[][] = [];
  private readonly chunkTfs: Array<Map<string, number>> = [];
  private readonly chunkNgrams: Array<Map<string, number>> = [];
  private readonly chunkSectionTokens: Array<Set<string>> = [];
  private readonly chunkLower: string[] = [];
  private readonly df = new Map<string, number>();
  private readonly avgdl: number;

  constructor(builtinDocs: BuiltinDocSeed[], customDocs: CustomDocInput[] = []) {
    const utf8Encoder = new TextEncoder();
    const allDocs: Array<{ doc_id: string; filename: string; content: string; size_bytes: number; is_builtin: boolean }> =
      [];

    for (const d of builtinDocs) {
      allDocs.push({
        doc_id: d.filename,
        filename: d.filename,
        content: d.content,
        size_bytes: d.size_bytes,
        is_builtin: BUILTIN_DOC_PREFIXES.some((p) => d.filename.startsWith(p)),
      });
    }
    for (const c of customDocs) {
      if (!c || !c.filename || typeof c.content !== "string") continue;
      const docId = c.doc_id || c.filename;
      allDocs.push({
        doc_id: docId,
        filename: c.filename,
        content: c.content,
        size_bytes: utf8Encoder.encode(c.content).byteLength,
        is_builtin: false,
      });
    }

    for (const doc of allDocs) {
      const title = extractDocTitle(doc.filename, doc.content);
      this.docMeta.set(doc.doc_id, {
        filename: doc.filename,
        title,
        content: doc.content,
        size_bytes: doc.size_bytes,
        is_builtin: doc.is_builtin,
      });

      const docChunks = chunkDocument(doc.doc_id, doc.filename, doc.content);
      for (const ch of docChunks) {
        const combined = `${ch.section}\n${ch.content}`;
        const toks = tokenize(combined);
        const tf = countMap(toks);
        this.chunks.push(ch);
        this.chunkTokens.push(toks);
        this.chunkTfs.push(tf);
        this.chunkNgrams.push(charNgrams(combined));
        this.chunkSectionTokens.push(new Set(tokenize(ch.section)));
        this.chunkLower.push(combined.toLowerCase());
        for (const term of tf.keys()) {
          this.df.set(term, (this.df.get(term) ?? 0) + 1);
        }
      }
    }

    const totalLen = this.chunkTokens.reduce((sum, toks) => sum + toks.length, 0);
    this.avgdl = this.chunkTokens.length > 0 ? totalLen / this.chunkTokens.length : 1;
  }

  listDocuments(): DocumentSummary[] {
    const counts = new Map<string, number>();
    for (const ch of this.chunks) {
      counts.set(ch.doc_id, (counts.get(ch.doc_id) ?? 0) + 1);
    }
    const items: DocumentSummary[] = [];
    const sortedIds = [...this.docMeta.keys()].sort((a, b) => a.localeCompare(b));
    for (const docId of sortedIds) {
      const meta = this.docMeta.get(docId)!;
      items.push({
        doc_id: docId,
        filename: meta.filename,
        title: meta.title,
        size_bytes: meta.size_bytes,
        char_count: meta.content.length,
        chunk_count: counts.get(docId) ?? 0,
        extension: getExtension(meta.filename),
        is_builtin: meta.is_builtin,
      });
    }
    return items;
  }

  getDocument(docId: string): DocumentDetail | null {
    const meta = this.docMeta.get(docId);
    if (!meta) return null;
    const docChunks = this.chunks.filter((ch) => ch.doc_id === docId);
    return {
      doc_id: docId,
      filename: meta.filename,
      title: meta.title,
      size_bytes: meta.size_bytes,
      char_count: meta.content.length,
      chunk_count: docChunks.length,
      extension: getExtension(meta.filename),
      is_builtin: meta.is_builtin,
      content: meta.content,
      chunks: docChunks,
    };
  }

  retrieve(query: string, topK = 4): RetrievedChunk[] {
    if (this.chunks.length === 0 || !query.trim()) return [];

    const qTokens = tokenize(query);
    const qUnique = [...new Set(qTokens)];
    const qNgrams = charNgrams(query);
    const numDocs = this.chunks.length;
    const k1 = 1.5;
    const b = 0.75;

    const scored: Array<{
      score: number;
      bm25_norm: number;
      sim: number;
      coverage: number;
      matched: string[];
      chunk: ChunkItem;
    }> = [];

    for (let idx = 0; idx < this.chunks.length; idx++) {
      const ch = this.chunks[idx];
      const tf = this.chunkTfs[idx];
      const dl = this.chunkTokens[idx].length || 1;
      const sectionToks = this.chunkSectionTokens[idx];
      const contentLower = this.chunkLower[idx];

      let bm25 = 0;
      const matched: string[] = [];

      for (const term of qUnique) {
        const freq = tf.get(term) ?? 0;
        const inRaw = freq === 0 && term.length >= 2 && contentLower.includes(term);
        if (freq > 0 || inRaw) matched.push(term);
        if (freq > 0) {
          const df = this.df.get(term) ?? 0;
          const idf = Math.log(1.0 + (numDocs - df + 0.5) / (df + 0.5));
          const denom = freq + k1 * (1.0 - b + (b * dl) / this.avgdl);
          const bonus = sectionToks.has(term) ? 1.25 : 1.0;
          bm25 += idf * ((freq * (k1 + 1.0)) / denom) * bonus;
        }
      }

      const bm25Norm = bm25 > 0 ? bm25 / (bm25 + 4.0) : 0;
      const sim = cosineSimilarity(qNgrams, this.chunkNgrams[idx]);
      const coverage = qUnique.length > 0 ? matched.length / qUnique.length : 0;

      let score: number;
      if (matched.length === 0 && sim < 0.08) {
        score = round4(sim * 0.5);
      } else if (matched.length === 1 && coverage < 0.25 && sim < 0.08) {
        score = round4(
          Math.min(0.14, 0.18 * bm25Norm + 0.35 * sim + 0.15 * coverage)
        );
      } else {
        score = round4(Math.min(1.0, 0.45 * bm25Norm + 0.35 * sim + 0.2 * coverage));
      }

      scored.push({
        score,
        bm25_norm: round4(bm25Norm),
        sim: round4(sim),
        coverage: round4(coverage),
        matched,
        chunk: ch,
      });
    }

    scored.sort((a, bItem) => bItem.score - a.score);
    return scored.slice(0, topK).map((item, i) => ({
      ...item.chunk,
      rank: i + 1,
      score: item.score,
      bm25_score: item.bm25_norm,
      char_sim: item.sim,
      coverage: item.coverage,
      matched_terms: item.matched.slice(0, 12),
    }));
  }
}
