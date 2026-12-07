import { query } from "./db.js";

function json(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value;
}

async function docsFor(version, kind) {
  // 先按元数据排序，再按 id 取 body。风险权重 V4 的 body 很大，
  // 直接把 body 放进 ORDER BY 会触发 MySQL ER_OUT_OF_SORTMEMORY。
  const rows = await query(
    "SELECT id, name, doc_version FROM rule_document WHERE rule_version = ? AND kind = ? ORDER BY name",
    [version, kind]
  );
  if (!rows.length) return [];
  const bodyRows = await query(
    "SELECT id, body FROM rule_document WHERE id IN (?)",
    [rows.map((row) => row.id)]
  );
  const bodies = new Map(bodyRows.map((row) => [row.id, row.body]));
  return rows.map((row) => ({ ...row, body: bodies.get(row.id) }));
}

function classLabels(doc) {
  const map = {};
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    const result = node.result || {};
    if (result.exposure_class && result.label) map[result.exposure_class] = result.label;
    (node.children || []).forEach(walk);
    if (node.otherwise) walk(node.otherwise);
  };
  (doc.rules || []).forEach(walk);
  if (doc.otherwise) walk(doc.otherwise);
  return map;
}

function conditionClassValues(condition, out) {
  if (!condition || typeof condition !== "object") return;
  if (condition.field === "exposure_class") {
    if (condition.op === "eq" && condition.match != null) out.add(String(condition.match));
    if (condition.op === "in" && Array.isArray(condition.match)) condition.match.forEach((item) => out.add(String(item)));
  }
  (condition.all || []).forEach((item) => conditionClassValues(item, out));
  (condition.any || []).forEach((item) => conditionClassValues(item, out));
  if (condition.not) conditionClassValues(condition.not, out);
}

/**
 * 分类规则的暴露类型在 result.exposure_class 上，权重规则在 when 上。
 * 只看 when 会把「现金」这类分类规则当成所有暴露类型都适用；
 * 分组节点（如 CLS600 银行类）没有自己的 result，就用子节点实际产出的类型。
 */
function descendantClasses(nodes) {
  const out = new Set();
  (nodes || []).forEach((node) => {
    if (!node || typeof node !== "object") return;
    if (node.result && node.result.exposure_class) out.add(String(node.result.exposure_class));
    descendantClasses(node.children).forEach((code) => out.add(code));
    if (node.otherwise) descendantClasses([node.otherwise]).forEach((code) => out.add(code));
  });
  return out;
}

function nodeClasses(node, inherited) {
  const own = new Set();
  conditionClassValues(node && node.when, own);
  const produced = node && node.result && node.result.exposure_class;
  if (produced) own.add(String(produced));
  if (own.size) return own;
  const descendants = descendantClasses(node && node.children);
  if (node && node.otherwise) descendantClasses([node.otherwise]).forEach((code) => descendants.add(code));
  if (descendants.size) return descendants;
  return inherited;
}

function conditionFields(condition, out) {
  if (!condition || typeof condition !== "object") return;
  if (typeof condition.field === "string" && condition.field) out.add(condition.field);
  (condition.all || []).forEach((item) => conditionFields(item, out));
  (condition.any || []).forEach((item) => conditionFields(item, out));
  if (condition.not) conditionFields(condition.not, out);
}

function inputRefs(value, out) {
  if (value == null) return;
  if (typeof value === "string") {
    const match = value.match(/^\$input\.([A-Za-z][A-Za-z0-9_]*)$/);
    if (match) out.add(match[1]);
    return;
  }
  if (Array.isArray(value)) { value.forEach((item) => inputRefs(item, out)); return; }
  if (typeof value === "object") Object.values(value).forEach((item) => inputRefs(item, out));
}

function scopedFieldNames(docs, selected) {
  const found = new Set();
  const walk = (nodes, inherited) => {
    (nodes || []).forEach((node) => {
      if (!node || typeof node !== "object") return;
      const classes = nodeClasses(node, inherited);
      const inScope = !classes.size || Array.from(classes).some((code) => selected.has(code));
      if (inScope) {
        (node.fields || []).forEach((name) => { if (name) found.add(name); });
        conditionFields(node.when, found);
        inputRefs(node.result, found);
        inputRefs(node.parameter_lookup, found);
        inputRefs(node.adjustments, found);
      }
      walk(node.children, classes);
      if (node.otherwise) walk([node.otherwise], classes);
    });
  };
  docs.forEach((doc) => walk(doc.rules || [], new Set()));
  return includeDerivationInputs(docs, found);
}

function fieldDefinitions(docs) {
  const map = new Map();
  docs.forEach((doc) => {
    (doc.fields || []).forEach((field) => {
      if (field && field.name && !map.has(field.name)) map.set(field.name, field);
    });
  });
  return map;
}

