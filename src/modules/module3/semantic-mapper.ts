import { VolcengineResponsesClient } from "../../ai/volcengine-responses-client.js";
import { createId } from "../../core/id.js";
import { collectJsonObjectText, normalizeSpace, uniqueNonEmptyStrings } from "../../core/text.js";
import { createTrace } from "../../core/trace.js";
import { SUPPORTED_SEMANTIC_LABELS } from "../../core/types.js";
import type {
  ResumeDocument,
  SemanticLabel,
  SemanticMapping,
  WebFieldBlock,
} from "../../core/types.js";
import { SEMANTIC_RULES, matchSemanticByRule } from "./semantic-rules.js";

interface ResumeSemanticIndex {
  [semantic: string]: string[];
}

export interface SemanticMapperOptions {
  aiClient?: VolcengineResponsesClient;
}

export class SemanticMapper {
  constructor(private readonly options: SemanticMapperOptions = {}) {}

  async mapFields(
    fieldBlocks: WebFieldBlock[],
    resumeDocument: ResumeDocument,
  ): Promise<SemanticMapping[]> {
    const resumeIndex = buildResumeSemanticIndex(resumeDocument);
    const mappings: SemanticMapping[] = [];

    for (const fieldBlock of fieldBlocks) {
      mappings.push(await this.createFieldMapping(fieldBlock, resumeIndex));
    }

    return mappings;
  }

  private async createFieldMapping(
    fieldBlock: WebFieldBlock,
    resumeIndex: ResumeSemanticIndex,
  ): Promise<SemanticMapping> {
    const candidateTexts = uniqueNonEmptyStrings([
      fieldBlock.label_text,
      fieldBlock.placeholder_text,
      fieldBlock.section_title,
      ...fieldBlock.context_texts,
      ...fieldBlock.options.map((item) => item.text),
    ]);

    const ruleMatch = matchSemanticByRule(candidateTexts);
    if (ruleMatch.semantic) {
      return {
        mapping_id: createId("mapping"),
        field_id: fieldBlock.field_id,
        label_text: fieldBlock.label_text,
        semantic: ruleMatch.semantic,
        source_block_ids: resumeIndex[ruleMatch.semantic] ?? [],
        confidence: 0.92,
        source: "rule",
        requires_confirmation: false,
        trace: [
          createTrace(
            "module3.rule_mapping",
            "rule",
            `通过关键词 "${ruleMatch.matchedKeyword}" 命中 semantic=${ruleMatch.semantic}。`,
          ),
        ],
      };
    }

    if (this.options.aiClient) {
      const llmResult = await classifyFieldSemanticWithLLM(this.options.aiClient, candidateTexts);
      if (llmResult.semantic) {
        return {
          mapping_id: createId("mapping"),
          field_id: fieldBlock.field_id,
          label_text: fieldBlock.label_text,
          semantic: llmResult.semantic,
          source_block_ids: resumeIndex[llmResult.semantic] ?? [],
          confidence: llmResult.confidence,
          source: "llm",
          requires_confirmation: (llmResult.confidence ?? 0) < 0.75,
          trace: [
            createTrace(
              "module3.llm_mapping",
              "llm",
              `LLM 分类结果 semantic=${llmResult.semantic}。`,
            ),
          ],
        };
      }
    }

    return {
      mapping_id: createId("mapping"),
      field_id: fieldBlock.field_id,
      label_text: fieldBlock.label_text,
      semantic: null,
      source_block_ids: [],
      confidence: null,
      source: "none",
      requires_confirmation: true,
      trace: [
        createTrace("module3.no_mapping", "fallback", "当前字段未能映射到已支持的 semantic。"),
      ],
    };
  }
}

function buildResumeSemanticIndex(resumeDocument: ResumeDocument): ResumeSemanticIndex {
  const index: ResumeSemanticIndex = {};
  for (const semantic of SUPPORTED_SEMANTIC_LABELS) {
    index[semantic] = [];
  }

  let currentSectionSemantic: SemanticLabel | null = null;
  for (const block of resumeDocument.blocks) {
    const ruleMatch = matchSemanticByRule([block.text]);
    if (block.type === "heading" && ruleMatch.semantic) {
      currentSectionSemantic = ruleMatch.semantic;
      continue;
    }

    if (currentSectionSemantic && isSectionSemantic(currentSectionSemantic)) {
      index[currentSectionSemantic].push(block.block_id);
    }
  }

  if (resumeDocument.deterministic_fields.full_name) {
    index.name = findBlocksContainingValue(
      resumeDocument,
      resumeDocument.deterministic_fields.full_name,
    );
  }

  if (resumeDocument.deterministic_fields.email) {
    index.email = findBlocksContainingValue(resumeDocument, resumeDocument.deterministic_fields.email);
  }

  if (resumeDocument.deterministic_fields.phone) {
    index.phone = findBlocksContainingValue(resumeDocument, resumeDocument.deterministic_fields.phone);
  }

  return index;
}

function isSectionSemantic(semantic: SemanticLabel): boolean {
  return ["education", "projects", "experience", "skills"].includes(semantic);
}

function findBlocksContainingValue(
  resumeDocument: ResumeDocument,
  targetValue: string,
): string[] {
  const normalizedTarget = normalizeSpace(targetValue);
  return resumeDocument.blocks
    .filter((block) => normalizeSpace(block.text).includes(normalizedTarget))
    .map((block) => block.block_id);
}

async function classifyFieldSemanticWithLLM(
  aiClient: VolcengineResponsesClient,
  candidateTexts: string[],
): Promise<{
  semantic: SemanticLabel | null;
  confidence: number | null;
}> {
  const prompt = [
    "你是网申表单字段分类器。",
    `请只从以下 semantic 列表中选择一个：${SUPPORTED_SEMANTIC_LABELS.join(", ")}`,
    "如果无法判断，也只能返回 null。",
    "请严格输出 JSON，不要附加解释。",
    '输出格式：{"semantic":"name","confidence":0.95}',
    `待分类字段线索：${candidateTexts.join(" | ")}`,
  ].join("\n");

  const response = await aiClient.createTextResponse(prompt);
  const parsed = JSON.parse(collectJsonObjectText(response.text)) as {
    semantic?: string | null;
    confidence?: number | null;
  };

  const semantic = parsed.semantic ?? null;
  if (!semantic || !SUPPORTED_SEMANTIC_LABELS.includes(semantic as SemanticLabel)) {
    return {
      semantic: null,
      confidence: null,
    };
  }

  return {
    semantic: semantic as SemanticLabel,
    confidence:
      typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
        ? parsed.confidence
        : null,
  };
}

export function getSemanticRules(): Record<SemanticLabel, string[]> {
  return SEMANTIC_RULES;
}
