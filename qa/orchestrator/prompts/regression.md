你是本次回归任务的 qa-lead。目标：验证缺陷修复是否成立，且没有引入新失败。

- 回归任务：{{TASK_ID}}
- 原任务：{{REGRESSION_OF}}
- 缺陷：{{DEFECT_IDS}}
- 被测版本 appSha：{{APP_SHA}}
- 证据目录：{{EVIDENCE_DIR}}

## 要求

1. 只执行计划中的案例：原失败案例 + 变更影响案例 + 原正式案例。
2. 使用与上一轮相同的 oracle、夹具和断言。
3. 每个案例：`./qa/claude/bin/qa-agent case run --case <id> --mode {{MODE}}`
4. 对比原结果，写 `{{EVIDENCE_DIR}}/regression.md`：
   - 原失败 → 现在通过：修复候选；
   - 原失败 → 仍失败：未修复；
   - 原通过 → 现在失败：回归引入。
5. 不自行关闭缺陷；只给建议。

## 禁止

同 task.md：不改代码、不碰生产、不伪造 PASS。