/**
 * 派生字段只在规则条件里出现，它的输入字段（如 ecai_code）不会被规则直接引用。
 * 按 derivation 递归把输入字段并入分组范围，否则这些原始字段永远没有机会建映射。
 */
function includeDerivationInputs(docs, found) {
  const defs = fieldDefinitions(docs);
  const queue = Array.from(found);
  while (queue.length) {
    const field = defs.get(queue.shift());
    if (!field || !field.derivation) continue;
    derivationInputs(field.derivation).forEach((input) => {
      if (!input || found.has(input)) return;
      found.add(input);
      queue.push(input);
    });
  }
  return found;
}

function clip(value, limit) {
  const text = String(value == null ? "" : value).trim();
  return text.length > limit ? text.slice(0, limit) : text;
}

const OP_LABELS = {
  eq: "=", neq: "≠", ne: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤",
  in: "属于", not_in: "不属于", contains: "包含", starts_with: "以…开头",
  ends_with: "以…结尾", exists: "有值", not_exists: "无值",
  is_null: "为空", not_null: "不为空"
};

/** 把规则节点的 when 结构压成一句可读条件，供字段画像展示。 */
function conditionText(condition) {
  if (!condition || typeof condition !== "object") return "";
  const parts = [];
  if (Array.isArray(condition.all) && condition.all.length) {
    const text = condition.all.map(conditionText).filter(Boolean).join(" 且 ");
    if (text) parts.push(text);
  }
  if (Array.isArray(condition.any) && condition.any.length) {
    const text = condition.any.map(conditionText).filter(Boolean).join(" 或 ");
    if (text) parts.push("（" + text + "）");
  }
  if (condition.not) {
    const text = conditionText(condition.not);
    if (text) parts.push("非（" + text + "）");
  }
  if (condition.field) {
    const op = OP_LABELS[condition.op] || condition.op || "满足";
    const raw = condition.match !== undefined ? condition.match : (condition.value !== undefined ? condition.value : condition.values);
    if (raw === undefined || raw === null || raw === "") {
      parts.push(condition.field + " " + op);
    } else if (Array.isArray(raw)) {
      parts.push(condition.field + " " + op + " " + raw.join(" / "));
    } else if (typeof raw === "boolean") {
      parts.push(condition.field + " " + op + " " + (raw ? "是" : "否"));
    } else {
      parts.push(condition.field + " " + op + " " + String(raw));
    }
  }
  return parts.filter(Boolean).join("；");
}

function derivationInputs(derivation) {
  const found = new Set();
  const addDirect = (value) => {
    if (typeof value === "string" && value.trim() && !value.includes("$input.")) found.add(value.trim());
  };
  const addRefs = (value) => {
    const matches = String(value).match(/\$input\.([A-Za-z0-9_]+)/g) || [];
    matches.forEach((item) => found.add(item.replace("$input.", "")));
  };
  const walk = (value) => {
    if (value == null) return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (typeof value === "string") {
      addRefs(value);
      return;
    }
    if (typeof value !== "object") return;
    addDirect(value.input);
    if (typeof value.field === "string" && value.field.trim()) found.add(value.field.trim());
    if (Array.isArray(value.inputs)) value.inputs.forEach(addDirect);
    if (Array.isArray(value.fields)) value.fields.forEach(addDirect);
    Object.values(value).forEach(walk);
  };
  walk(derivation);
  return Array.from(found);
}

/** 系统计算字段的派生说明：输入字段、表达式、查表引用。 */
function derivationView(derivation) {
  if (!derivation || typeof derivation !== "object") return null;
  const kind = String(derivation.kind || "");
  const labels = {
    criteria: "条件判定",
    cases: "条件分支",
    map: "按表映射",
    table_lookup: "查表取值",
    band: "区间查表",
    formula: "公式计算",
    group: "分组汇总"
  };
  const inputs = derivationInputs(derivation);
  const expression = String(derivation.expression || derivation.formula || "");
  const tableRef = String(derivation.table_id || derivation.bands_table || "");
  const caseCount = Array.isArray(derivation.cases) ? derivation.cases.length : 0;
  return {
    kind,
    kindLabel: labels[kind] || (kind ? kind + " 派生" : "派生"),
    inputs,
    expression,
    tableRef,
    caseCount,
    note: clip(derivation.note || derivation.description || "", 240),
    summary: [
      labels[kind] || kind,
      caseCount ? caseCount + " 个分支" : "",
      inputs.length ? "输入 " + inputs.join("、") : "",
      expression ? "表达式 " + expression : "",
      tableRef ? "表 " + tableRef : ""
    ].filter(Boolean).join("；")
  };
}

