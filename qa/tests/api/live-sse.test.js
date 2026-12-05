import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { env } from "../../fixtures/env.js";
import { apiHeaders, closeGroupSession, createGroupSession, getGroupSession } from "../../fixtures/api.js";
import { parseSSE, summarizeEvents } from "../../fixtures/sse.js";
import { gate } from "../../fixtures/guard.js";

const enabled = env.liveAgent && env.sessionTests;
const reason = "设置 QA_LIVE_AGENT=1 和 QA_SESSION_TESTS=1 后执行真实模型/SSE 链路";

test("真实工作流 SSE：顺序、完整性和会话结束", { timeout: 120_000 }, async (t) => {
  if (!enabled) {
    t.skip(reason);
    return;
  }
  // 写路径：必须确认被测服务连的是隔离库、运行时目录在 qa/.runtime 下。
  const guard = await gate({ requireWriteSafe: true });
  if (!guard.ok) {
    t.skip(guard.skip);
    return;
  }
  const session = await createGroupSession();
  const events = [];
  let result = null;
  try {
    const current = await getGroupSession(session.sessionId);
    const text = "本组有哪些监管字段？";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 110_000);
    const response = await fetch(env.apiBase + "/product-standard/assist/group/workflow", {
      method: "POST",
      headers: apiHeaders(),
      signal: controller.signal,
      body: JSON.stringify({
        action: "auto",
        version: env.version,
        family: env.family,
        entryIndex: Number(env.entry) || 0,
        groupId: env.group,
        exposureClasses: env.exposureClasses,
        sessionId: session.sessionId,
        cursor: current.cursor,
        intentMode: "model",
        intentHint: "",
        focusFields: [],
        messages: [{ role: "user", text }],
        text,
        currentProposal: null,
        previousProposal: null,
        currentSelections: [],
        draftStandardFields: [],
        draftMappings: [],
        draftDirty: false,
        selection: { decisions: [], fields: [], mappings: [], dictionaries: [] },
        constraints: [],
        approvalStatus: "",
        threadId: session.sessionId,
        runId: "RUN-QA-SSE-" + Date.now().toString(36).toUpperCase()
      })
    });
    assert.equal(response.status, 200);
    for await (const event of parseSSE(response)) {
      events.push(event);
      if (event.event === "result") result = event.data;
    }
    clearTimeout(timer);
    const counts = summarizeEvents(events);
    assert.ok(counts.status >= 1);
    assert.ok(counts.session >= 1);
    assert.ok(counts.intent >= 1, "缺少 intent 事件");
    assert.ok(result, "缺少 result 事件");
    assert.equal(result.intent, "answer");
    assert.equal(result.proposal, null);
    const sseDir = path.resolve(process.cwd(), env.reportDir, "sse");
    fs.mkdirSync(sseDir, { recursive: true });
    fs.writeFileSync(path.join(sseDir, "live-group-sse.json"), JSON.stringify(events, null, 2));
  } finally {
    await closeGroupSession(session.sessionId).catch(() => {});
  }
});
