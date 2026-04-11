import { VolcengineResponsesClient } from "../../ai/volcengine-responses-client.js";
import { createId } from "../../core/id.js";
import { collectJsonObjectText, normalizeSpace } from "../../core/text.js";
import { createTrace } from "../../core/trace.js";
import type {
  FillAction,
  FillMode,
  OverwritePolicy,
  ResumeDocument,
  ResumeBlock,
  SemanticMapping,
  WebFieldBlock,
} from "../../core/types.js";

export interface FillValuePreparerOptions {
  aiClient?: VolcengineResponsesClient;
  overwritePolicy?: OverwritePolicy;
}

export class FillValuePreparer {
  constructor(private readonly options: FillValuePreparerOptions = {}) {}

  async prepareFillActions(
    mappings: SemanticMapping[],
    resumeDocument: ResumeDocument,
    fieldBlocks: WebFieldBlock[],
  ): Promise<FillAction[]> {
    const overwritePolicy = this.options.overwritePolicy ?? "fill_empty_only";
    const fieldMap = new Map(fieldBlocks.map((item) => [item.field_id, item]));
    const blockMap = new Map(resumeDocument.blocks.map((item) => [item.block_id, item]));
    const actions: FillAction[] = [];

    for (const mapping of mappings) {
      if (!mapping.semantic) {
        continue;
      }

      const fieldBlock = fieldMap.get(mapping.field_id);
      if (!fieldBlock || fieldBlock.disabled || fieldBlock.readonly) {
        continue;
      }

      const preparedValue = await this.prepareSingleValue(mapping, resumeDocument, blockMap, fieldBlock);
      if (!preparedValue) {
        continue;
      }

      const finalValue = applyFieldConstraints(preparedValue.value, fieldBlock.max_length);
      if (!finalValue) {
        continue;
      }

      actions.push({
        action_id: createId("action"),
        field_id: mapping.field_id,
        mapping_id: mapping.mapping_id,
        semantic: mapping.semantic,
        fill_value: finalValue,
        fill_mode: preparedValue.mode,
        overwrite_policy: overwritePolicy,
        confidence: mapping.confidence,
        constraints: {
          max_length: fieldBlock.max_length,
          required: fieldBlock.required,
        },
        trace: [
          createTrace(
            "module4.prepare_fill",
            preparedValue.mode,
            `已生成字段 ${mapping.field_id} 的填充值。`,
            mapping.source_block_ids,
          ),
        ],
      });
    }

    return actions;
  }

  private async prepareSingleValue(
    mapping: SemanticMapping,
    resumeDocument: ResumeDocument,
    blockMap: Map<string, ResumeBlock>,
    fieldBlock: WebFieldBlock,
  ): Promise<{ value: string; mode: FillMode } | null> {
    if (mapping.semantic === "name" && resumeDocument.deterministic_fields.full_name) {
      return {
        value: resumeDocument.deterministic_fields.full_name,
        mode: "direct",
      };
    }

    if (mapping.semantic === "email" && resumeDocument.deterministic_fields.email) {
      return {
        value: resumeDocument.deterministic_fields.email,
        mode: "direct",
      };
    }

    if (mapping.semantic === "phone" && resumeDocument.deterministic_fields.phone) {
      return {
        value: resumeDocument.deterministic_fields.phone,
        mode: "direct",
      };
    }

    const sourceBlocks = mapping.source_block_ids
      .map((blockId) => blockMap.get(blockId))
      .filter((item): item is ResumeBlock => Boolean(item));

    if (sourceBlocks.length > 0) {
      return {
        value: transformBlocksToFieldValue(sourceBlocks, fieldBlock.control_type),
        mode: "transform",
      };
    }

    if (shouldUseLightGeneration(fieldBlock) && this.options.aiClient) {
      const generated = await generateLightAnswer(this.options.aiClient, mapping, resumeDocument, fieldBlock);
      if (generated) {
        return {
          value: generated,
          mode: "generate",
        };
      }
    }

    return null;
  }
}

function transformBlocksToFieldValue(blocks: ResumeBlock[], controlType: WebFieldBlock["control_type"]): string {
  const texts = blocks.map((block) => normalizeSpace(block.text)).filter(Boolean);
  if (controlType === "single_line_text" || controlType === "select") {
    return texts.join(" / ");
  }

  return texts.join("\n\n");
}

function applyFieldConstraints(value: string, maxLength: number | null): string {
  const normalized = value.trim();
  if (!normalized) {
    return "";
  }

  if (!maxLength || maxLength <= 0) {
    return normalized;
  }

  return normalized.slice(0, maxLength);
}

function shouldUseLightGeneration(fieldBlock: WebFieldBlock): boolean {
  const combinedText = [fieldBlock.label_text, ...fieldBlock.context_texts].join(" ");
  return /自我介绍|个人评价|优势|亮点|为什么|why|motivation|介绍你自己/i.test(combinedText);
}

async function generateLightAnswer(
  aiClient: VolcengineResponsesClient,
  mapping: SemanticMapping,
  resumeDocument: ResumeDocument,
  fieldBlock: WebFieldBlock,
): Promise<string | null> {
  const prompt = [
    "你正在为网申表单生成轻度改写后的填写内容。",
    "只能基于下面提供的简历事实，不允许虚构、不允许补充没有依据的信息。",
    "请直接输出 JSON，不要附加解释。",
    '输出格式：{"answer":"..."}',
    `字段标签：${fieldBlock.label_text ?? "未提供"}`,
    `字段上下文：${fieldBlock.context_texts.join(" | ") || "无"}`,
    `目标 semantic：${mapping.semantic}`,
    `简历事实：${resumeDocument.raw_text.slice(0, 4000)}`,
  ].join("\n");

  const response = await aiClient.createTextResponse(prompt);
  const parsed = JSON.parse(collectJsonObjectText(response.text)) as { answer?: string };
  return parsed.answer?.trim() ?? null;
}
