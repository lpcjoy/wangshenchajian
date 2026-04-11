import { createId } from "../../core/id.js";
import { normalizeSpace, uniqueNonEmptyStrings } from "../../core/text.js";
import { createTrace } from "../../core/trace.js";
import type { FieldOption, WebControlType, WebFieldBlock } from "../../core/types.js";

const CONTROL_SELECTOR = [
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"])',
  "textarea",
  "select",
  '[role="combobox"]',
  '[role="textbox"]',
  '[contenteditable="true"]',
].join(", ");

export function detectPrimaryFormScope(root: ParentNode = document): Element | null {
  const controls = Array.from(root.querySelectorAll?.(CONTROL_SELECTOR) ?? []);
  if (controls.length === 0) {
    return null;
  }

  const candidateMap = new Map<Element, number>();
  for (const control of controls) {
    for (const ancestor of collectAncestors(control, root, 6)) {
      candidateMap.set(ancestor, scoreCandidateContainer(ancestor));
    }
  }

  return [...candidateMap.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
}

export function extractWebFieldBlocks(scope: ParentNode): WebFieldBlock[] {
  const controls = Array.from(scope.querySelectorAll?.(CONTROL_SELECTOR) ?? []);
  const blocks = new Map<string, WebFieldBlock>();

  for (const control of controls) {
    const container = findFieldContainer(control, scope);
    const controlType = inferControlType(control);
    const groupKey = buildGroupKey(container, control, controlType);
    if (blocks.has(groupKey)) {
      continue;
    }

    const options = extractOptions(control, container, controlType, scope);
    const currentValue = extractCurrentValue(control, controlType);
    const labelText = resolveLabelText(control, container, scope);

    blocks.set(groupKey, {
      field_id: createId("field"),
      label_text: labelText,
      control_type: controlType,
      current_value: currentValue,
      placeholder_text: getAttribute(control, "placeholder"),
      required: resolveRequired(control, container),
      disabled: resolveBooleanLike(control, "disabled"),
      readonly: resolveBooleanLike(control, "readonly"),
      max_length: resolveMaxLength(control),
      context_texts: extractContextTexts(container, labelText),
      section_title: resolveSectionTitle(container),
      options,
      locator: buildLocator(control),
      raw_payload: {
        tag_name: control.tagName.toLowerCase(),
        input_type: control instanceof HTMLInputElement ? control.type : null,
      },
      trace: [
        createTrace(
          "module1.extract_field_block",
          "dom",
          `已提取字段块，控件类型=${controlType}。`,
        ),
      ],
    });
  }

  return [...blocks.values()];
}

export function summarizeSelectedFieldBlocks(blocks: WebFieldBlock[]): {
  total_fields: number;
  empty_fields: number;
  filled_fields: number;
} {
  const emptyFields = blocks.filter((block) => {
    if (Array.isArray(block.current_value)) {
      return block.current_value.length === 0;
    }

    return !block.current_value;
  }).length;

  return {
    total_fields: blocks.length,
    empty_fields: emptyFields,
    filled_fields: blocks.length - emptyFields,
  };
}

function scoreCandidateContainer(element: Element): number {
  const controlCount = element.querySelectorAll(CONTROL_SELECTOR).length;
  const labelCount = element.querySelectorAll("label").length;
  const requiredCount = element.querySelectorAll('[required], [aria-required="true"], .required').length;
  const buttonCount = element.querySelectorAll('button, input[type="submit"]').length;
  return controlCount * 3 + labelCount * 2 + requiredCount * 2 + buttonCount;
}

function collectAncestors(node: Element, boundary: ParentNode, maxDepth: number): Element[] {
  const ancestors: Element[] = [];
  let current: Element | null = node;
  let depth = 0;

  while (current && depth <= maxDepth) {
    ancestors.push(current);
    if (current.parentElement === null || current.parentElement === boundary) {
      break;
    }
    current = current.parentElement;
    depth += 1;
  }

  return ancestors;
}

function findFieldContainer(control: Element, scope: ParentNode): Element {
  const candidates = collectAncestors(control, scope, 5);
  let bestCandidate = control;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const score = scoreFieldContainer(candidate, control);
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  return bestCandidate;
}

function scoreFieldContainer(candidate: Element, control: Element): number {
  const ownControls = candidate.querySelectorAll(CONTROL_SELECTOR).length;
  const labelCount = candidate.querySelectorAll("label").length;
  const textLength = normalizeSpace(candidate.textContent ?? "").length;
  const containsControl = candidate.contains(control) ? 5 : 0;
  const compactnessPenalty = ownControls > 4 ? ownControls * 2 : 0;
  const textPenalty = textLength > 240 ? 3 : 0;
  return containsControl + labelCount * 3 - compactnessPenalty - textPenalty;
}

function buildGroupKey(container: Element, control: Element, controlType: WebControlType): string {
  if (
    (controlType === "radio_group" || controlType === "checkbox_group") &&
    control instanceof HTMLInputElement
  ) {
    return `${buildCssPath(container)}::${controlType}::${control.name || control.id || "group"}`;
  }

  return `${buildCssPath(container)}::${control.tagName.toLowerCase()}`;
}

function inferControlType(control: Element): WebControlType {
  if (control instanceof HTMLTextAreaElement) {
    return "multi_line_text";
  }

  if (control instanceof HTMLSelectElement) {
    return "select";
  }

  if (control instanceof HTMLInputElement) {
    if (control.type === "radio") {
      return "radio_group";
    }

    if (control.type === "checkbox") {
      return "checkbox_group";
    }

    if (control.type === "date" || control.type === "datetime-local") {
      return "date";
    }

    if (control.type === "file") {
      return "file_upload";
    }

    if (control.readOnly) {
      return "readonly_text";
    }

    return "single_line_text";
  }

  if (control instanceof HTMLElement && control.isContentEditable) {
    return "rich_text";
  }

  return "unknown";
}

function extractOptions(
  control: Element,
  container: Element,
  controlType: WebControlType,
  scope: ParentNode,
): FieldOption[] {
  if (controlType === "select" && control instanceof HTMLSelectElement) {
    return Array.from(control.options).map((option) => ({
      text: normalizeSpace(option.textContent ?? option.label ?? ""),
      value: option.value || null,
      selected: option.selected,
    }));
  }

  if (
    (controlType === "radio_group" || controlType === "checkbox_group") &&
    control instanceof HTMLInputElement
  ) {
    const selector = `input[type="${control.type}"][name="${cssEscapeValue(control.name)}"]`;
    const source = control.name ? scope : container;
    const groupItems = Array.from(source.querySelectorAll?.(selector) ?? []).filter(
      (item): item is HTMLInputElement => item instanceof HTMLInputElement,
    );

    return groupItems.map((item) => ({
      text: resolveLabelText(item, container, scope) ?? item.value ?? "",
      value: item.value || null,
      selected: item.checked,
    }));
  }

  return [];
}

function extractCurrentValue(
  control: Element,
  controlType: WebControlType,
): string | string[] | null {
  if (controlType === "radio_group" || controlType === "checkbox_group") {
    if (!(control instanceof HTMLInputElement)) {
      return null;
    }

    const owner = control.form ?? control.closest("form") ?? control.parentElement;
    const selector = `input[type="${control.type}"][name="${cssEscapeValue(control.name)}"]`;
    const groupItems = owner ? Array.from(owner.querySelectorAll(selector)) : [control];

    const checkedValues = groupItems
      .filter((item): item is HTMLInputElement => item instanceof HTMLInputElement && item.checked)
      .map((item) => item.value);

    return controlType === "radio_group" ? checkedValues[0] ?? null : checkedValues;
  }

  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    return control.value || null;
  }

  if (control instanceof HTMLSelectElement) {
    return control.value || null;
  }

  if (control instanceof HTMLElement && control.isContentEditable) {
    return normalizeSpace(control.textContent ?? "") || null;
  }

  return null;
}