function usageMap(documents) {
  const map = {};
  const push = (name, item) => {
    if (!name) return;
    if (!map[name]) map[name] = [];
    const found = map[name].find((entry) => (
      entry.kind === item.kind
      && entry.ruleId === item.ruleId
      && entry.path === item.path
    ));
    // 同一规则里一个字段可能既是条件、又是结果输入；按 kind+ruleId+path 合并角色。
    if (found) {
      item.roles.forEach((role) => {
        if (!found.roles.includes(role)) found.roles.push(role);
      });
      item.classes.forEach((code) => {
        if (!found.classes.includes(code)) found.classes.push(code);
      });
      if (!found.whenText && item.whenText) found.whenText = item.whenText;
      if (!found.note && item.note) found.note = item.note;
      if (!found.article && item.article) found.article = item.article;
      return;
    }
    map[name].push(item);
  };
  const walk = (nodes, kind, parents, inheritedClasses) => {
    (nodes || []).forEach((node) => {
      if (!node || typeof node !== "object") return;
      const ruleId = node.id || "";
      const nodePath = parents.concat(ruleId || node.label || "未命名");
      // 子规则没有写暴露类型时继承父规则的条件；分类规则用 result.exposure_class。
      const classes = nodeClasses(node, inheritedClasses);
      const classList = Array.from(classes);
      const base = {
        kind,
        ruleId,
        ruleLabel: node.label || "",
        path: nodePath.join(" › "),
        whenText: conditionText(node.when),
        note: clip(node.note || (node.result && node.result.note) || "", 240),
        article: (node.regulatory_basis && node.regulatory_basis.article) || "",
        classes: classList.slice(),
        roles: []
      };
      const names = new Set(node.fields || []);
      names.forEach((name) => push(name, { ...base, roles: ["field"] }));
      const conditionNames = new Set();
      conditionFields(node.when, conditionNames);
      conditionNames.forEach((name) => push(name, { ...base, roles: ["condition"] }));
      const inputNames = new Set();
      inputRefs(node.result, inputNames);
      inputRefs(node.parameter_lookup, inputNames);
      inputNames.forEach((name) => push(name, { ...base, roles: ["input"] }));
      (node.adjustments || []).forEach((adjustment, index) => {
        if (!adjustment || typeof adjustment !== "object") return;
        const adjustmentClasses = nodeClasses(adjustment, classes);
        const adjNames = new Set(adjustment.fields || []);
        conditionFields(adjustment.when, adjNames);
        inputRefs(adjustment.result, adjNames);
        const path = base.path + " › 调整 " + (index + 1);
        const item = {
          kind,
          ruleId,
          ruleLabel: (node.label || "") + "（调整 " + (index + 1) + "）",
          path,
          whenText: conditionText(adjustment.when),
          note: clip(adjustment.note || adjustment.label || (adjustment.result && adjustment.result.note) || "", 240),
          article: (adjustment.regulatory_basis && adjustment.regulatory_basis.article) || base.article,
          classes: adjustmentClasses.size ? Array.from(adjustmentClasses) : classList.slice(),
          roles: ["adjustment"]
        };
        adjNames.forEach((name) => push(name, { ...item }));
      });
      walk(node.children, kind, nodePath, classes);
      if (node.otherwise) walk([node.otherwise], kind, nodePath, classes);
    });
  };
  documents.forEach(([doc, kind]) => walk((doc && doc.rules) || [], kind, [], new Set()));
  // 系统计算字段的输入字段不会直接出现在规则条件里，但同样是映射范围的一部分。
  // 给它们补一条派生用途，避免字段画像显示「未被任何规则引用」。
  documents.forEach(([doc, kind]) => {
    (doc && doc.fields ? doc.fields : []).forEach((field) => {
      if (!field || !field.name || !field.derivation) return;
      const inputs = derivationInputs(field.derivation);
      if (!inputs.length) return;
      const ownUsage = map[field.name] || [];
      const classes = Array.from(new Set(ownUsage.flatMap((item) => item.classes || [])));
      const profile = derivationView(field.derivation);
      inputs.forEach((input) => {
        push(input, {
          kind,
          ruleId: "calc:" + field.name,
          ruleLabel: field.label || field.name,
          path: "系统计算 · " + (field.label || field.name) + "（" + field.name + "）",
          whenText: conditionText(field.derivation.when || null),
          note: clip(
            field.derivation.note
            || field.derivation.description
            || (profile && profile.summary)
            || ("系统计算字段 " + (field.label || field.name) + " 的派生输入"),
            240
          ),
          article: (field.regulatory_basis && field.regulatory_basis.article) || "",
          classes,
          roles: ["derivation"]
        });
      });
    });
  });
  return map;
}

function groupMetaOf(documents) {
  const map = {};
  documents.forEach(([doc]) => {
    (doc && doc.field_groups ? doc.field_groups : []).forEach((group, index) => {
      if (!group || !group.group_id || map[group.group_id]) return;
      map[group.group_id] = {
        label: group.label || group.group_id,
        description: group.description || "",
        order: typeof group.order === "number" ? group.order : index
      };
    });
  });
  return map;
}

