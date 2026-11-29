// 校验「局部调整只重生成点名字段」的功能。
// 前提：Koa 8780、Flask 8766 已启动；需要 admin 账号的大模型配置。
// 用法：node tools/test_refine_scope.mjs [--case single-default] [--owner admin]
import { writeFileSync } from "node:fs";

const BASE = "http://127.0.0.1:8780/api";
const VERSION = "HK-SA-2026.1";
const FAMILY = "LOAN";
const CLASSES = ["CORPORATE", "RETAIL", "RETAIL_OTHER", "SPECIALISED_LENDING", "SUBORDINATED_DEBT", "BANK", "SOVEREIGN", "PSE", "MDB", "REAL_ESTATE", "DEFAULTED", "OUT_OF_SCOPE", "CAPITAL_DEDUCTION"];
const args = process.argv.slice(2);
const onlyCase = args.includes("--case") ? args[args.indexOf("--case") + 1] : "";
const OWNER = args.includes("--owner") ? args[args.indexOf("--owner") + 1] : "admin";
const HEADERS = { "content-type": "application/json", "x-rwa-user": OWNER };

async function postJson(path, body) {
  const response = await fetch(BASE + path, { method: "POST", headers: HEADERS, body: JSON.stringify(body) });
  const text = await response.text();
  let payload;
  try { payload = JSON.parse(text); } catch { payload = { error: text }; }
  if (!response.ok) throw new Error(response.status + " " + (payload.error || text));
  return payload;
}

