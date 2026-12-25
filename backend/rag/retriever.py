"""Hybrid BM25 + Character N-gram Cosine + Coverage retriever for Chinese IC docs."""

from __future__ import annotations

import logging
import math
import re
from collections import Counter
from pathlib import Path

import jieba

from backend.config import KNOWLEDGE_BASE_DIR
from backend.rag.chunker import (
    SUPPORTED_EXTENSIONS,
    chunk_document,
    extract_doc_title,
    read_document_text,
)
from backend.schemas import Chunk, DocumentDetail, DocumentSummary, RetrievedChunk

jieba.setLogLevel(logging.WARNING)

IC_DOMAIN_WORDS = [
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
    "逻辑综合",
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
]

for _word in IC_DOMAIN_WORDS:
    jieba.add_word(_word)

STOPWORDS = {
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
}

BUILTIN_DOC_PREFIXES = (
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
)

_ASCII_PATTERN = re.compile(r"[a-zA-Z0-9]+(?:[-.][a-zA-Z0-9]+)*")
_CLEAN_PATTERN = re.compile(r"[^\u4e00-\u9fa5a-zA-Z0-9]+")


def tokenize(text: str) -> list[str]:
    """Tokenize mixed Chinese/English technical text into informative lowercase terms."""
    tokens: list[str] = []
    lowered = text.lower()

    for match in _ASCII_PATTERN.findall(lowered):
        if len(match) >= 2 and match not in STOPWORDS:
            tokens.append(match)

    for word in jieba.cut_for_search(lowered):
        w = word.strip()
        if not w or w in STOPWORDS:
            continue
        if re.fullmatch(r"[\u4e00-\u9fa5]+", w):
            if len(w) >= 2:
                tokens.append(w)
        elif re.fullmatch(r"[a-z0-9]+", w) and len(w) >= 2:
            tokens.append(w)

    return tokens


def char_ngrams(text: str) -> Counter[str]:
    """Build character 2-gram and 3-gram frequency vector for fuzzy Chinese matching."""
    cleaned = _CLEAN_PATTERN.sub("", text.lower())
    grams: Counter[str] = Counter()
    if len(cleaned) < 2:
        if cleaned:
            grams[cleaned] += 1
        return grams
    for n in (2, 3):
        if len(cleaned) >= n:
            for i in range(len(cleaned) - n + 1):
                grams[cleaned[i : i + n]] += 1
    return grams


def _cosine_similarity(a: Counter[str], b: Counter[str]) -> float:
    if not a or not b:
        return 0.0
    common = set(a.keys()) & set(b.keys())
    if not common:
        return 0.0
    dot = sum(a[k] * b[k] for k in common)
    norm_a = math.sqrt(sum(v * v for v in a.values()))
    norm_b = math.sqrt(sum(v * v for v in b.values()))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


