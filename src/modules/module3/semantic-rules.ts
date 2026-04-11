import type { SemanticLabel } from "../../core/types.js";
import { normalizeForMatching } from "../../core/text.js";

export const SEMANTIC_RULES: Record<SemanticLabel, string[]> = {
  name: ["姓名", "名字", "英文名", "name", "full name", "candidate name"],
  education: ["教育经历", "教育背景", "学历", "学校", "院校", "专业", "education"],
  projects: ["项目经历", "项目经验", "个人项目", "项目", "projects", "project"],
  experience: [
    "工作经历",
    "工作经验",
    "实习经历",
    "职业经历",
    "employment",
    "experience",
    "internship",
  ],
  skills: ["技能", "专业技能", "技术栈", "skill", "skills", "能力"],
  email: ["邮箱", "电子邮箱", "email", "e-mail", "mail"],
  phone: ["手机", "手机号", "联系电话", "电话", "mobile", "phone", "tel"],
};

export function matchSemanticByRule(texts: string[]): {
  semantic: SemanticLabel | null;
  matchedKeyword: string | null;
} {
  const normalizedTexts = texts.map((item) => normalizeForMatching(item));

  for (const [semantic, keywords] of Object.entries(SEMANTIC_RULES) as Array<
    [SemanticLabel, string[]]
  >) {
    for (const keyword of keywords) {
      const normalizedKeyword = normalizeForMatching(keyword);
      if (normalizedTexts.some((text) => text.includes(normalizedKeyword))) {
        return {
          semantic,
          matchedKeyword: keyword,
        };
      }
    }
  }

  return {
    semantic: null,
    matchedKeyword: null,
  };
}
