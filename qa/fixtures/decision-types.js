/** 决策类型镜像：供 E2E 夹具使用，并由 pytests 与本 JSON 做一致性校验。 */

import fs from "node:fs";

const raw = JSON.parse(fs.readFileSync(new URL("./decision-types.json", import.meta.url), "utf8"));

export const DECISION_TYPES = raw.decisionTypes;
export const MAPPING_TYPES = raw.mappingTypes;

/** 夹具自检：任何注入的决策类型/映射类型都必须合法。 */
export function assertLegalDecision(decision) {
  const type = String((decision && decision.decisionType) || "");
  if (!DECISION_TYPES.includes(type)) {
    throw new Error(
      "非法 decisionType: " + type + "；合法值：" + DECISION_TYPES.join(", ")
    );
  }
  const mappingType = decision && decision.mapping && decision.mapping.mappingType;
  if (mappingType && !MAPPING_TYPES.includes(String(mappingType))) {
    throw new Error(
      "非法 mappingType: " + mappingType + "；合法值：" + MAPPING_TYPES.join(", ")
    );
  }
}
