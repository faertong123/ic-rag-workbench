import type { ChunkItem } from "../types.ts";

export const SUPPORTED_EXTENSIONS = new Set([".md", ".txt"]);
export const MAX_CHUNK_CHARS = 420;
export const CHUNK_OVERLAP_CHARS = 60;

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx <= 0) return "";
  return filename.slice(idx).toLowerCase();
}

function getStem(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function extractDocTitle(filename: string, text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const stripped = line.trim();
    if (stripped.startsWith("# ") && stripped.length > 2) {
      return stripped.slice(2).trim();
    }
  }
  const stem = getStem(filename);
  return stem.replace(/^\d+_/, "") || stem;
}

function splitLongParagraph(text: string, maxChars: number, overlap: number): string[] {
  const cleaned = text.trim();
  if (cleaned.length <= maxChars) {
    return cleaned ? [cleaned] : [];
  }

  const sentences = cleaned.split(/(?<=[。！？；\n])/);
  const pieces: string[] = [];
  let current = "";

  for (const rawSent of sentences) {
    const sent = rawSent.trim();
    if (!sent) continue;
    if (current.length + sent.length + 1 <= maxChars) {
      current = current ? `${current}\n${sent}` : sent;
    } else {
      if (current) {
        pieces.push(current);
        const tail = overlap > 0 && current.length > overlap ? current.slice(-overlap) : "";
        current = tail ? `${tail}${sent}` : sent;
      } else {
        const step = Math.max(1, maxChars - overlap);
        for (let start = 0; start < sent.length; start += step) {
          pieces.push(sent.slice(start, start + maxChars));
        }
        current = "";
      }
    }
  }
  if (current) {
    pieces.push(current);
  }
  return pieces;
}

function splitBlockIntoChunks(
  body: string,
  maxChars = MAX_CHUNK_CHARS,
  overlap = CHUNK_OVERLAP_CHARS
): string[] {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return [];

  const chunks: string[] = [];
  let buffer = "";

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (buffer) {
        chunks.push(buffer);
        buffer = "";
      }
      chunks.push(...splitLongParagraph(para, maxChars, overlap));
      continue;
    }

    const candidate = buffer ? `${buffer}\n\n${para}` : para;
    if (candidate.length <= maxChars) {
      buffer = candidate;
    } else {
      if (buffer) chunks.push(buffer);
      buffer = para;
    }
  }

  if (buffer) chunks.push(buffer);
  return chunks;
}

export function chunkDocument(docId: string, docName: string, text: string): ChunkItem[] {
  const normalizedText = text.replace(/\r\n/g, "\n");
  const isMarkdown = getExtension(docName) === ".md";
  const sections: Array<[string, string]> = [];

  if (isMarkdown) {
    const lines = normalizedText.split("\n");
    let docTitle = extractDocTitle(docName, normalizedText);
    let currentSection = docTitle;
    let currentLines: string[] = [];

    for (const line of lines) {
      const match = line.trim().match(/^(#{1,3})\s+(.+)$/);
      if (match) {
        const level = match[1].length;
        const heading = match[2].trim();
        if (currentLines.length > 0) {
          const body = currentLines.join("\n").trim();
          if (body) sections.push([currentSection, body]);
          currentLines = [];
        }
        if (level === 1) {
          docTitle = heading;
          currentSection = heading;
        } else {
          currentSection = `${docTitle} / ${heading}`;
        }
      } else {
        currentLines.push(line);
      }
    }

    if (currentLines.length > 0) {
      const body = currentLines.join("\n").trim();
      if (body) sections.push([currentSection, body]);
    }
  } else {
    sections.push([extractDocTitle(docName, normalizedText), normalizedText]);
  }

  const chunks: ChunkItem[] = [];
  let idx = 1;
  for (const [section, body] of sections) {
    for (const piece of splitBlockIntoChunks(body)) {
      chunks.push({
        chunk_id: `${docId}#c${idx}`,
        doc_id: docId,
        doc_name: docName,
        section,
        content: piece,
        char_count: piece.length,
      });
      idx += 1;
    }
  }

  return chunks;
}
