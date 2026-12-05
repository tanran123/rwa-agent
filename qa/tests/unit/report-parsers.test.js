/**
 * 报告解析与状态机自测。
 *
 * 这些用例不依赖任何服务、数据库或文件产物，是 P0-03 的可回归基线：
 * 改坏状态机或解析规则，这里必须先红。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { parsePlaywrightJson } from "../../scripts/lib/parse-playwright.mjs";
import { parseJunit, classifyJunitCase } from "../../scripts/lib/parse-junit.mjs";
import { countCases, suiteState, aggregateState, incompleteRatio } from "../../scripts/lib/status.mjs";
import { missingRequired } from "../../scripts/lib/required.mjs";
import { isStale, newRunId } from "../../scripts/lib/run-context.mjs";

function playwrightFixture(tests) {
  return JSON.stringify({
    stats: { startTime: "2026-12-01T00:00:00.000Z", duration: 1000 },
    errors: [],
    suites: [{ title: "root", file: "a.spec.js", specs: tests.map((item) => ({ title: item.title, tests: [item.test] })) }]
  });
}

const only = (text) => parsePlaywrightJson(text).cases;

test("Playwright：results 为空且 expected 为 passed 时判 notVerified", () => {
  const text = playwrightFixture([
    { title: "应该跑但没跑", test: { status: "skipped", expectedStatus: "passed", results: [], annotations: [] } }
  ]);
  const [item] = only(text);
  assert.equal(item.status, "notVerified");
  // 这是最关键的回归点：该跑没跑，绝不能算 skipped，更不能算 passed。
  assert.notEqual(item.status, "skipped");
  assert.notEqual(item.status, "passed");
});

test("Playwright：expectedStatus=skipped 的显式跳过记为 skipped", () => {
  const text = playwrightFixture([
    { title: "按条件跳过", test: { status: "skipped", expectedStatus: "skipped", results: [], annotations: [{ type: "skip", description: "环境未就绪" }] } }
  ]);
  const [item] = only(text);
  assert.equal(item.status, "skipped");
  assert.match(item.reason, /环境未就绪/);
});

test("Playwright：正常执行结果被正确分类", () => {
  const cases = only(playwrightFixture([
    { title: "通过", test: { status: "expected", expectedStatus: "passed", results: [{ status: "passed" }], annotations: [] } },
    { title: "失败", test: { status: "unexpected", expectedStatus: "passed", results: [{ status: "failed", error: { message: "断言失败" } }], annotations: [] } },
    { title: "超时", test: { status: "unexpected", expectedStatus: "passed", results: [{ status: "timedOut" }], annotations: [] } }
  ]));
  assert.deepEqual(cases.map((item) => item.status), ["passed", "failed", "failed"]);
  assert.match(cases[1].reason, /断言失败/);
});

test("JUnit：pytest.xfail 归类为 xfailed", () => {
  const xml = `<testsuites><testsuite name="pytest" timestamp="2026-12-01T00:00:00+08:00">
    <testcase classname="t" name="已知边界" time="0.001"><skipped type="pytest.xfail" message="规则兜底已知边界" /></testcase>
    <testcase classname="t" name="正常" time="0.001" />
  </testsuite></testsuites>`;
  const parsed = parseJunit(xml);
  assert.deepEqual(parsed.cases.map((item) => item.status), ["xfailed", "passed"]);
  assert.equal(parsed.timestamp, "2026-12-01T00:00:00+08:00");
});

test("JUnit：node:test 的 todo 与 skipped 分开统计", () => {
  const xml = `<testsuites><testsuite>
    <testcase name="待办"><skipped type="todo" message="true"/></testcase>
    <testcase name="跳过"><skipped type="skipped" message="设置 QA_DB_TESTS=1 后执行"/></testcase>
    <testcase name="受阻"><skipped type="skipped" message="BLOCKED: 测试库不可达"/></testcase>
  </testsuite></testsuites>`;
  const parsed = parseJunit(xml);
  assert.deepEqual(parsed.cases.map((item) => item.status), ["todo", "skipped", "blocked"]);
});

test("JUnit：failure/error 记为 failed", () => {
  assert.equal(classifyJunitCase("", '<failure message="boom"/>').status, "failed");
  assert.equal(classifyJunitCase("", '<error message="kaboom"/>').status, "failed");
  assert.equal(classifyJunitCase("", "").status, "passed");
});

test("JUnit：空文件或无法解析时不返回伪造的通过", () => {
  assert.deepEqual(parseJunit("").cases, []);
  assert.equal(parseJunit("<html>not xml</html>").malformed, true);
  assert.deepEqual(parseJunit("not xml").cases, []);
});

test("套件状态：零通过时不得判 PASS", () => {
  // 实测复现的原始缺陷：11 条全部未执行，旧实现判 PASS。
  const counts = countCases(Array.from({ length: 11 }, () => ({ name: "x", status: "notVerified" })));
  assert.equal(counts.passed, 0);
  assert.notEqual(suiteState(counts, {}), "PASS");
  assert.equal(suiteState(counts, {}), "NOT_VERIFIED");
});

test("套件状态：部分跳过判 PARTIAL，关键用例缺失判 BLOCKED", () => {
  const partial = countCases([
    { name: "a", status: "passed" },
    { name: "b", status: "skipped" }
  ]);
  assert.equal(suiteState(partial, {}), "PARTIAL");

  const blocked = countCases([
    { name: "a", status: "passed" },
    { name: "b", status: "skipped" }
  ]);
  assert.equal(suiteState(blocked, { criticalMissing: ["会话创建"] }), "BLOCKED");
});

test("套件状态：全通过才是 PASS，失败优先于一切", () => {
  const allPass = countCases([{ name: "a", status: "passed" }, { name: "b", status: "passed" }]);
  assert.equal(suiteState(allPass, {}), "PASS");
  assert.equal(suiteState(allPass, { stale: true }), "NOT_VERIFIED");

  const failed = countCases([{ name: "a", status: "passed" }, { name: "b", status: "failed" }]);
  assert.equal(suiteState(failed, { criticalMissing: ["x"], stale: true }), "FAIL");
});

test("套件聚合：FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS", () => {
  assert.equal(aggregateState(["PASS", "PARTIAL"]), "PARTIAL");
  assert.equal(aggregateState(["PASS", "PARTIAL", "NOT_VERIFIED"]), "NOT_VERIFIED");
  assert.equal(aggregateState(["PASS", "NOT_VERIFIED", "BLOCKED"]), "BLOCKED");
  assert.equal(aggregateState(["PASS", "BLOCKED", "FAIL"]), "FAIL");
  assert.equal(aggregateState(["PASS", "PASS"]), "PASS");
});

test("套件聚合：含未通过用例时 incompleteRatio 大于 0", () => {
  const counts = countCases([{ name: "a", status: "passed" }, { name: "b", status: "todo" }]);
  assert.equal(incompleteRatio(counts), 0.5);
  assert.equal(incompleteRatio({ total: 0 }), 1);
});

test("关键用例：被跳过即视为缺失，通过则满足", () => {
  const cases = [
    { name: "会话创建、读取、同步、作用域校验和关闭", status: "skipped" },
    { name: "Koa health 返回 200", status: "passed" }
  ];
  const missing = missingRequired(cases, "api", { liveAgent: false });
  assert.ok(missing.includes("会话创建、读取、同步、作用域校验和关闭"));
  assert.ok(!missing.includes("Koa health 返回 200"));
});

test("关键用例：live 用例只在显式开启时才纳入必测", () => {
  const missingOff = missingRequired([], "api", { liveAgent: false });
  assert.ok(!missingOff.some((name) => name.includes("真实工作流 SSE")));
  const missingOn = missingRequired([], "api", { liveAgent: true });
  assert.ok(missingOn.some((name) => name.includes("真实工作流 SSE")));
});

test("时效：早于本轮起始的报告判为过期", () => {
  const runStart = Date.parse("2026-12-01T10:00:00Z");
  assert.equal(isStale("2026-12-01T09:59:00Z", runStart), true);
  assert.equal(isStale("2026-12-01T10:00:04Z", runStart), false);
  assert.equal(isStale("", runStart), true);
  assert.equal(isStale("not-a-date", runStart), true);
  assert.equal(isStale("2026-12-01T10:00:00Z", NaN), true);
});

test("运行上下文：runId 唯一且格式稳定", () => {
  const a = newRunId(new Date("2026-12-01T10:00:00Z"));
  const b = newRunId(new Date("2026-12-01T10:00:00Z"));
  assert.match(a, /^RUN-\d{14}-[A-Z0-9]{4}$/);
  assert.notEqual(a, b);
});

test("JUnit：属性值里含 '>' 时不得截断用例", () => {
  // XML 只强制转义 '<' 和 '&'，node:test 会把 "A > B" 原样写进 name 属性。
  const xml = `<testsuites><testsuite>
    <testcase name="套件聚合：FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS" time="0.1"/>
    <testcase name="普通用例" time="0.1"/>
  </testsuite></testsuites>`;
  const parsed = parseJunit(xml);
  assert.equal(parsed.cases.length, 2);
  assert.equal(parsed.cases[0].name, "套件聚合：FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS");
  assert.equal(parsed.cases[0].status, "passed");
});

test("JUnit：未闭合的 testcase 不伪造通过", () => {
  const xml = `<testsuites><testsuite><testcase name="被截断"`;
  const parsed = parseJunit(xml);
  assert.equal(parsed.cases.length, 0);
  assert.equal(parsed.malformed, true);
});
