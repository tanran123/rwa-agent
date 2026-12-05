/**
 * 关键用例清单。清单内的用例只要不是 passed，该套件就必须 BLOCKED，
 * 从而保证"有未执行的必要测试时，不得判定整体 PASS"。
 *
 * 名称按子串匹配，便于 reporter 拼接不同前缀。
 */

/** 无论环境如何，这些必须真的执行并通过。 */
export const REQUIRED_TESTS = {
  unit: [
    "Playwright：results 为空且 expected 为 passed 时判 notVerified",
    "JUnit：pytest.xfail 归类为 xfailed",
    "套件状态：零通过时不得判 PASS"
  ],
  api: [
    "会话创建、读取、同步、作用域校验和关闭",
    "GET 会话：非 owner 与匿名都被拒绝",
    "读取消息：非 owner 与匿名都被拒绝",
    "同步会话：非 owner 与匿名都被拒绝，scope 不匹配返回 409",
    "关闭会话：非 owner 与匿名都被拒绝",
    "MySQL 测试库包含分组会话/运行/建议和规则核心表",
    "Koa health 返回 200",
    "Flask health 返回 200",
    "服务端 SSE：基础帧",
    "前端 SSE：基础帧",
    "三方一致：基础帧"
  ],
  playwright: [
    "登录页必填校验",
    "产品工作台打开分组计划和字段决策表",
    "分组计划筛选与汇总筛选不改变提案",
    "智能助手等待态有阶段反馈和停止入口"
  ],
  python: []
};

/** live 用例只在显式开启时才纳入必测，避免把"没开 live"当成缺陷。 */
export const REQUIRED_WHEN_LIVE = {
  api: ["真实工作流 SSE：顺序、完整性和会话结束"]
};

/**
 * @param {Array<{name:string,status:string}>} cases 全部用例
 * @param {string} suite 套件名
 * @param {{liveAgent?: boolean}} options
 * @returns {string[]} 未满足的关键用例名
 */
export function missingRequired(cases, suite, { liveAgent = false } = {}) {
  const wanted = [...(REQUIRED_TESTS[suite] || [])];
  if (liveAgent) wanted.push(...(REQUIRED_WHEN_LIVE[suite] || []));
  const passed = (cases || []).filter((item) => item.status === "passed").map((item) => item.name);
  return wanted.filter((name) => !passed.some((passedName) => passedName.includes(name)));
}
