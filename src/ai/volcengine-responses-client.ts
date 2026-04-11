import type { AIConfig } from "../config/ai-config.js";

export interface ResponseContentItem {
  type: "input_text" | "input_image";
  text?: string;
  image_url?: string;
}

export interface ResponseTextResult {
  text: string;
  raw_response: unknown;
}

export class VolcengineResponsesClient {
  constructor(
    private readonly config: AIConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async createTextResponse(prompt: string): Promise<ResponseTextResult> {
    return this.createResponse([
      {
        type: "input_text",
        text: prompt,
      },
    ]);
  }

  async createResponse(content: ResponseContentItem[]): Promise<ResponseTextResult> {
    const response = await this.fetchImpl(`${this.config.base_url}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.api_key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.model,
        input: [
          {
            role: "user",
            content,
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`火山引擎 responses 请求失败：${response.status} ${response.statusText}`);
    }

    const rawResponse = (await response.json()) as unknown;
    return {
      text: extractResponseText(rawResponse),
      raw_response: rawResponse,
    };
  }
}

function extractResponseText(rawResponse: unknown): string {
  if (!rawResponse || typeof rawResponse !== "object") {
    throw new Error("火山引擎 responses 返回内容为空或格式异常。");
  }

  const response = rawResponse as Record<string, unknown>;

  if (typeof response.output_text === "string" && response.output_text.trim()) {
    return response.output_text;
  }

  const output = response.output;
  if (Array.isArray(output)) {
    const chunks: string[] = [];

    for (const item of output) {
      if (!item || typeof item !== "object") {
        continue;
      }

      const outputItem = item as Record<string, unknown>;
      if (typeof outputItem.text === "string" && outputItem.text.trim()) {
        chunks.push(outputItem.text.trim());
      }

      if (Array.isArray(outputItem.content)) {
        for (const content of outputItem.content) {
          if (!content || typeof content !== "object") {
            continue;
          }

          const contentItem = content as Record<string, unknown>;
          if (typeof contentItem.text === "string" && contentItem.text.trim()) {
            chunks.push(contentItem.text.trim());
          }
        }
      }
    }

    if (chunks.length > 0) {
      return chunks.join("\n");
    }
  }

  throw new Error("未能从火山引擎 responses 返回中提取文本内容。");
}
