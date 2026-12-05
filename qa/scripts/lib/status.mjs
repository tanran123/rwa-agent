/**
 * 套件状态与用例分类的唯一来源。纯函数，不做任何 IO，便于单测。
 *
 * 设计要点：只有"全部执行且全部通过"才是 PASS。任何 skipped / todo / xfailed /
 * notVerified / blocked 都会让状态降级，不会被折算成通过。
 */

/** 用例分类。与报告里的 six-state 一一对应。 */
export const CASE = {
  passed: "passed",
  failed: "failed",
  skipped: "skipped",
  todo: "todo",
  xfailed: "xfailed",
  blocked: "blocked",
  notVerified: "notVerified"
};

/** 套件状态优先级：FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS。 */
const RANK = { PASS: 0, PARTIAL: 1, NOT_VERIFIED: 2, BLOCKED: 3, FAIL: 4 };

export function worstState(left, right) {
  const a = RANK[left] ?? 0;
  const b = RANK[right] ?? 0;
  return a >= b ? left : right;
}

export function aggregateState(states) {
  if (!states.length) return "NOT_VERIFIED";
  return states.reduce((acc, item) => worstState(acc, item), "PASS");
}

export function emptyCounts() {
  return {
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    todo: 0,
    xfailed: 0,
    blocked: 0,
    notVerified: 0
  };
}

/** 把用例数组汇总成计数。未知分类一律计入 notVerified，绝不静默丢弃。 */
export function countCases(cases) {
  const counts = emptyCounts();
  for (const item of cases || []) {
    counts.total += 1;
    const key = CASE[item && item.status] || "notVerified";
    counts[key] += 1;
  }
  return counts;
}

/**
 * 单套件状态判定。
 *
 * @param {object} counts        countCases 的产出
 * @param {object} options
 * @param {string[]} options.criticalMissing 关键用例未通过的名字
 * @param {boolean} options.stale            报告早于本轮起始
 */
export function suiteState(counts, { criticalMissing = [], stale = false } = {}) {
  if (counts.failed > 0) return "FAIL";
  if (stale) return "NOT_VERIFIED";
  if (counts.total === 0) return "NOT_VERIFIED";
  // 环境不可用（blocked）或关键用例没通过 → BLOCKED，优先级高于"零通过"。
  if (counts.blocked > 0 || criticalMissing.length > 0) return "BLOCKED";
  // 一条都没通过且不是环境原因，不能叫 PASS，也不能叫 PARTIAL。
  if (counts.passed === 0) return "NOT_VERIFIED";
  const incomplete = counts.skipped + counts.todo + counts.xfailed + counts.notVerified;
  if (incomplete > 0) return "PARTIAL";
  return "PASS";
}

/** 未执行/未通过占全部用例的比例。用于报告里的 skipRatio。 */
export function incompleteRatio(counts) {
  if (!counts.total) return 1;
  const incomplete = counts.total - counts.passed;
  return Number((incomplete / counts.total).toFixed(4));
}

export const SKIP_RATIO_LIMIT = 0.2;
