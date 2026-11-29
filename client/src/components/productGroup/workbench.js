export const DECISION_OPTIONS = [
  { value: "reuse", label: "复用", tone: "reuse" },
  { value: "create", label: "新建", tone: "create" },
  { value: "default", label: "默认值", tone: "default" },
  { value: "system", label: "系统计算", tone: "system" },
  { value: "skip", label: "跳过", tone: "skip" },
  { value: "manual", label: "待人工", tone: "manual" }
];

export function normalizeDecision(type) {
  return type === "missing" ? "manual" : (type || "manual");
}

export function decisionLabel(type) {
  const item = DECISION_OPTIONS.find((option) => option.value === normalizeDecision(type));
  return item ? item.label : "待人工";
}

export function decisionTone(type) {
  const item = DECISION_OPTIONS.find((option) => option.value === normalizeDecision(type));
  return item ? item.tone : "manual";
}

export function countRows(rows) {
  const counts = { all: 0, reuse: 0, create: 0, default: 0, system: 0, skip: 0, manual: 0 };
  (rows || []).forEach((row) => {
    counts.all += 1;
    const type = normalizeDecision(row.decisionType);
    counts[type] = (counts[type] || 0) + 1;
  });
  return counts;
}

export const TYPE_LABELS = {
  string: "文本",
  number: "数值",
  boolean: "布尔",
  date: "日期",
  enum: "枚举",
  constant: "常量",
  derived: "派生",
  list: "列表"
};

export function typeLabel(type) {
  return TYPE_LABELS[type] || type || "文本";
}

export function ruleUsagesOf(field) {
  return (field && field.usedBy ? field.usedBy : []).map((rule) => ({
    code: rule.ruleId || "",
    category: rule.ruleLabel || (rule.kind === "weight" ? "权重规则" : "分类规则"),
    description: rule.note || rule.whenText || "",
    path: rule.path || "",
    whenText: rule.whenText || "",
    article: rule.article || "",
    kind: rule.kind || ""
  }));
}

export function formatClock(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}