function buildGroupPlan(
  documents,
  allTargets,
  coveredTargets,
  inScopeNames,
  standardGroups,
  mappingByTarget,
  standardByName,
  dictionaryByCode,
  standardsByCode
) {
  const usages = usageMap(documents);
  const meta = groupMetaOf(documents);
  const standardPool = Array.from(standardByName.values());
  const groups = new Map();
  allTargets.forEach((field) => {
    if (field.externalInput) return;
    if (inScopeNames.size && !inScopeNames.has(field.name)) return;
    const groupId = field.group || "UNGROUPED";
    if (!groups.has(groupId)) {
      const info = meta[groupId] || {};
      groups.set(groupId, {
        id: groupId,
        label: info.label || groupId,
        description: info.description || "",
        order: info.order == null ? 999 : info.order,
        fields: []
      });
    }
    const mapping = (mappingByTarget && mappingByTarget.get(field.name)) || null;
    const standard = mapping && mapping.sourceField
      ? (standardByName && standardByName.get(mapping.sourceField)) || null
      : null;
    const dictionary = field.dictionaryCode
      ? (dictionaryByCode && dictionaryByCode.get(field.dictionaryCode)) || null
      : null;
    const rules = usages[field.name] || [];
    const dataStandard = field.standardCode ? (standardsByCode && standardsByCode.get(field.standardCode)) || null : null;
    const candidates = standardCandidates(field, standardPool, standardsByCode || new Map());
    groups.get(groupId).fields.push({
      name: field.name,
      label: field.label,
      type: field.type,
      standardCode: field.standardCode || "",
      unit: field.unit || "",
      required: field.required,
      options: field.options || [],
      systemCalc: field.systemCalc,
      externalInput: field.externalInput === true,
      preparedInput: field.preparedInput === true,
      mapped: coveredTargets.has(field.name),
      usedBy: rules,
      profile: {
        definition: field.meaning || field.description || "",
        note: field.note || "",
        type: field.type || "string",
        source: field.source || "column",
        required: field.required === true,
        missingPolicy: field.missingPolicy || "",
        options: field.options || [],
        dictionary,
        dictionaryCode: field.dictionaryCode || "",
        standardCode: field.standardCode || "",
        dataStandard,
        candidates,
        systemCalc: field.systemCalc === true,
        derivation: derivationView(field.derivation),
        parameterRefs: field.parameterRefs || [],
        rules,
        mapped: coveredTargets.has(field.name),
        mapping: mapping || null,
        standardField: standard ? {
          name: standard.name,
          label: standard.label,
          type: standard.type || "string",
          standardCode: standard.standardCode || "",
          inputMode: standard.inputMode,
          defaultValue: standard.defaultValue || "",
          dataStandard: standard.standardCode ? (standardsByCode && standardsByCode.get(standard.standardCode)) || null : null
        } : null
      }
    });
  });
  const standardById = new Map((standardGroups || []).map((group) => [group.group_id, group]));
  return Array.from(groups.values())
    .sort((left, right) => left.order - right.order || left.label.localeCompare(right.label))
    .map((group) => {
      const standard = standardById.get(group.id);
      const required = group.fields.filter((field) => field.required);
      const classificationFields = group.fields.filter((field) => field.usedBy.some((item) => item.kind === "classification"));
      const weightFields = group.fields.filter((field) => field.usedBy.some((item) => item.kind === "weight"));
      return {
        id: group.id,
        label: group.label,
        description: group.description,
        order: group.order,
        standardGroup: standard ? { group_id: standard.group_id, label: standard.label } : null,
        suggestedStandardGroup: standard ? null : {
          group_id: group.id,
          label: group.label,
          description: group.description || group.label
        },
        stats: {
          fields: group.fields.length,
          required: required.length,
          unmapped: group.fields.filter((field) => !field.mapped && !field.systemCalc).length,
          systemCalc: group.fields.filter((field) => field.systemCalc).length,
          classificationFields: classificationFields.length,
          weightFields: weightFields.length
        },
        fields: group.fields
      };
    });
}

