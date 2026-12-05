/**
 * JUnit XML 解析，node:test 与 pytest 共用。
 *
 * 关键修正（对应 P0-03）：
 *  1. 旧实现把 xfail 和 todo 都并进 skipped —— 这里按 <skipped type="..."> 区分四种语义；
 *  2. 属性里允许出现 '>'（XML 只强制转义 '<' 和 '&'），所以不能用朴素的“排除大于号”
 *     写法扫属性，否则测试名含 "FAIL > BLOCKED" 这类文本时会被截断，用例被静默丢弃。
 */

const ATTRS = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`;

const TESTCASE_OPEN = new RegExp(String.raw`<testcase\b(${ATTRS})>`, "g");
const SKIPPED_TAG = new RegExp(String.raw`<skipped\b(${ATTRS})>`, "g");
const TESTSUITE_OPEN = new RegExp(String.raw`<testsuite\b(${ATTRS})>`);

const ENTITIES = { "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&apos;": "'", "&amp;": "&" };

function unescapeXml(value) {
  return String(value || "").replace(/&(lt|gt|quot|apos|amp);/g, (match) => ENTITIES[match] || match);
}

function attr(attrs, name) {
  const match = String(attrs || "").match(new RegExp("\\b" + name + '="([^"]*)"'));
  return match ? unescapeXml(match[1]) : "";
}

function stripSelfClosing(attrs) {
  const text = String(attrs || "");
  return { attrs: text.replace(/\/\s*$/, ""), selfClosing: /\/\s*$/.test(text) };
}

/**
 * 单条 testcase 归类。
 * 优先级：failure/error > todo > xfail > blocked(reason 前缀) > skipped > passed。
 */
export function classifyJunitCase(attrs, body) {
  const text = String(body || "");
  if (/<failure\b/.test(text) || /<error\b/.test(text)) {
    return { status: "failed", reason: attr(text, "message") };
  }
  const skipped = [...text.matchAll(SKIPPED_TAG)];
  if (skipped.length) {
    const skipAttrs = skipped[0][1] || "";
    const type = attr(skipAttrs, "type").toLowerCase();
    const message = attr(skipAttrs, "message");
    if (type === "todo") return { status: "todo", reason: message };
    if (type.includes("xfail")) return { status: "xfailed", reason: message };
    if (message.startsWith("BLOCKED:")) return { status: "blocked", reason: message };
    return { status: "skipped", reason: message };
  }
  // 少数 reporter 把 skipped 写在 testcase 的属性上。
  const onAttrs = { attrs: String(attrs || "") };
  if (/<skipped\b/.test(onAttrs.attrs)) {
    const type = attr(onAttrs.attrs, "type").toLowerCase();
    if (type === "todo") return { status: "todo", reason: attr(onAttrs.attrs, "message") };
    if (type.includes("xfail")) return { status: "xfailed", reason: attr(onAttrs.attrs, "message") };
    return { status: "skipped", reason: attr(onAttrs.attrs, "message") };
  }
  return { status: "passed", reason: "" };
}

/**
 * @param {string} text JUnit XML 内容
 * @returns {{cases: Array, timestamp: string, malformed: boolean}}
 */
export function parseJunit(text) {
  const source = String(text || "");
  if (!source.trim()) return { cases: [], timestamp: "", malformed: true };
  if (!/<testsuite\b|<testsuites\b/.test(source)) {
    return { cases: [], timestamp: "", malformed: true };
  }

  const cases = [];
  TESTCASE_OPEN.lastIndex = 0;
  let match;
  while ((match = TESTCASE_OPEN.exec(source))) {
    const parsed = stripSelfClosing(match[1]);
    const attrs = parsed.attrs;
    let body = "";
    let unclosed = false;
    if (!parsed.selfClosing) {
      const end = source.indexOf("</testcase>", TESTCASE_OPEN.lastIndex);
      if (end < 0) {
        unclosed = true;
      } else {
        body = source.slice(TESTCASE_OPEN.lastIndex, end);
        TESTCASE_OPEN.lastIndex = end + "</testcase>".length;
      }
    }
    const result = unclosed
      ? { status: "notVerified", reason: "testcase 未闭合，报告可能被截断" }
      : classifyJunitCase(attrs, body);
    cases.push({
      name: attr(attrs, "name") || "(未命名)",
      classname: attr(attrs, "classname"),
      file: attr(attrs, "file") || attr(attrs, "classname"),
      status: result.status,
      reason: result.reason || ""
    });
  }

  const root = source.match(TESTSUITE_OPEN);
  const timestamp = root ? attr(root[1], "timestamp") : "";
  return { cases, timestamp, malformed: cases.length === 0 };
}
