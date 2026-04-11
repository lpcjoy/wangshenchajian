export const CORE_SEMANTIC_LABELS = [
  "name",
  "education",
  "projects",
  "experience",
  "skills",
] as const;

// 文档中的 semantic 初版聚焦以上五类；这里额外保留 email / phone，
// 是为了与模块2的确定性字段提取和模块4的 direct 场景对齐。
export const DETERMINISTIC_SEMANTIC_LABELS = ["email", "phone"] as const;

export const SUPPORTED_SEMANTIC_LABELS = [
  ...CORE_SEMANTIC_LABELS,
  ...DETERMINISTIC_SEMANTIC_LABELS,
] as const;

export type SemanticLabel = (typeof SUPPORTED_SEMANTIC_LABELS)[number];

export type RawPayload = Record<string, unknown>;

export interface TraceRecord {
  step: string;
  source: string;
  detail?: string;
  refs?: string[];
  timestamp: string;
}

export interface Traceable {
  raw_payload?: RawPayload;
  trace?: TraceRecord[];
}

export interface FieldOption {
  text: string;
  value: string | null;
  selected?: boolean;
}

export interface ElementLocator {
  css_selector?: string;
  xpath?: string;
  element_id?: string | null;
  element_name?: string | null;
}

export type WebControlType =
  | "single_line_text"
  | "multi_line_text"
  | "radio_group"
  | "checkbox_group"
  | "select"
  | "date"
  | "cascader"
  | "file_upload"
  | "rich_text"
  | "readonly_text"
  | "unknown";

export interface WebFieldBlock extends Traceable {
  field_id: string;
  label_text: string | null;
  control_type: WebControlType;
  current_value: string | string[] | null;
  placeholder_text: string | null;
  required: boolean | null;
  disabled: boolean | null;
  readonly: boolean | null;
  max_length: number | null;
  context_texts: string[];
  section_title: string | null;
  options: FieldOption[];
  locator: ElementLocator;
}

export type ResumeSourceType = "docx" | "pdf" | "text";

export type ResumeBlockType =
  | "heading"
  | "paragraph"
  | "list_item"
  | "table_row"
  | "plain_text";

export interface ResumeBlock extends Traceable {
  block_id: string;
  type: ResumeBlockType;
  text: string;
  order: number;
}

export interface DeterministicResumeFields {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  dates: string[];
}

export interface ResumeDocument extends Traceable {
  resume_id: string;
  source_type: ResumeSourceType;
  source_path: string;
  raw_text: string;
  blocks: ResumeBlock[];
  deterministic_fields: DeterministicResumeFields;
}

export type MappingSource = "rule" | "llm" | "manual" | "none";

export interface SemanticMapping extends Traceable {
  mapping_id: string;
  field_id: string;
  label_text: string | null;
  semantic: SemanticLabel | null;
  source_block_ids: string[];
  confidence: number | null;
  source: MappingSource;
  requires_confirmation: boolean;
}

export type FillMode = "direct" | "transform" | "generate";
export type OverwritePolicy = "fill_empty_only" | "overwrite_existing";

export interface FillConstraints {
  max_length?: number | null;
  required?: boolean | null;
}

export interface FillAction extends Traceable {
  action_id: string;
  field_id: string;
  mapping_id: string;
  semantic: SemanticLabel;
  fill_value: string;
  fill_mode: FillMode;
  overwrite_policy: OverwritePolicy;
  confidence: number | null;
  constraints?: FillConstraints;
}

export type ExecutionStatus =
  | "success"
  | "failed"
  | "skipped"
  | "manual_review";

export interface ExecutionResult extends Traceable {
  execution_id: string;
  action_id: string;
  field_id: string;
  status: ExecutionStatus;
  actual_value: string | string[] | null;
  error_message: string | null;
  requires_manual_intervention: boolean;
}