function targetFields(docs, mapping) {
  const list = [];
  const seen = new Set();
  const push = (field) => {
    if (!field || !field.name || seen.has(field.name)) return;
    seen.add(field.name);
    list.push({
      name: field.name,
      label: field.label || field.name,
      type: field.type || "string",
      standardCode: field.standard_code || "",
      required: field.required === true,
      group: field.group || "",
      options: (field.options || []).slice(0, 50).map((item) => ({ code: item.code, label: item.label || item.code })),
      source: field.source || "column",
      systemCalc: (field.source || "column") === "calc" || field.group === "RULE_OUTPUT",
      externalInput: (field.source || "column") === "external",
      preparedInput: (field.source || "column") === "prepared",
      meaning: clip(field.meaning || "", 600),
      note: clip(field.note || "", 400),
      description: clip(field.meaning || field.note || field.description, 200),
      missingPolicy: field.missing_policy || "",
      dictionaryCode: field.dictionary || "",
      derivation: field.derivation || null,
      parameterRefs: field.parameter_refs || [],
      unit: field.unit || ""
    });
  };
  docs.forEach((doc) => {
    (doc.fields || []).forEach(push);
  });
  ((mapping && mapping.mappings) || []).forEach((item) => {
    if (!item || !item.target_field || seen.has(item.target_field)) return;
    seen.add(item.target_field);
    list.push({
      name: item.target_field,
      label: item.target_field,
      type: item.target_type || "string",
      standardCode: item.target_standard || "",
      required: item.required === true,
      group: item.target_group || "",
      options: [],
      source: "column",
      systemCalc: false,
      externalInput: false,
      preparedInput: false,
      meaning: clip(item.description || "", 600),
      note: "",
      description: clip(item.description, 200),
      missingPolicy: item.missing_policy || "",
      dictionaryCode: "",
      derivation: null,
      parameterRefs: [],
      unit: item.unit || ""
    });
  });
  return list.sort((left, right) => (
    Number(right.required) - Number(left.required)
    || String(left.group).localeCompare(String(right.group))
    || String(left.name).localeCompare(String(right.name))
  ));
}

function dictionaryView(dict) {
  return {
    dict_code: dict.dict_code || dict.code || "",
    dict_name: dict.dict_name || dict.name || "",
    description: clip(dict.description || "", 200),
    items: (dict.items || [])
      .filter((item) => item && item.status !== "DISABLED")
      .slice(0, 80)
      .map((item) => ({
        item_code: item.item_code || item.code || "",
        item_name: item.item_name || item.name || "",
        status: item.status || "ACTIVE"
      }))
  };
}

function standardFieldView(field) {
  return {
    name: field.name,
    label: field.label || field.name,
    labelEn: field.label_en || field.labelEn || "",
    group: field.group || "",
    type: field.type || "string",
    standardCode: field.standard_code || field.standardCode || "",
    inputMode: field.input_mode || (field.type === "constant" ? "default" : "manual"),
    sharedDefaults: field.shared_defaults === true,
    defaultValue: String(field.default_value ?? ""),
    required: !!field.required,
    dictionary: field.dictionary || "",
    enumValues: Array.isArray(field.enum_values) ? field.enum_values.slice(0, 20) : [],
    aliases: Array.isArray(field.aliases) ? field.aliases.slice(0, 10) : [],
    description: clip(field.description || field.label || field.name, 100)
  };
}

function standardView(standard) {
  if (!standard || !standard.standard_code) return null;
  const domain = standard.domain || {};
  return {
    standard_code: standard.standard_code,
    label: standard.label || standard.name || standard.standard_code,
    value_type: standard.value_type || "",
    unit: standard.unit || "",
    precision: standard.precision == null ? null : standard.precision,
    scale: standard.scale == null ? null : standard.scale,
    format: standard.format || "",
    dictionary: domain.dictionary || "",
    options: (Array.isArray(domain.options) ? domain.options : []).slice(0, 50).map((option) => ({
      code: option && option.code != null ? String(option.code) : "",
      label: option && option.label != null ? String(option.label) : ""
    })).filter((option) => option.code),
    aliases: Array.isArray(standard.aliases) ? standard.aliases.slice(0, 10).map(String) : [],
    default_missing_policy: standard.default_missing_policy || "",
    description: clip(standard.description || standard.label || "", 200),
    status: standard.status || "ACTIVE"
  };
}

function typeCompatible(targetType, sourceType) {
  const target = String(targetType || "string");
  const source = String(sourceType || "string");
  if (target === source) return true;
  if (target === "string") return true;
  if (["enum", "list"].includes(target) && ["enum", "list", "string"].includes(source)) return true;
  return false;
}

