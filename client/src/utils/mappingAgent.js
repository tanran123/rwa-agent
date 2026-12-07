/**
 * 映射页智能助手的纯函数集合。
 *
 * 这里不依赖 Vue、不读写 localStorage，只负责把「映射行 + Issue + 批量任务 +
 * Proposal」整理成页面可以直接渲染的状态。正式保存仍由工作台的
 * validateForSave() 和 rule_document 保存流程负责。
 */

export const ISSUE_STATUS_LABELS = {
  open: "待处理",
  suggested: "有建议",
  accepted: "已采纳",
  acknowledged: "已确认保留",
  resolved: "已解决",
  reopened: "重新出现"
};

export const ISSUE_CATEGORY_LABELS = {
  config_error: "配置错误",
  standard_mismatch: "标准不匹配",
  business_reasonableness: "业务合理性",
  optimization: "优化建议"
};

const DECISION_TYPES = ["reuse", "create", "default", "system", "skip", "missing"];

export function stableStringify(value) {
  if (value == null) return "null";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableStringify(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

/** 不追求密码学强度，只用于稳定比较同一份本地状态。 */
export function hashText(text) {
  let hash = 2166136261;
  const source = String(text || "");
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return "h" + (hash >>> 0).toString(16);
}

export function issueKey(issue) {
  if (!issue) return "";
  const source = issue.source || "local";
  const type = issue.type || issue.code || "issue";
  const target = issue.targetField || issue.target || "";
  const linkId = issue.linkId || (issue.link && issue.link.id) || "";
  const suffix = issue.keySuffix || "";
  return [source, type, target, linkId, suffix].filter(Boolean).join("|");
}

export function issueFingerprint(issue) {
  if (!issue) return "";
  return hashText(stableStringify({
    source: issue.source || "local",
    type: issue.type || issue.code || "issue",
    target: issue.targetField || issue.target || "",
    severity: issue.severity || "",
    message: issue.message || "",
    detail: issue.fingerprintInputs || null
  }));
}

/**
 * 把用户对 Issue 的决定叠加到当前 Issue 列表上。
 * decisions 只保存用户动作（acknowledged / accepted / resolved），
 * 问题消失时不需要写一条新记录；再次出现时再按指纹判断是否 reopened。
 */
export function applyIssueDecisions(issues, decisions = {}) {
  return (Array.isArray(issues) ? issues : []).map((issue) => {
    const id = issue.id || issueKey(issue);
    const fingerprint = issue.fingerprint || issueFingerprint(issue);
    const previous = decisions[id];
    let status = issue.status || "open";
    if (previous) {
      if (previous.status === "acknowledged") {
        status = previous.fingerprint === fingerprint ? "acknowledged" : "reopened";
      } else if (previous.status === "accepted") {
        // 已采纳但还没通过重新检查时保持 accepted；指纹变化才视为重新出现。
        status = previous.fingerprint === fingerprint ? "accepted" : "reopened";
      } else if (previous.status === "resolved") {
        status = "reopened";
      } else if (previous.fingerprint === fingerprint) {
        status = previous.status || status;
      } else {
        status = "reopened";
      }
    }
    if (status === "open" && issue.suggestedAction) status = "suggested";
    return Object.assign({}, issue, { id, fingerprint, status });
  });
}

/** 显式重新检查时，把已经消失的未关闭问题记为 resolved。 */
export function pruneIssueDecisions(decisions = {}, currentIssues = []) {
  const current = new Set((currentIssues || []).map((issue) => issue.id || issueKey(issue)));
  const next = Object.assign({}, decisions);
  Object.keys(next).forEach((id) => {
    if (current.has(id)) return;
    const state = next[id];
    if (state && ["open", "suggested", "reopened", "accepted", "acknowledged"].includes(state.status)) {
      next[id] = Object.assign({}, state, { status: "resolved" });
    }
  });
  return next;
}

export function decisionOfRow(row) {
  if (!row) return "missing";
  if (row.link) return row.link.mappingType === "constant" ? "default" : "reuse";
  if (row.system) return "system";
  if (row.skipped) return "skip";
  if (row.plan && row.plan.strategy === "new") return "create";
  return "missing";
}

export function decisionCounts(rows) {
  const counts = { reuse: 0, create: 0, default: 0, system: 0, skip: 0, missing: 0 };
  (rows || []).forEach((row) => {
    const key = decisionOfRow(row);
    if (counts[key] != null) counts[key] += 1;
  });
  return counts;
}

function groupProgress(done, total) {
  return { done: Number(done) || 0, total: Number(total) || 0, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function buildProgress({ rows = [], issues = [], batch = null } = {}) {
  const total = rows.length;
  let decided = 0;
  let configured = 0;
  rows.forEach((row) => {
    const decision = decisionOfRow(row);
    if (decision !== "missing") decided += 1;
    if (["reuse", "default", "system", "skip"].includes(decision)) configured += 1;
  });
  const actionable = issues.length;
  const approved = issues.filter((issue) => ["acknowledged", "resolved"].includes(issue.status)).length;
  const groups = (batch && Array.isArray(batch.groups)) ? batch.groups : [];
  const groupDone = groups.filter((group) => ["done", "failed", "stopped"].includes(group.status)).length;
  return {
    execution: groupProgress(groups.length ? groupDone : 0, groups.length),
    decision: groupProgress(decided, total),
    config: groupProgress(configured, total),
    approval: groupProgress(actionable ? approved : 0, actionable)
  };
}

export function buildQuality(rows = [], issues = []) {
  const byTarget = new Map();
  issues.forEach((issue) => {
    const target = issue.targetField || issue.target || "";
    if (!target) return;
    if (!byTarget.has(target)) byTarget.set(target, []);
    byTarget.get(target).push(issue);
  });
  const failed = new Set();
  const warning = new Set();
  const passed = new Set();
  const unchecked = new Set();
  rows.forEach((row) => {
    const target = row.field && row.field.name;
    if (!target) return;
    const list = byTarget.get(target) || [];
    const blocking = list.some((issue) => issue.severity === "error" && issue.status !== "acknowledged");
    const warned = list.some((issue) => issue.severity !== "error" || issue.status === "acknowledged");
    if (blocking) failed.add(target);
    else if (warned) warning.add(target);
    else if (decisionOfRow(row) !== "missing") passed.add(target);
    else unchecked.add(target);
  });
  return {
    passed: passed.size,
    warning: warning.size,
    failed: failed.size,
    unchecked: unchecked.size,
    passedTargets: passed,
    warningTargets: warning,
    failedTargets: failed,
    uncheckedTargets: unchecked
  };
}

export function buildNextActions({ rows = [], issues = [], proposal = null, applied = false, readOnly = false } = {}) {
  const quality = buildQuality(rows, issues);
  const actions = [];
  if (readOnly) {
    if (issues.length) actions.push({ key: "quality-warning", label: "查看检查问题", detail: "只读版本只能查看依据", tone: "muted" });
    actions.push({ key: "quality-check", label: "查看配置依据", detail: "只读版本不会修改配置", tone: "muted" });
    return actions;
  }
  if (quality.failed) {
    actions.push({
      key: "quality-failed",
      label: "处理 " + quality.failed + " 个阻断问题",
      detail: "必填缺失、类型或标准不兼容将阻止保存",
      tone: "danger"
    });
  }
  if (proposal && !applied) {
    const adoptable = (proposal.decisions || []).filter((decision) => {
      const validation = decision.validation || {};
      return decision.decisionType !== "missing" && validation.level !== "blocked";
    }).length;
    if (adoptable) {
      actions.push({
        key: "focus-proposal",
        label: "确认 " + adoptable + " 条可采纳建议",
        detail: "采纳只写本地草稿，仍需人工保存",
        tone: "ok"
      });
    }
  }
  if (quality.warning) {
    actions.push({
      key: "quality-warning",
      label: "复核 " + quality.warning + " 条检查警告",
      detail: "警告可以确认保留，但不会标记为已修复",
      tone: "warn"
    });
  }
  if (quality.unchecked) {
    actions.push({
      key: "unchecked",
      label: "选择 " + quality.unchecked + " 个字段的处理策略",
      detail: "尚未形成复用、新建、默认值或跳过决策",
      tone: "muted"
    });
  }
  if (!proposal && !quality.failed && !quality.warning && !quality.unchecked) {
    actions.push({ key: "generate", label: "生成本组建议", detail: "按当前分组和暴露范围生成字段决策", tone: "ok" });
  }
  if (!actions.length) {
    actions.push({ key: "quality-check", label: "执行全面质量检查", detail: "复核标准、字典和映射兼容性", tone: "ok" });
  }
  return actions.slice(0, 3);
}

export function buildTaskSummary({ rows = [], issues = [], batch = null, proposal = null, applied = false, readOnly = false } = {}) {
  const quality = buildQuality(rows, issues);
  return {
    counts: decisionCounts(rows),
    quality,
    progress: buildProgress({ rows, issues, batch }),
    nextActions: buildNextActions({ rows, issues, proposal, applied, readOnly })
  };
}

function standardOfCode(standards, code) {
  if (!code) return null;
  const list = Array.isArray(standards) ? standards : [];
  return list.find((item) => item && item.standard_code === code) || null;
}

export function standardValueType(standards, field) {
  const standard = standardOfCode(standards, field && field.standardCode);
  return (standard && standard.value_type) || (field && field.type) || "";
}

export function standardCompatibility(standards, sourceField, targetField) {
  const source = standardOfCode(standards, sourceField && sourceField.standardCode);
  const target = standardOfCode(standards, targetField && targetField.standardCode);
  if (!source || !target) return { key: "unbound", label: "未绑定标准", tone: "muted" };
  if (source.standard_code === target.standard_code) return { key: "same", label: "同标准", tone: "ok" };
  if (source.value_type === target.value_type) return { key: "compatible", label: "可直连", tone: "blue" };
  if (target.value_type === "string") return { key: "compatible", label: "可转字符串", tone: "blue" };
  return { key: "incompatible", label: "需转换", tone: "danger" };
}

function fieldOfDecision(decision) {
  const field = decision && decision.standardField;
  return field && typeof field === "object" ? field : null;
}

function mappingText(decision) {
  const type = String((decision && decision.decisionType) || "");
  const mapping = decision && decision.mapping;
  if (type === "default") return "默认值 " + String((mapping && mapping.defaultValue) || decision.defaultValue || "（空）");
  if (type === "system") return "系统计算";
  if (type === "skip") return "本组不处理";
  if (type === "missing") return "待人工处理";
  if (type === "create") {
    const field = fieldOfDecision(decision);
    return "新建 " + ((field && field.name) || "标准字段");
  }
  const source = (mapping && mapping.sourceField) || ((fieldOfDecision(decision) || {}).name) || "";
  return source ? "复用 " + source : "复用标准字段";
}

function currentText(row) {
  if (!row) return "未配置";
  if (row.link) {
    if (row.link.mappingType === "constant") return "默认值 " + (row.link.defaultValue || "（空）");
    return "复用 " + (row.sources || []).map((source) => source.name).join(" + ");
  }
  if (row.system) return "系统计算";
  if (row.skipped) return "已跳过";
  if (row.plan && row.plan.strategy === "new") return "待新建 " + (row.plan.code || "");
  return "未配置";
}

export function proposalChanges(proposal, rows = []) {
  if (!proposal) return [];
  const rowMap = new Map((rows || []).map((row) => [row.field && row.field.name, row]));
  return (proposal.decisions || []).map((decision) => {
    const target = String(decision.targetField || decision.target_field || "");
    if (!target) return null;
    const row = rowMap.get(target) || null;
    const validation = decision.validation || {};
    const level = validation.level || (decision.blocked ? "blocked" : "");
    const current = currentText(row);
    const proposed = mappingText(decision);
    let status = "added";
    if (row && (row.link || row.system || row.skipped || row.plan)) {
      status = current === proposed ? "unchanged" : "changed";
      // 已有手工映射时默认不覆盖，提示为冲突更符合实际采纳行为。
      if (row.link && current !== proposed) status = "conflict";
    }
    return {
      targetField: target,
      targetLabel: decision.targetLabel || (row && row.field && row.field.label) || target,
      current,
      proposed,
      status,
      level,
      decision
    };
  }).filter(Boolean);
}

/** 合并多组批量建议；同名标准字段/字典定义不一致时保留第一条并给出冲突。 */
export function mergeBatchProposals(list) {
  const merged = {
    id: "batch",
    message: "",
    decisions: [],
    mappings: [],
    standardFields: [],
    newDictionaries: [],
    missing: [],
    fieldNotes: [],
    suggestions: [],
    warnings: [],
    conflicts: []
  };
  const targets = new Set();
  const fieldDefinitions = new Map();
  const dictionaryDefinitions = new Map();
  (list || []).forEach((proposal) => {
    if (!proposal || typeof proposal !== "object") return;
    (proposal.decisions || []).forEach((decision) => {
      const target = decision && (decision.targetField || decision.target_field);
      if (!target) return;
      if (targets.has(target)) {
        merged.conflicts.push({ type: "DUPLICATE_TARGET", targetField: target, message: "同一监管字段出现多条决策，已保留第一条" });
        return;
      }
      targets.add(target);
      merged.decisions.push(decision);
    });
    (proposal.mappings || []).forEach((mapping) => {
      const target = mapping && (mapping.targetField || mapping.target_field);
      if (!target || targets.has(target)) return;
      targets.add(target);
      merged.mappings.push(mapping);
    });
    (proposal.standardFields || proposal.standard_fields || []).forEach((field) => {
      if (!field || !field.name) return;
      const signature = stableStringify({
        type: field.type,
        group: field.group,
        dictionary: field.dictionary,
        standardCode: field.standardCode || field.standard_code,
        label: field.label
      });
      if (fieldDefinitions.has(field.name)) {
        if (fieldDefinitions.get(field.name) !== signature) {
          merged.conflicts.push({ type: "DUPLICATE_STANDARD_FIELD", targetField: field.name, message: "标准字段 " + field.name + " 在不同分组中的定义不一致" });
        }
        return;
      }
      fieldDefinitions.set(field.name, signature);
      merged.standardFields.push(field);
    });
    (proposal.newDictionaries || []).forEach((dictionary) => {
      const code = dictionary && (dictionary.dict_code || dictionary.code);
      if (!code) return;
      const signature = stableStringify(dictionary.items || []);
      if (dictionaryDefinitions.has(code)) {
        if (dictionaryDefinitions.get(code) !== signature) {
          merged.conflicts.push({ type: "DUPLICATE_DICTIONARY", targetField: code, message: "字典 " + code + " 在不同分组中的码值不一致" });
        }
        return;
      }
      dictionaryDefinitions.set(code, signature);
      merged.newDictionaries.push(dictionary);
    });
    (proposal.warnings || []).forEach((warning) => {
      if (warning && !merged.warnings.includes(warning)) merged.warnings.push(warning);
    });
    (proposal.suggestions || []).forEach((suggestion) => {
      if (suggestion && !merged.suggestions.includes(suggestion)) merged.suggestions.push(suggestion);
    });
  });
  merged.message = "智能补全完成：共 " + merged.decisions.length + " 条字段建议。";
  return merged;
}

export function detectBatchConflicts(proposals) {
  return mergeBatchProposals(proposals).conflicts || [];
}
