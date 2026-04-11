import { createId } from "../../core/id.js";
import { createTrace } from "../../core/trace.js";
import type { ExecutionResult, FillAction, WebFieldBlock } from "../../core/types.js";

export async function executeFillActions(
  actions: FillAction[],
  fieldBlocks: WebFieldBlock[],
  root: ParentNode = document,
): Promise<ExecutionResult[]> {
  const fieldMap = new Map(fieldBlocks.map((item) => [item.field_id, item]));
  const results: ExecutionResult[] = [];

  for (const action of actions) {
    const fieldBlock = fieldMap.get(action.field_id);
    if (!fieldBlock) {
      results.push(buildExecutionResult(action, "failed", null, "未找到对应字段块。", true));
      continue;
    }

    if (
      action.overwrite_policy === "fill_empty_only" &&
      fieldBlock.current_value &&
      `${fieldBlock.current_value}`.trim() !== ""
    ) {
      results.push(buildExecutionResult(action, "skipped", fieldBlock.current_value, null, false));
      continue;
    }

    const element = locateFieldElement(fieldBlock, root);
    if (!element) {
      results.push(buildExecutionResult(action, "failed", null, "无法根据 locator 定位到页面控件。", true));
      continue;
    }

    try {
      await fillElement(element, fieldBlock.control_type, action.fill_value, root);
      const actualValue = readElementValue(element, fieldBlock.control_type, root);
      const success = verifyWriteResult(actualValue, action.fill_value);
      results.push(
        buildExecutionResult(
          action,
          success ? "success" : "manual_review",
          actualValue,
          success ? null : "写入后校验未完全通过。",
          !success,
        ),
      );
    } catch (error) {
      results.push(
        buildExecutionResult(
          action,
          "failed",
          null,
          error instanceof Error ? error.message : "执行填写时发生未知异常。",
          true,
        ),
      );
    }
  }

  return results;
}

function locateFieldElement(fieldBlock: WebFieldBlock, root: ParentNode): Element | null {
  if (fieldBlock.locator.element_id) {
    const byId = root.querySelector?.(`#${cssEscapeValue(fieldBlock.locator.element_id)}`) ?? null;
    if (byId) {
      return byId;
    }
  }

  if (fieldBlock.locator.css_selector) {
    const byCss = root.querySelector?.(fieldBlock.locator.css_selector) ?? null;
    if (byCss) {
      return byCss;
    }
  }

  const ownerDocument = root instanceof Document ? root : root.ownerDocument;
  if (fieldBlock.locator.xpath && ownerDocument) {
    const xpathResult = ownerDocument.evaluate(
      fieldBlock.locator.xpath,
      ownerDocument,
      null,
      XPathResult.FIRST_ORDERED_NODE_TYPE,
      null,
    );

    if (xpathResult.singleNodeValue instanceof Element) {
      return xpathResult.singleNodeValue;
    }
  }

  return null;
}

async function fillElement(
  element: Element,
  controlType: WebFieldBlock["control_type"],
  fillValue: string,
  root: ParentNode,
): Promise<void> {
  if (
    controlType === "single_line_text" ||
    controlType === "multi_line_text" ||
    controlType === "date" ||
    controlType === "rich_text"
  ) {
    setTextLikeValue(element, fillValue);
    dispatchValueEvents(element);
    return;
  }

  if (controlType === "select" && element instanceof HTMLSelectElement) {
    const matchedOption =
      Array.from(element.options).find((option) => option.value === fillValue) ??
      Array.from(element.options).find((option) => option.text.trim() === fillValue.trim());

    if (!matchedOption) {
      throw new Error(`下拉框中未找到目标选项：${fillValue}`);
    }

    element.value = matchedOption.value;
    dispatchValueEvents(element);
    return;
  }

  if ((controlType === "radio_group" || controlType === "checkbox_group") && element instanceof HTMLInputElement) {
    const scope = element.form ?? root;
    const selector = `input[type="${element.type}"][name="${cssEscapeValue(element.name)}"]`;
    const candidates = Array.from(scope.querySelectorAll?.(selector) ?? []).filter(
      (item): item is HTMLInputElement => item instanceof HTMLInputElement,
    );

    const target =
      candidates.find((item) => item.value === fillValue) ??
      candidates.find((item) => resolveElementLabel(item, root) === fillValue);

    if (!target) {
      throw new Error(`未找到可选项：${fillValue}`);
    }

    if (!target.checked) {
      target.click();
      dispatchValueEvents(target);
    }
    return;
  }

  throw new Error(`当前控件类型暂未支持自动填写：${controlType}`);
}

function setTextLikeValue(element: Element, fillValue: string): void {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const prototype =
      element instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : HTMLTextAreaElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    descriptor?.set?.call(element, fillValue);
    element.value = fillValue;
    return;
  }

  if (element instanceof HTMLElement && element.isContentEditable) {
    element.textContent = fillValue;
    return;
  }

  throw new Error("目标元素不是可写文本控件。");
}

function dispatchValueEvents(element: Element): void {
  const target = element as HTMLElement;
  target.dispatchEvent(new Event("input", { bubbles: true }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
  target.dispatchEvent(new Event("blur", { bubbles: true }));
}

function readElementValue(
  element: Element,
  controlType: WebFieldBlock["control_type"],
  root: ParentNode,
): string | string[] | null {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if ((controlType === "radio_group" || controlType === "checkbox_group") && element.name) {
      const scope = element.form ?? root;
      const selector = `input[type="${element.type}"][name="${cssEscapeValue(element.name)}"]`;
      const checkedValues = Array.from(scope.querySelectorAll?.(selector) ?? [])
        .filter((item): item is HTMLInputElement => item instanceof HTMLInputElement && item.checked)
        .map((item) => item.value);

      return controlType === "radio_group" ? checkedValues[0] ?? null : checkedValues;
    }

    return element.value || null;
  }

  if (element instanceof HTMLSelectElement) {
    return element.value || null;
  }

  if (element instanceof HTMLElement && element.isContentEditable) {
    return element.textContent?.trim() ?? null;
  }

  return null;
}

function verifyWriteResult(actualValue: string | string[] | null, expectedValue: string): boolean {
  if (Array.isArray(actualValue)) {
    return actualValue.includes(expectedValue);
  }

  return (actualValue ?? "").trim() === expectedValue.trim();
}

function resolveElementLabel(element: HTMLInputElement, root: ParentNode): string | null {
  if (element.id) {
    return root.querySelector?.(`label[for="${cssEscapeValue(element.id)}"]`)?.textContent?.trim() ?? null;
  }

  return element.closest("label")?.textContent?.trim() ?? null;
}

function buildExecutionResult(
  action: FillAction,
  status: ExecutionResult["status"],
  actualValue: string | string[] | null,
  errorMessage: string | null,
  requiresManualIntervention: boolean,
): ExecutionResult {
  return {
    execution_id: createId("execution"),
    action_id: action.action_id,
    field_id: action.field_id,
    status,
    actual_value: actualValue,
    error_message: errorMessage,
    requires_manual_intervention: requiresManualIntervention,
    trace: [
      createTrace(
        "module5.execute_fill",
        status,
        errorMessage ?? `字段 ${action.field_id} 执行完成。`,
      ),
    ],
  };
}

function cssEscapeValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }

  return value.replace(/([^\w-])/g, "\\$1");
}
