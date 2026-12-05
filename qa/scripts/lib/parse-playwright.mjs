/**
 * Playwright JSON 报告解析。
 *
 * 关键修正（对应 P0-03）：旧实现只读 test.results[最后一条].status。
 * 实测产物里 results 可能为空数组，此时必须回落到 test.status；
 * 若 expectedStatus="passed" 却没有任何执行结果，说明"该跑却没跑"，
 * 判 notVerified —— 绝不能算 skipped，更不能算 passed。
 */

const RESULT_STATUS = {
  passed: "passed",
  failed: "failed",
  timedOut: "failed",
  interrupted: "failed"
};

const TEST_STATUS = {
  expected: "passed",
  unexpected: "failed",
  flaky: "failed"
};

function row(name, status, file, reason) {
  return { name, status, file: file || "", reason: reason || "" };
}

function annotationReason(test) {
  for (const item of test.annotations || []) {
    if (!item || !item.type) continue;
    if (item.type === "skip" || item.type === "fixme" || item.type === "fail") {
      return String(item.description || item.type);
    }
  }
  return "";
}

function classify(spec, test, file) {
  const name = spec.title || spec.file || "(未命名)";
  const last = (test.results || [])[(test.results || []).length - 1];
  const expectedSkipped = test.expectedStatus === "skipped";

  if (last && last.status) {
    const mapped = RESULT_STATUS[last.status];
    if (mapped) {
      const reason = mapped === "failed" ? String((last.error && last.error.message) || "") : "";
      return row(name, mapped, file, reason);
    }
    if (last.status === "skipped") {
      return row(name, expectedSkipped ? "skipped" : "notVerified", file,
        annotationReason(test) || (expectedSkipped ? "显式跳过" : "无执行结果"));
    }
    return row(name, "notVerified", file, "未知结果状态：" + last.status);
  }

  const mapped = TEST_STATUS[test.status];
  if (mapped) return row(name, mapped, file, mapped === "failed" ? "test.status=" + test.status : "");

  if (test.status === "skipped") {
    // results 为空 + expectedStatus=passed → 该跑没跑，不是"跳过"。
    return row(name, expectedSkipped ? "skipped" : "notVerified", file,
      annotationReason(test) || (expectedSkipped ? "显式跳过" : "results 为空且未执行"));
  }

  return row(name, "notVerified", file, "没有可用执行结果");
}

/**
 * @param {string} text playwright.json 内容
 * @returns {{cases: Array, startTime: string, errors: Array}}
 */
export function parsePlaywrightJson(text) {
  if (!text || !text.trim()) return { cases: [], startTime: "", errors: [] };
  const data = JSON.parse(text);
  const cases = [];
  const walk = (suite, inheritedFile) => {
    const file = suite.file || inheritedFile || "";
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        cases.push(classify(spec, test, spec.file || file));
      }
    }
    for (const child of suite.suites || []) walk(child, file);
  };
  for (const suite of data.suites || []) walk(suite, "");
  return {
    cases,
    startTime: (data.stats && data.stats.startTime) || "",
    errors: Array.isArray(data.errors) ? data.errors : []
  };
}