function resolveLabelText(control: Element, container: Element, scope: ParentNode): string | null {
  const candidates: Array<string | null | undefined> = [];

  if (control instanceof HTMLInputElement && control.id) {
    const label = scope.querySelector?.(`label[for="${cssEscapeValue(control.id)}"]`) ?? null;
    candidates.push(label?.textContent);
  }

  candidates.push(control.closest("label")?.textContent);
  candidates.push(getAttribute(control, "aria-label"));
  candidates.push(getAttribute(control, "title"));
  candidates.push(getAttribute(control, "placeholder"));
  candidates.push(container.querySelector("label, legend")?.textContent);

  const firstTextNode = Array.from(container.childNodes)
    .find((node) => node.nodeType === Node.TEXT_NODE && normalizeSpace(node.textContent ?? "").length > 0)
    ?.textContent;
  candidates.push(firstTextNode);

  return uniqueNonEmptyStrings(candidates)[0] ?? null;
}

function extractContextTexts(container: Element, labelText: string | null): string[] {
  const helperCandidates = Array.from(container.querySelectorAll("small, .help, .hint, .tips, [data-help]"))
    .map((item) => item.textContent ?? "")
    .concat(
      Array.from(container.querySelectorAll("span, p"))
        .map((item) => item.textContent ?? "")
        .slice(0, 4),
    );

  return uniqueNonEmptyStrings(helperCandidates).filter((item) => item !== labelText);
}