class HybridRetriever:
    """In-memory hybrid retriever combining Okapi BM25, char n-gram cosine, and term coverage."""

    def __init__(self, kb_dir: Path | None = None) -> None:
        self.kb_dir = kb_dir if kb_dir is not None else KNOWLEDGE_BASE_DIR
        self.kb_dir.mkdir(parents=True, exist_ok=True)
        self.chunks: list[Chunk] = []
        self._doc_meta: dict[str, tuple[Path, str, str]] = {}
        self._chunk_tokens: list[list[str]] = []
        self._chunk_tfs: list[Counter[str]] = []
        self._chunk_ngrams: list[Counter[str]] = []
        self._chunk_section_tokens: list[set[str]] = []
        self._df: Counter[str] = Counter()
        self._avgdl: float = 1.0
        self._fingerprint: tuple[tuple[str, int, int], ...] = ()
        self.rebuild()

    def _compute_fingerprint(self) -> tuple[tuple[str, int, int], ...]:
        entries: list[tuple[str, int, int]] = []
        if not self.kb_dir.exists():
            return ()
        for p in sorted(self.kb_dir.iterdir(), key=lambda x: x.name):
            if p.is_file() and p.suffix.lower() in SUPPORTED_EXTENSIONS:
                try:
                    st = p.stat()
                    entries.append((p.name, st.st_mtime_ns, st.st_size))
                except OSError:
                    continue
        return tuple(entries)

    def _sync_if_changed(self) -> None:
        if self._compute_fingerprint() != self._fingerprint:
            self.rebuild()

    def rebuild(self) -> None:
        """Scan knowledge base directory and rebuild all retrieval indices."""
        self.chunks = []
        self._doc_meta = {}
        self._chunk_tokens = []
        self._chunk_tfs = []
        self._chunk_ngrams = []
        self._chunk_section_tokens = []
        self._df = Counter()

        files = sorted(
            [
                p
                for p in self.kb_dir.iterdir()
                if p.is_file() and p.suffix.lower() in SUPPORTED_EXTENSIONS
            ],
            key=lambda p: p.name,
        )

        for path in files:
            try:
                text = read_document_text(path)
            except Exception:
                continue
            doc_id = path.name
            title = extract_doc_title(path.name, text)
            self._doc_meta[doc_id] = (path, title, text)
            doc_chunks = chunk_document(doc_id=doc_id, doc_name=path.name, text=text)
            for ch in doc_chunks:
                combined = f"{ch.section}\n{ch.content}"
                toks = tokenize(combined)
                tf = Counter(toks)
                self.chunks.append(ch)
                self._chunk_tokens.append(toks)
                self._chunk_tfs.append(tf)
                self._chunk_ngrams.append(char_ngrams(combined))
                self._chunk_section_tokens.append(set(tokenize(ch.section)))
                for term in tf.keys():
                    self._df[term] += 1

        total_len = sum(len(t) for t in self._chunk_tokens)
        self._avgdl = (total_len / len(self._chunk_tokens)) if self._chunk_tokens else 1.0
        self._fingerprint = self._compute_fingerprint()

    def list_documents(self) -> list[DocumentSummary]:
        """Return summary metadata for all indexed documents."""
        self._sync_if_changed()
        counts = Counter(ch.doc_id for ch in self.chunks)
        items: list[DocumentSummary] = []
        for doc_id, (path, title, text) in sorted(self._doc_meta.items()):
            items.append(
                DocumentSummary(
                    doc_id=doc_id,
                    filename=path.name,
                    title=title,
                    size_bytes=path.stat().st_size if path.exists() else 0,
                    char_count=len(text),
                    chunk_count=counts.get(doc_id, 0),
                    extension=path.suffix.lower(),
                    is_builtin=any(path.name.startswith(p) for p in BUILTIN_DOC_PREFIXES),
                )
            )
        return items

    def get_document(self, doc_id: str) -> DocumentDetail | None:
        self._sync_if_changed()
        meta = self._doc_meta.get(doc_id)
        if not meta:
            return None
        path, title, text = meta
        doc_chunks = [ch for ch in self.chunks if ch.doc_id == doc_id]
        return DocumentDetail(
            doc_id=doc_id,
            filename=path.name,
            title=title,
            size_bytes=path.stat().st_size if path.exists() else 0,
            char_count=len(text),
            chunk_count=len(doc_chunks),
            extension=path.suffix.lower(),
            is_builtin=any(path.name.startswith(p) for p in BUILTIN_DOC_PREFIXES),
            content=text,
            chunks=doc_chunks,
        )

    def retrieve(self, query: str, top_k: int = 4) -> list[RetrievedChunk]:
        """Retrieve Top-K relevant chunks with calibrated [0, 1] hybrid scores."""
        self._sync_if_changed()
        if not self.chunks or not query.strip():
            return []

        q_tokens = tokenize(query)
        q_unique = list(dict.fromkeys(q_tokens))
        q_ngrams = char_ngrams(query)
        num_docs = len(self.chunks)
        k1 = 1.5
        b = 0.75

        scored: list[tuple[float, float, float, float, list[str], Chunk]] = []
        for idx, ch in enumerate(self.chunks):
            tf = self._chunk_tfs[idx]
            dl = len(self._chunk_tokens[idx]) or 1
            bm25 = 0.0
            matched: list[str] = []
            section_toks = self._chunk_section_tokens[idx]
            content_lower = (ch.section + "\n" + ch.content).lower()

            for term in q_unique:
                freq = tf.get(term, 0)
                in_raw = freq == 0 and len(term) >= 2 and term in content_lower
                if freq > 0 or in_raw:
                    matched.append(term)
                if freq > 0:
                    df = self._df.get(term, 0)
                    idf = math.log(1.0 + (num_docs - df + 0.5) / (df + 0.5))
                    denom = freq + k1 * (1.0 - b + b * dl / self._avgdl)
                    bonus = 1.25 if term in section_toks else 1.0
                    bm25 += idf * (freq * (k1 + 1.0) / denom) * bonus

            bm25_norm = bm25 / (bm25 + 4.0) if bm25 > 0 else 0.0
            sim = _cosine_similarity(q_ngrams, self._chunk_ngrams[idx])
            coverage = (len(matched) / len(q_unique)) if q_unique else 0.0

            if not matched and sim < 0.08:
                score = round(sim * 0.5, 4)
            elif len(matched) == 1 and coverage < 0.25 and sim < 0.08:
                # Suppress accidental single-token overlap in unrelated long queries
                score = round(min(0.14, 0.18 * bm25_norm + 0.35 * sim + 0.15 * coverage), 4)
            else:
                score = round(
                    min(1.0, 0.45 * bm25_norm + 0.35 * sim + 0.20 * coverage), 4
                )

            scored.append(
                (
                    score,
                    round(bm25_norm, 4),
                    round(sim, 4),
                    round(coverage, 4),
                    matched,
                    ch,
                )
            )

        scored.sort(key=lambda item: item[0], reverse=True)
        results: list[RetrievedChunk] = []
        for rank, (score, bm25_n, sim, cov, matched, ch) in enumerate(
            scored[:top_k], start=1
        ):
            results.append(
                RetrievedChunk(
                    **ch.model_dump(),
                    rank=rank,
                    score=score,
                    bm25_score=bm25_n,
                    char_sim=sim,
                    coverage=cov,
                    matched_terms=matched[:12],
                )
            )
        return results