async function streamWorkflow(body) {
  const started = Date.now();
  const response = await fetch(BASE + "/product-standard/assist/group/workflow", {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(response.status + " " + (await response.text()));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events = [];
  const handle = (frame) => {
    let name = "message";
    const data = [];
    frame.split("\n").forEach((line) => {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    });
    if (!data.length) return;
    let payload = null;
    try { payload = JSON.parse(data.join("\n")); } catch { payload = { text: data.join("\n") }; }
    const at = Date.now() - started;
    events.push({ name, payload, at });
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n\n");
    while (index >= 0) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      if (frame.trim()) handle(frame);
      index = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) handle(buffer);
  return { events, elapsedMs: Date.now() - started };
}

function decisionSignature(item) {
  const mapping = item.mapping || {};
  return [
    item.decisionType,
    item.standardField ? item.standardField.name : "",
    mapping.mappingType || "",
    mapping.sourceField || "",
    mapping.defaultValue || ""
  ].join("|");
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const briefCache = new Map();
async function briefFor(groupId) {
  if (briefCache.has(groupId)) return briefCache.get(groupId);
  const data = await postJson("/product-standard/assist/group", {
    action: "brief", version: VERSION, family: FAMILY, entryIndex: 0, groupId, exposureClasses: CLASSES
  });
  briefCache.set(groupId, data.group);
  return data.group;
}

function baselineFor(group) {
  const fields = (group.fields || []).filter((field) => !field.systemCalc);
  const standardFields = [];
  const seenFields = new Set();
  const mappings = [];
  const decisions = fields.map((field) => {
    const profile = field.profile || {};
    const base = {
      targetField: field.name,
      targetLabel: field.label,
      targetRequired: !!field.required,
      confidence: 0.9,
      reason: "测试基线",
      ruleReason: ""
    };
    const mapping = profile.mapping;
    if (profile.mapped && mapping) {
      if (mapping.mappingType === "constant") {
        return { ...base, decisionType: "default", mapping: { ...mapping, targetField: field.name } };
      }
      const standard = profile.standardField ? { ...profile.standardField } : null;
      if (standard && standard.name && !seenFields.has(standard.name)) {
        seenFields.add(standard.name);
        standardFields.push(standard);
      }
      mappings.push({ ...mapping, targetField: field.name });
      return {
        ...base,
        decisionType: "reuse",
        standardField: standard,
        dictionary: profile.dictionary || null,
        mapping: { ...mapping, targetField: field.name }
      };
    }
    return { ...base, decisionType: "skip", confidence: 0.6, reason: "测试基线：未映射字段先跳过" };
  });
  return {
    id: "TEST-BASE",
    summary: "测试基线提案",
    groupPurpose: group.description || "",
    decisions,
    standardFields,
    mappings,
    newDictionaries: [],
    newStandardGroups: [],
    missing: [],
    fieldNotes: [],
    suggestions: [],
    warnings: []
  };
}

function bodyFor(group, baseline, text, extra = {}) {
  const fields = (group.fields || []).filter((field) => !field.systemCalc);
  const selected = baseline.decisions.map((item) => item.targetField);
  const draftStandardFields = baseline.standardFields.map((item) => ({
    name: item.name, label: item.label, labelEn: item.labelEn || "", group: item.group || "",
    type: item.type || "string", inputMode: item.inputMode || "manual", defaultValue: item.defaultValue || "",
    required: false, dictionary: "", enumValues: [], description: item.description || item.label || item.name
  }));
  const draftMappings = baseline.mappings.map((item) => ({
    targetField: item.targetField, sourceField: item.sourceField || "",
    mappingType: item.mappingType || "direct", defaultValue: item.defaultValue || ""
  }));
  return {
    action: "auto", version: VERSION, family: FAMILY, entryIndex: 0, groupId: group.id,
    exposureClasses: CLASSES,
    sessionId: "",
    cursor: 0,
    intentMode: extra.intentHint ? "action" : "model",
    intentHint: extra.intentHint || "",
    focusFields: extra.focusFields || [],
    sessionSummary: {},
    decisionSummary: null,
    messages: [{ role: "user", text, groupId: group.id, groupLabel: group.label, at: Date.now() }],
    draftStandardFields,
    draftMappings,
    draftDirty: false,
    currentProposal: baseline,
    previousProposal: baseline,
    currentSelections: selected,
    text,
    threadId: VERSION + ":" + FAMILY + ":" + group.id,
    runId: "RUN-SCOPE-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(),
    proposalId: "TEST-BASE",
    draftDigest: "refine-scope-test",
    baseDraftDigest: "",
    selection: { decisions: selected, fields: baseline.standardFields.map((item) => item.name), mappings: baseline.mappings.map((item) => item.targetField), dictionaries: [] },
    constraints: [],
    approvalStatus: ""
  };
}

const cases = [
  {
    key: "single-default",
    group: "PRODUCT_TRANSACTION",
    text: "请把 exposure_type 的默认值改为 OFF_BALANCE，其他字段保持原样。",
    expect: [{ target: "exposure_type", type: "default", value: "OFF_BALANCE" }]
  },
  {
    key: "single-default-no-ba",
    group: "OBLIGOR_PROFILE",
    text: "bank_licensed_flag 默认值设置为false",
    expect: [{ target: "bank_licensed_flag", type: "default", value: "false" }]
  },
  {
    key: "single-manual",
    group: "OBLIGOR_PROFILE",
    text: "把 bank_licensed_flag 改为待人工，其他字段不要动。",
    expect: [{ target: "bank_licensed_flag", type: "missing" }]
  },
  {
    key: "multi-manual",
    group: "OBLIGOR_PROFILE",
    text: "把 hk_government_flag 和 international_organisation_flag 都改为待人工。",
    expect: [
      { target: "hk_government_flag", type: "missing" },
      { target: "international_organisation_flag", type: "missing" }
    ]
  },
  {
    key: "system-only",
    group: "OBLIGOR_PROFILE",
    text: "把 obligor_type 改为系统计算，其他字段保持原样。",
    expect: [],
    noModel: true
  }
];

async function runCase() {
  const casesToRun = onlyCase ? cases.filter((item) => item.key === onlyCase) : cases;
  if (onlyCase && !casesToRun.length) throw new Error("没有这个用例：" + onlyCase);
  const results = [];
  for (const item of casesToRun) {
    const group = await briefFor(item.group);
    const baseline = baselineFor(group);
    const started = Date.now();
    let outcome;
    try {
      const { events, elapsedMs } = await streamWorkflow(bodyFor(group, baseline, item.text, item));
      const intentEvent = events.find((event) => event.name === "intent");
      const errorEvent = events.find((event) => event.name === "error");
      const resultEvent = events.find((event) => event.name === "result");
      const intent = (intentEvent && intentEvent.payload.intent) || null;
      const result = (resultEvent && resultEvent.payload) || null;
      const proposal = (result && result.proposal) || null;
      const decisions = (proposal && proposal.decisions) || [];
      const byTarget = new Map(decisions.map((entry) => [entry.targetField, entry]));
      const baseByTarget = new Map(baseline.decisions.map((entry) => [entry.targetField, entry]));
      const decisionEvents = events.filter((event) => event.name === "decision");
      const focus = (intentEvent && intentEvent.payload.intent && intentEvent.payload.intent.targets) || [];
      const problems = [];
      if (!intent) problems.push("没有 intent 事件");
      if (intent && intent.source !== "model") problems.push("自由文本意图不是模型结果：" + (intent.source || "unknown"));
      if (!result) problems.push("没有 result");
      if (result && !proposal) problems.push("result 里没有 proposal");
      if (proposal && decisions.length !== baseline.decisions.length) {
        problems.push("决策数变化：" + baseline.decisions.length + " -> " + decisions.length);
      }
      const focusSet = new Set(focus.length ? focus : item.expect.map((entry) => entry.target));
      for (const [target, before] of baseByTarget) {
        if (focusSet.has(target)) continue;
        const after = byTarget.get(target);
        if (!after) problems.push("丢失未点名决策：" + target);
        else if (decisionSignature(before) !== decisionSignature(after)) problems.push("未点名决策被改动：" + target);
      }
      for (const expected of item.expect) {
        const after = byTarget.get(expected.target);
        if (!after) { problems.push("缺少目标决策：" + expected.target); continue; }
        if (after.decisionType !== expected.type) problems.push(expected.target + " 决策应为 " + expected.type + "，实际 " + after.decisionType);
        if (expected.value != null && (!after.mapping || after.mapping.defaultValue !== expected.value)) {
          problems.push(expected.target + " 默认值应为 " + expected.value + "，实际 " + JSON.stringify(after.mapping && after.mapping.defaultValue));
        }
      }
      if (item.noModel && decisionEvents.length) problems.push("系统字段调整不应调用模型生成决策，实际 " + decisionEvents.length + " 条");
      if (!item.noModel && focus.length && decisionEvents.length > focus.length) {
        problems.push("只点名 " + focus.length + " 个字段，模型却返回 " + decisionEvents.length + " 条决策");
      }
      const diff = (result && result.diff) || {};
      const changed = [...(diff.addedDecisions || []), ...(diff.changedDecisions || []), ...(diff.removedDecisions || [])];
      const outside = changed.filter((target) => !focusSet.has(target));
      if (outside.length) problems.push("差异里出现未点名字段：" + outside.join("、"));
      outcome = {
        key: item.key,
        elapsedMs,
        intent: intentEvent && intentEvent.payload.intent,
        focus,
        decisionEvents: decisionEvents.map((event) => event.payload.decision.targetField + ":" + event.payload.decision.decisionType),
        decisionEventTimes: decisionEvents.map((event) => event.at),
        decisions: decisions.map((entry) => entry.targetField + ":" + entry.decisionType),
        diff,
        warnings: ((result && result.warnings) || []).slice(0, 8),
        targetDecisions: decisions.filter((entry) => focusSet.has(entry.targetField)),
        findings: ((result && result.reviewFindings) || []).length,
        conflicts: ((result && result.conflicts) || []).length,
        error: (errorEvent && errorEvent.payload.error) || "",
        problems,
        pass: problems.length === 0
      };
      writeFileSync("/tmp/refine-scope-" + item.key + ".json", JSON.stringify({ baseline, body: bodyFor(group, baseline, item.text, item), outcome }, null, 2));
    } catch (err) {
      outcome = { key: item.key, elapsedMs: Date.now() - started, problems: [err.message], pass: false };
    }
    results.push(outcome);
    console.log(JSON.stringify(outcome, null, 2));
  }
  const failed = results.filter((item) => !item.pass);
  console.log("SUMMARY", JSON.stringify({ total: results.length, failed: failed.length, keys: results.map((item) => item.key + (item.pass ? ":PASS" : ":FAIL")) }));
  return failed.length === 0;
}

runCase().then((ok) => process.exit(ok ? 0 : 1)).catch((err) => { console.error(err); process.exit(2); });
