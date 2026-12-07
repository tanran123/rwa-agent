/**
 * 数据映射目标字段契约校验。
 *
 * 规则文档里的字段分为：
 * - source = column / prepared：需要产品字段映射
 * - source = calc：由规则引擎派生，不允许人工映射
 * - group = RULE_OUTPUT：规则输出，不允许人工映射
 * - source = external：外部输入，不进入产品字段映射
 */

function walkRuleFields(nodes, out) {
  (nodes || []).forEach((node) => {
    if (!node || typeof node !== "object") return;
    (node.fields || []).forEach((name) => { if (name) out.add(String(name)); });
    walkRuleFields(node.children, out);
    if (node.otherwise) walkRuleFields([node.otherwise], out);
  });
}

export function fieldIndex(docs) {
  const map = new Map();
  const add = (name, source, group) => {
    const key = String(name || "");
    if (!key) return;
    const next = { source: String(source || "column"), group: String(group || "") };
    const current = map.get(key);
    if (!current) {
      map.set(key, next);
      return;
    }
    // 同一字段在分类/权重里定义不一致时，取更严格的语义。
    if (next.source === "calc" || next.source === "external") current.source = next.source;
    if (next.group === "RULE_OUTPUT") current.group = next.group;
  };
  (docs || []).forEach((doc) => {
    (doc && doc.fields || []).forEach((field) => {
      if (field && field.name) add(field.name, field.source, field.group);
    });
    const referenced = new Set();
    walkRuleFields(doc && doc.rules, referenced);
    referenced.forEach((name) => {
      if (!map.has(name)) add(name, "column", "");
    });
  });
  return map;
}

export function mappingTargetIssues(mappingBody, docs = []) {
  const fields = fieldIndex(docs);
  const issues = [];
  (mappingBody && mappingBody.mappings || []).forEach((mapping, index) => {
    if (!mapping || !mapping.target_field) return;
    const target = String(mapping.target_field);
    const field = fields.get(target);
    if (!field) {
      issues.push({
        code: "MAPPING_TARGET_NOT_FOUND",
        index,
        target,
        message: "mappings[" + index + "].target_field：目标字段 " + target + " 不在当前分类或权重规则文档中"
      });
      return;
    }
    if (field.source === "calc") {
      issues.push({
        code: "MAPPING_TARGET_IS_CALC",
        index,
        target,
        message: "mappings[" + index + "].target_field：目标字段 " + target + " 是派生字段（source=calc），不能建立产品字段映射"
      });
    } else if (field.group === "RULE_OUTPUT") {
      issues.push({
        code: "MAPPING_TARGET_IS_RULE_OUTPUT",
        index,
        target,
        message: "mappings[" + index + "].target_field：目标字段 " + target + " 是规则输出字段，不能建立产品字段映射"
      });
    } else if (field.source === "external") {
      issues.push({
        code: "MAPPING_TARGET_IS_EXTERNAL",
        index,
        target,
        message: "mappings[" + index + "].target_field：目标字段 " + target + " 是外部输入字段，不能建立产品字段映射"
      });
    }
  });
  return issues;
}

export function mappingTargetErrors(mappingBody, docs = []) {
  return mappingTargetIssues(mappingBody, docs).map((item) => item.message);
}