/** 只从已有标准字段里挑候选，不生成新字段。 */
function standardCandidates(target, standardFields, standardsByCode, limit = 4) {
  if (!target || !target.name) return [];
  const targetName = String(target.name || "").toLowerCase();
  const targetLabel = String(target.label || "").toLowerCase();
  const targetStandard = target.standardCode ? standardsByCode.get(target.standardCode) : null;
  const rows = [];
  (standardFields || []).forEach((field) => {
    if (!field || !field.name) return;
    const name = String(field.name || "").toLowerCase();
    const label = String(field.label || "").toLowerCase();
    const matched = [];
    let score = 0;
    if (name === targetName) { score += 100; matched.push("字段编码一致"); }
    if (label && label === targetLabel) { score += 90; matched.push("中文名一致"); }
    if (label && targetLabel && label !== targetLabel && (label.includes(targetLabel) || targetLabel.includes(label))) {
      score += 45;
      matched.push("名称相近");
    }
    const fieldStandard = field.standardCode ? standardsByCode.get(field.standardCode) : null;
    if (target.standardCode && field.standardCode === target.standardCode) {
      score += 85;
      matched.push("同一数据标准");
    }
    if (targetStandard && fieldStandard && targetStandard.value_type && fieldStandard.value_type === targetStandard.value_type) {
      score += 10;
    }
    if (Array.isArray(field.aliases) && field.aliases.some((alias) => String(alias).toLowerCase() === targetName)) {
      score += 30;
      matched.push("别名匹配");
    }
    const targetTokens = new Set(targetName.split("_").filter((token) => token.length > 2));
    const fieldTokens = new Set(name.split("_").filter((token) => token.length > 2));
    let overlap = 0;
    targetTokens.forEach((token) => { if (fieldTokens.has(token)) overlap += 1; });
    if (overlap) {
      score += Math.min(45, overlap * 15);
      matched.push("字段词根相近");
    }
    if (!score) return;
    const compatible = typeCompatible(target.type, field.type);
    if (!compatible) score -= 25;
    rows.push({
      name: field.name,
      label: field.label || field.name,
      type: field.type || "string",
      standardCode: field.standardCode || "",
      inputMode: field.inputMode || "manual",
      dictionary: field.dictionary || "",
      score: Math.max(0, Math.min(100, score)),
      matchedBy: matched.join("、") || "类型/名称综合匹配",
      compatible,
      dataStandard: fieldStandard || null
    });
  });
  rows.sort((left, right) => (
    Number(right.compatible) - Number(left.compatible)
    || right.score - left.score
    || String(left.name).localeCompare(String(right.name))
  ));
  return rows.slice(0, limit);
}

function draftMappingView(item, docByTarget) {
  const mappingType = String(item.mappingType || item.mapping_type || "direct");
  const view = {
    targetField: item.targetField || item.target_field || "",
    sourceField: item.sourceField || item.source_field || "",
    mappingType,
    defaultValue: mappingType === "constant" ? String(item.defaultValue ?? item.default_value ?? "") : "",
    transformType: mappingType === "constant" ? "constant" : "direct"
  };
  const doc = docByTarget ? docByTarget.get(view.targetField) : null;
  if (doc) {
    const docView = mappingView(doc);
    // 草稿和映射文档的源字段一致时，转换规则以映射文档为准。
    if (docView.sourceField === view.sourceField) return docView;
    return {
      ...view,
      targetType: docView.targetType,
      targetGroup: docView.targetGroup,
      required: docView.required
    };
  }
  return view;
}

function mappingView(item) {
  const transform = item.transform || {};
  const parameters = transform.parameters || {};
  let mappingType = parameters.mappingType || "direct";
  if (transform.type === "constant") mappingType = "constant";
  else if (transform.type === "conditional") mappingType = "conditional";
  else if (transform.type === "calculation") mappingType = "calculation";
  else if (transform.type === "code_mapping") mappingType = "transform";
  const mapping = transform.mapping && typeof transform.mapping === "object" && !Array.isArray(transform.mapping)
    ? Object.fromEntries(Object.entries(transform.mapping).map(([key, value]) => [String(key), String(value)]))
    : null;
  return {
    targetField: item.target_field || "",
    sourceField: item.source_field || "",
    mappingType,
    defaultValue: mappingType === "constant" ? String(parameters.value ?? item.default_value ?? "") : "",
    transformType: transform.type || "direct",
    transform: {
      type: transform.type || "direct",
      expression: String(transform.expression || ""),
      inputs: Array.isArray(transform.inputs) ? transform.inputs.map(String) : [],
      mapping,
      onUnmappedCode: String(transform.on_unmapped_code || ""),
      outputUnit: String(transform.output_unit || "")
    },
    sourceType: item.source_type || "",
    targetType: item.target_type || "",
    required: item.required === true,
    missingPolicy: item.missing_policy || "",
    description: item.description || "",
    regulatoryReference: item.regulatory_reference || "",
    role: item.role || "",
    targetGroup: item.target_group || ""
  };
}

