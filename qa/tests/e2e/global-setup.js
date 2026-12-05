import { assertStackOrThrow } from "../../fixtures/guard.js";

/**
 * E2E 前置：必须通过隔离校验才继续。
 *
 * 栈不可达 → 抛 IsolationError（整轮 E2E 不执行，汇总记 NOT_VERIFIED）。
 * 栈可达但身份不对（例如指着正式库/正式 output）→ 同样抛错，绝不放行。
 */
export default async function globalSetup() {
  const details = await assertStackOrThrow({ requireWriteSafe: false });
  console.log("[QA] 栈身份校验通过：", JSON.stringify(details));
}
