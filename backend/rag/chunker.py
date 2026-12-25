"""Document reading and heading-aware chunking for .md, .txt, and .pdf files."""

from __future__ import annotations

import re
from pathlib import Path

from pypdf import PdfReader

from backend.schemas import Chunk

SUPPORTED_EXTENSIONS = {".md", ".txt", ".pdf"}
MAX_CHUNK_CHARS = 420
CHUNK_OVERLAP_CHARS = 60


def read_document_text(path: Path) -> str:
    """Read text content from Markdown, plain text, or PDF files."""
    ext = path.suffix.lower()
    if ext in {".md", ".txt"}:
        return path.read_text(encoding="utf-8", errors="ignore")
    if ext == ".pdf":
        reader = PdfReader(str(path))
        pages: list[str] = []
        for page in reader.pages:
            text = (page.extract_text() or "").strip()
            if text:
                pages.append(text)
        return "\n\n".join(pages)
    raise ValueError(f"不支持的文件类型：{ext}（仅支持 .md / .txt / .pdf）")


def extract_doc_title(filename: str, text: str) -> str:
    """Extract a readable document title from the first H1 heading or filename."""
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("# ") and len(stripped) > 2:
            return stripped[2:].strip()
    stem = Path(filename).stem
    return re.sub(r"^\d+_", "", stem) or stem


def _split_long_paragraph(text: str, max_chars: int, overlap: int) -> list[str]:
    """Split a single long block along Chinese/English sentence boundaries."""
    cleaned = text.strip()
    if len(cleaned) <= max_chars:
        return [cleaned] if cleaned else []

    sentences = re.split(r"(?<=[。！？；\n])", cleaned)
    pieces: list[str] = []
    current = ""
    for sent in sentences:
        sent = sent.strip()
        if not sent:
            continue
        if len(current) + len(sent) + 1 <= max_chars:
            current = f"{current}{sent}" if not current else f"{current}\n{sent}"
        else:
            if current:
                pieces.append(current)
                tail = current[-overlap:] if overlap > 0 and len(current) > overlap else ""
                current = f"{tail}{sent}" if tail else sent
            else:
                for start in range(0, len(sent), max_chars - overlap):
                    pieces.append(sent[start : start + max_chars])
                current = ""
    if current:
        pieces.append(current)
    return pieces


def _split_block_into_chunks(
    body: str, max_chars: int = MAX_CHUNK_CHARS, overlap: int = CHUNK_OVERLAP_CHARS
) -> list[str]:
    """Group paragraphs into balanced chunks with small overlap."""
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", body) if p.strip()]
    if not paragraphs:
        return []

    chunks: list[str] = []
    buffer = ""
    for para in paragraphs:
        if len(para) > max_chars:
            if buffer:
                chunks.append(buffer)
                buffer = ""
            chunks.extend(_split_long_paragraph(para, max_chars, overlap))
            continue

        candidate = f"{buffer}\n\n{para}" if buffer else para
        if len(candidate) <= max_chars:
            buffer = candidate
        else:
            if buffer:
                chunks.append(buffer)
            buffer = para

    if buffer:
        chunks.append(buffer)
    return chunks


def chunk_document(doc_id: str, doc_name: str, text: str) -> list[Chunk]:
    """Chunk a document preserving Markdown section headings as breadcrumbs."""
    is_markdown = Path(doc_name).suffix.lower() == ".md"
    chunks: list[Chunk] = []

    if is_markdown:
        lines = text.splitlines()
        doc_title = extract_doc_title(doc_name, text)
        current_section = doc_title
        current_lines: list[str] = []
        sections: list[tuple[str, str]] = []

        for line in lines:
            match = re.match(r"^(#{1,3})\s+(.+)$", line.strip())
            if match:
                level = len(match.group(1))
                heading = match.group(2).strip()
                if current_lines:
                    body = "\n".join(current_lines).strip()
                    if body:
                        sections.append((current_section, body))
                    current_lines = []
                if level == 1:
                    doc_title = heading
                    current_section = heading
                else:
                    current_section = f"{doc_title} / {heading}"
            else:
                current_lines.append(line)

        if current_lines:
            body = "\n".join(current_lines).strip()
            if body:
                sections.append((current_section, body))
    else:
        sections = [(extract_doc_title(doc_name, text), text)]

    idx = 1
    for section, body in sections:
        for piece in _split_block_into_chunks(body):
            chunks.append(
                Chunk(
                    chunk_id=f"{doc_id}#c{idx}",
                    doc_id=doc_id,
                    doc_name=doc_name,
                    section=section,
                    content=piece,
                    char_count=len(piece),
                )
            )
            idx += 1

    return chunks
