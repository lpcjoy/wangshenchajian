import { readFile } from "node:fs/promises";
import path from "node:path";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";

import { createId } from "../../core/id.js";
import { normalizeSpace, uniqueNonEmptyStrings } from "../../core/text.js";
import { createTrace } from "../../core/trace.js";
import type {
  DeterministicResumeFields,
  ResumeBlock,
  ResumeBlockType,
  ResumeDocument,
  ResumeSourceType,
} from "../../core/types.js";

const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_REGEX = /(?<!\d)(?:\+?\d[\d\s-]{7,}\d)(?!\d)/;
const DATE_REGEX = /\b(?:20\d{2}|19\d{2})[./-](?:0?[1-9]|1[0-2])(?:[./-](?:0?[1-9]|[12]\d|3[01]))?\b/g;

export class ResumeParser {
  async parseFile(filePath: string): Promise<ResumeDocument> {
    const sourceType = detectSourceType(filePath);
    const rawText = await readResumeText(filePath, sourceType);
    const blocks = buildResumeBlocks(rawText);
    const deterministicFields = extractDeterministicFields(rawText, blocks);

    return {
      resume_id: createId("resume"),
      source_type: sourceType,
      source_path: filePath,
      raw_text: rawText,
      blocks,
      deterministic_fields: deterministicFields,
      raw_payload: {
        extension: path.extname(filePath).toLowerCase(),
      },
      trace: [
        createTrace(
          "module2.parse_resume",
          sourceType,
          `已解析 ${path.basename(filePath)}，共 ${blocks.length} 个文本块。`,
        ),
      ],
    };
  }
}

function detectSourceType(filePath: string): ResumeSourceType {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === ".docx") {
    return "docx";
  }

  if (extension === ".pdf") {
    return "pdf";
  }

  return "text";
}

async function readResumeText(filePath: string, sourceType: ResumeSourceType): Promise<string> {
  if (sourceType === "docx") {
    const result = await mammoth.extractRawText({ path: filePath });
    return normalizeExtractedText(result.value);
  }

  if (sourceType === "pdf") {
    const buffer = await readFile(filePath);
    const result = await pdfParse(buffer);
    return normalizeExtractedText(result.text);
  }

  return normalizeExtractedText(await readFile(filePath, "utf-8"));
}

function normalizeExtractedText(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/\t/g, " ")
    .replace(/\u0000/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildResumeBlocks(rawText: string): ResumeBlock[] {
  const paragraphCandidates = rawText
    .split(/\n\s*\n/g)
    .map((item) => item.trim())
    .filter(Boolean);

  const normalizedParagraphs =
    paragraphCandidates.length > 0
      ? paragraphCandidates
      : rawText
          .split(/\n/g)
          .map((item) => item.trim())
          .filter(Boolean);

  return normalizedParagraphs.map((paragraph, index) => ({
    block_id: createId("block"),
    type: inferResumeBlockType(paragraph),
    text: paragraph,
    order: index,
    raw_payload: {
      paragraph_index: index,
    },
    trace: [
      createTrace(
        "module2.build_block",
        "resume_text",
        `第 ${index + 1} 个文本块已生成。`,
      ),
    ],
  }));
}

function inferResumeBlockType(text: string): ResumeBlockType {
  if (/^[•·▪●\-]\s+/.test(text)) {
    return "list_item";
  }

  if (text.includes("|")) {
    return "table_row";
  }

  if (isLikelyHeading(text)) {
    return "heading";
  }

  if (!text.includes("\n") && text.length <= 40) {
    return "plain_text";
  }

  return "paragraph";
}

function isLikelyHeading(text: string): boolean {
  const normalized = normalizeSpace(text);
  if (!normalized || normalized.length > 24) {
    return false;
  }

  if (/[。！？.!?]/.test(normalized)) {
    return false;
  }

  return true;
}

function extractDeterministicFields(
  rawText: string,
  blocks: ResumeBlock[],
): DeterministicResumeFields {
  const emailMatch = rawText.match(EMAIL_REGEX);
  const phoneMatch = rawText.match(PHONE_REGEX);
  const dates = uniqueNonEmptyStrings(rawText.match(DATE_REGEX) ?? []);
  const fullName = extractLikelyName(blocks);

  return {
    full_name: fullName,
    email: emailMatch?.[0] ?? null,
    phone: normalizePhone(phoneMatch?.[0] ?? null),
    dates,
  };
}

function extractLikelyName(blocks: ResumeBlock[]): string | null {
  for (const block of blocks.slice(0, 5)) {
    const text = normalizeSpace(block.text);
    if (/^[\u4e00-\u9fa5]{2,4}$/.test(text)) {
      return text;
    }

    if (/^[A-Za-z][A-Za-z\s]{1,30}$/.test(text) && text.split(/\s+/).length <= 4) {
      return text;
    }
  }

  return null;
}

function normalizePhone(phone: string | null): string | null {
  if (!phone) {
    return null;
  }

  return phone.replace(/\s+/g, "").replace(/-/g, "");
}
