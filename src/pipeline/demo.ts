import { readFile } from "node:fs/promises";
import path from "node:path";

import { VolcengineResponsesClient } from "../ai/volcengine-responses-client.js";
import { loadAIConfig, maskSecret } from "../config/ai-config.js";
import type { WebFieldBlock } from "../core/types.js";
import { ResumeParser } from "../modules/module2/resume-parser.js";
import { FillValuePreparer } from "../modules/module4/fill-value-preparer.js";
import { SemanticMapper } from "../modules/module3/semantic-mapper.js";

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.resume || !args.fields) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const resumeParser = new ResumeParser();
  const resumeDocument = await resumeParser.parseFile(path.resolve(args.resume));
  const fieldBlocks = await loadFieldBlocks(path.resolve(args.fields));

  let aiClient: VolcengineResponsesClient | undefined;
  if (args.useAi) {
    const aiConfig = await loadAIConfig(args.configPath ? path.resolve(args.configPath) : undefined);
    console.log(
      `已加载 AI 配置：base_url=${aiConfig.base_url}, model=${aiConfig.model}, api_key=${maskSecret(
        aiConfig.api_key,
      )}`,
    );
    aiClient = new VolcengineResponsesClient(aiConfig);
  }

  const mapper = new SemanticMapper({ aiClient });
  const mappings = await mapper.mapFields(fieldBlocks, resumeDocument);

  const preparer = new FillValuePreparer({ aiClient });
  const actions = await preparer.prepareFillActions(mappings, resumeDocument, fieldBlocks);

  console.log(JSON.stringify({ resumeDocument, mappings, actions }, null, 2));
}

async function loadFieldBlocks(filePath: string): Promise<WebFieldBlock[]> {
  const content = await readFile(filePath, "utf-8");
  return JSON.parse(content) as WebFieldBlock[];
}

function parseArgs(rawArgs: string[]): {
  resume?: string;
  fields?: string;
  configPath?: string;
  useAi: boolean;
} {
  const result: {
    resume?: string;
    fields?: string;
    configPath?: string;
    useAi: boolean;
  } = {
    useAi: false,
  };

  for (let index = 0; index < rawArgs.length; index += 1) {
    const value = rawArgs[index];
    const nextValue = rawArgs[index + 1];

    if (value === "--resume") {
      result.resume = nextValue;
      index += 1;
      continue;
    }

    if (value === "--fields") {
      result.fields = nextValue;
      index += 1;
      continue;
    }

    if (value === "--config") {
      result.configPath = nextValue;
      index += 1;
      continue;
    }

    if (value === "--use-ai") {
      result.useAi = true;
    }
  }

  return result;
}

function printUsage(): void {
  console.log("用法：npm run demo -- --resume <简历文件> --fields <字段块 JSON> [--use-ai] [--config <配置文件>]");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