function resolveSectionTitle(container: Element): string | null {
  const heading = container.closest("section, fieldset, form, div")?.querySelector("h1, h2, h3, h4, legend");
  return normalizeSpace(heading?.textContent ?? "") || null;
}

function buildLocator(control: Element): WebFieldBlock["locator"] {
  const elementId = getAttribute(control, "id");
  const elementName = getAttribute(control, "name");

  return {
    css_selector: buildCssPath(control),
    xpath: buildXPath(control),
    element_id: elementId,
    element_name: elementName,
  };
}

function buildCssPath(element: Element): string {
  if (element.id) {
    return `#${cssEscapeValue(element.id)}`;
  }

  const segments: string[] = [];
  let current: Element | null = element;

  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let segment = current.tagName.toLowerCase();
    if (current.classList.length > 0) {
      segment += `.${Array.from(current.classList).slice(0, 2).map(cssEscapeValue).join(".")}`;
    }

    if (current.parentElement) {
      const siblings = Array.from(current.parentElement.children).filter(
        (item) => item.tagName === current?.tagName,
      );
      if (siblings.length > 1) {
        segment += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
    }

    segments.unshift(segment);
    if (current.parentElement?.tagName.toLowerCase() === "html") {
      break;
    }
    current = current.parentElement;
  }

  return segments.join(" > ");
}

function buildXPath(element: Element): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current) {
    const tagName = current.tagName.toLowerCase();
    const siblings = current.parentElement
      ? Array.from(current.parentElement.children).filter((item) => item.tagName === current?.tagName)
      : [];
    const position = siblings.length > 1 ? `[${siblings.indexOf(current) + 1}]` : "";
    segments.unshift(`${tagName}${position}`);
    current = current.parentElement;
  }

  return `/${segments.join("/")}`;
}

function resolveBooleanLike(control: Element, attributeName: string): boolean | null {
  if (
    control instanceof HTMLInputElement ||
    control instanceof HTMLTextAreaElement ||
    control instanceof HTMLSelectElement
  ) {
    if (attributeName === "disabled") {
      return control.disabled;
    }

    if (attributeName === "readonly" && "readOnly" in control) {
      return Boolean((control as HTMLInputElement | HTMLTextAreaElement).readOnly);
    }
  }

  return control.hasAttribute(attributeName) ? true : null;
}

function resolveRequired(control: Element, container: Element): boolean | null {
  if (
    control instanceof HTMLInputElement ||
    control instanceof HTMLTextAreaElement ||
    control instanceof HTMLSelectElement
  ) {
    return control.required || control.getAttribute("aria-required") === "true";
  }

  return container.textContent?.includes("*") ?? null;
}

function resolveMaxLength(control: Element): number | null {
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    return control.maxLength > 0 ? control.maxLength : null;
  }

  const raw = control.getAttribute("maxlength");
  if (!raw) {
    return null;
  }

  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getAttribute(element: Element, name: string): string | null {
  const value = element.getAttribute(name);
  if (!value) {
    return null;
  }

  const normalized = normalizeSpace(value);
  return normalized || null;
}

function cssEscapeValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }

  return value.replace(/([^\w-])/g, "\\$1");
}
