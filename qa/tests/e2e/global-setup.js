import { assertStackOrThrow } from "../../fixtures/guard.js";

export default async function globalSetup() {
  const details = await assertStackOrThrow({ requireWriteSafe: false });
  console.log("[QA] 栈身份校验通过：", JSON.stringify(details));
}
