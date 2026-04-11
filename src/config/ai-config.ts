import { readFile } from "node:fs/promises";
import path from "node:path";

export interface AIConfig {
  base_url: string;
  api_key: string;
  model: string;
}

const DEFAULT_CONFIG_PATH = path.resolve(process.cwd(), "config", "ai.config.json");

export async function loadAIConfig(configPath = DEFAULT_CONFIG_PATH): Promise<AIConfig> {
  const content = await readFile(configPath, "utf-8");
  const parsed = JSON.parse(content) as Partial<AIConfig>;

  if (!parsed.base_url || !parsed.api_key || !parsed.model) {
    throw new Error(
      `AI 配置文件缺少必要字段，要求包含 base_url / api_key / model：${configPath}`,
    );
  }

  return {
    base_url: parsed.base_url.replace(/\/+$/, ""),
    api_key: parsed.api_key,
    model: parsed.model,
  };
}

export function maskSecret(secret: string): string {
  if (secret.length <= 8) {
    return "****";
  }

  return `${secret.slice(0, 4)}****${secret.slice(-4)}`;
}