export async function buildProductAssistContext({
  version,
  family,
  entryIndex,
  mode,
  messages,
  currentProposal,
  draftStandardFields,
  draftMappings,
  draftDirty,
  scopeClasses
}) {
  if (!version) throw Object.assign(new Error("缺少监管版本"), { status: 400 });
  const [registryRows, clsRows, rwRows, standardRows] = await Promise.all([
    query("SELECT id, body, revision FROM rule_document WHERE rule_version = ? AND kind = 'product_registry'", [version]),
    docsFor(version, "exposure_classification"),
    docsFor(version, "risk_weight"),
    query(
      "SELECT id, body, revision FROM rule_document WHERE rule_version = ? AND kind = 'data_standard' ORDER BY id DESC LIMIT 1",
      [version]
    )
  ]);
  const registry = registryRows
    .map((row) => ({ id: row.id, revision: row.revision, body: json(row.body) || {} }))
    .find((row) => Array.isArray(row.body.product_mappings) && row.body.product_mappings.length);
  if (!registry) throw Object.assign(new Error("当前版本没有产品注册"), { status: 404 });
  const entries = registry.body.product_mappings || [];
  const entry = entries.find((item) => item && item.product_family === family)
    || entries[Number(entryIndex)]
    || null;
  if (!entry) throw Object.assign(new Error("没有找到产品 " + family), { status: 404 });

  const mappingRows = entry.data_mapping_ref
    ? await query(
      "SELECT id, body, revision FROM rule_document WHERE rule_version = ? AND kind = 'data_mapping' AND name = ? ORDER BY id DESC LIMIT 1",
      [version, entry.data_mapping_ref]
    )
    : [];
  const mappingDoc = mappingRows[0] ? (json(mappingRows[0].body) || {}) : {};
  const constantBySource = {};
  (mappingDoc.mappings || []).forEach((item) => {
    if (!item || !item.source_field || !item.transform) return;
    if (item.transform.type !== "constant") return;
    const value = item.transform.parameters && item.transform.parameters.value;
    if (value == null) return;
    if (!constantBySource[item.source_field]) constantBySource[item.source_field] = new Set();
    constantBySource[item.source_field].add(String(value));
  });

  const classification = clsRows[0] ? (json(clsRows[0].body) || {}) : {};
  const weight = rwRows[0] ? (json(rwRows[0].body) || {}) : {};
  const standardDoc = standardRows[0] ? (json(standardRows[0].body) || {}) : {};
  const allStandards = (standardDoc.standards || []).map(standardView).filter(Boolean);
  const standardsByCode = new Map(allStandards.map((standard) => [standard.standard_code, standard]));
  const labels = Object.assign({}, classLabels(classification), classLabels(weight));
  const classes = (entry.candidate_exposure_classes || []).map((code) => ({
    code: String(code),
    label: labels[code] || String(code),
    required: true
  }));

  const allTargets = targetFields([classification, weight], mappingDoc);
  allTargets.forEach((field) => {
    field.dataStandard = field.standardCode ? standardsByCode.get(field.standardCode) || null : null;
  });
  // 字段映射页会把当前勾选的暴露类型传进来；没有传时沿用产品注册里保存的范围。
  const scopeCodes = Array.isArray(scopeClasses) ? scopeClasses : entry.candidate_exposure_classes;
  const selectedCodes = new Set((scopeCodes || []).map(String));
  const inScopeNames = scopedFieldNames([classification, weight], selectedCodes);
  const scopeByClassNames = {};
  Array.from(selectedCodes).forEach((code) => {
    scopeByClassNames[code] = Array.from(scopedFieldNames([classification, weight], new Set([code])));
  });
  const scopedTargets = inScopeNames.size
    ? allTargets.filter((field) => !field.systemCalc && !field.externalInput && (field.required || inScopeNames.has(field.name)))
    : allTargets.filter((field) => !field.systemCalc && !field.externalInput);
  const coveredTargets = new Set((mappingDoc.mappings || []).map((item) => item && item.target_field).filter(Boolean));
  // 只把必填字段和尚未覆盖的目标字段发给模型，控制上下文和生成稿长度。
  // refine 时保留全部目标字段，方便根据对话调整已覆盖字段。
  const relevantTargets = mode === "refine"
    ? scopedTargets
    : scopedTargets.filter((field) => field.required || !coveredTargets.has(field.name));
  const targetList = (relevantTargets.length ? relevantTargets : scopedTargets).slice(0, 120);

  const groups = (entry.standard_field_groups || []).map((group) => ({
    group_id: group.group_id,
    label: group.label || group.group_id,
    labelEn: group.label_en || ""
  }));

  const similar = [];
  // 按确认口径：参考范围只取同版本、同产品族；当前产品本身已有的字段和映射
  // 通过 existing* 传入，这里只放同族同版本的其它 entry（通常为空）。
  entries.forEach((item, index) => {
    if (!item || index === entries.indexOf(entry) || item.product_family !== family) return;
    similar.push({
      family: item.product_family,
      standardFields: (item.standard_fields || []).map(standardFieldView).slice(0, 120)
    });
  });

  const standardGroups = (entry.standard_field_groups || []).map((group) => ({
    group_id: group.group_id,
    label: group.label || group.group_id,
    label_en: group.label_en || "",
    description: group.description || "",
    order: group.order
  }));

  const existingStandardFields = Array.isArray(draftStandardFields)
    ? draftStandardFields.map(standardFieldView)
    : (entry.standard_fields || []).map((field) => {
      const view = standardFieldView(field);
      const values = constantBySource[field.name];
      if (values && values.size === 1 && !view.defaultValue) view.defaultValue = [...values][0];
      if (values && values.size > 1) view.sharedDefaults = true;
      return view;
    });
  existingStandardFields.forEach((field) => {
    field.dataStandard = field.standardCode ? standardsByCode.get(field.standardCode) || null : null;
  });
  const docMappingByTarget = new Map(
    (mappingDoc.mappings || [])
      .filter((item) => item && item.target_field)
      .map((item) => [item.target_field, item])
  );
  const existingMappings = Array.isArray(draftMappings)
    ? draftMappings.map((item) => draftMappingView(item, docMappingByTarget))
    : (mappingDoc.mappings || []).map(mappingView);
  const mappingByTarget = new Map(
    existingMappings.filter((item) => item && item.targetField).map((item) => [item.targetField, item])
  );
  const standardByName = new Map(
    existingStandardFields.filter((item) => item && item.name).map((item) => [item.name, item])
  );
  const dictionaryByCode = new Map(
    (registry.body.dictionaries || [])
      .map(dictionaryView)
      .filter((item) => item.dict_code)
      .map((item) => [item.dict_code, item])
  );
  const coveredForPlan = new Set(mappingByTarget.keys());
  const plan = buildGroupPlan(
    [[classification, "classification"], [weight, "weight"]],
    allTargets,
    coveredForPlan,
    inScopeNames,
    standardGroups,
    mappingByTarget,
    standardByName,
    dictionaryByCode,
    standardsByCode
  );

  const standardCodes = new Set();
  allTargets.forEach((field) => { if (field.standardCode) standardCodes.add(field.standardCode); });
  existingStandardFields.forEach((field) => { if (field.standardCode) standardCodes.add(field.standardCode); });
  plan.forEach((group) => {
    (group.fields || []).forEach((field) => {
      const profile = field.profile || {};
      if (profile.standardCode) standardCodes.add(profile.standardCode);
      (profile.candidates || []).forEach((candidate) => { if (candidate.standardCode) standardCodes.add(candidate.standardCode); });
      if (profile.standardField && profile.standardField.standardCode) standardCodes.add(profile.standardField.standardCode);
    });
  });
  const dataStandards = Array.from(standardCodes)
    .map((code) => standardsByCode.get(code))
    .filter(Boolean)
    .slice(0, 120);

  return {
    mode: mode || "generate_standard_fields",
    product: {
      family: entry.product_family,
      label: entry.product_label || entry.label || entry.product_name || entry.product_family,
      productCodes: entry.product_codes || [],
      mappingRef: entry.data_mapping_ref || "",
      mappingVersion: entry.data_mapping_version || "",
      targetProfileRef: entry.target_profile_ref || "",
      note: entry.note || "",
      description: entry.description || entry.note || "",
      standardFieldGroups: groups,
      sourceSystem: mappingDoc.source_system || ""
    },
    exposureClasses: classes,
    scopeByClassNames: scopeByClassNames,
    targetFields: targetList,
    externalInputs: allTargets
      .filter((field) => field.externalInput && (!inScopeNames.size || inScopeNames.has(field.name)))
      .map((field) => ({
        name: field.name,
        label: field.label,
        type: field.type,
        group: field.group,
        required: false,
        systemCalc: false,
        externalInput: true
      })),
    knownTargetFields: allTargets.filter((field) => !field.systemCalc && !field.externalInput).map((field) => field.name),
    scopedTargetFields: targetList.map((field) => field.name),
    standardFieldGroups: standardGroups,
    groupPlan: plan,
    existingStandardFields,
    existingMappings,
    draftDirty: draftDirty === true,
    dictionaries: Array.from(dictionaryByCode.values()).slice(0, 80),
    dataStandards,
    dataStandardIndex: allStandards.map((standard) => ({
      standard_code: standard.standard_code,
      label: standard.label,
      value_type: standard.value_type
    })).slice(0, 400),
    similarProducts: similar,
    messages: Array.isArray(messages) ? messages.slice(-20) : [],
    currentProposal: currentProposal || null,
    revisions: {
      registry: registry.revision,
      mapping: mappingRows[0] ? mappingRows[0].revision : null,
      dataStandard: standardRows[0] ? standardRows[0].revision : null
    },
    contextVersion: {
      registry: registry.revision,
      mapping: mappingRows[0] ? mappingRows[0].revision : null,
      dataStandard: standardRows[0] ? standardRows[0].revision : null
    }
  };
}
