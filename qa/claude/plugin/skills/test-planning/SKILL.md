---
name: test-planning
description: 把测试目标转成确定性、可追溯的测试计划，包含案例选择、排除原因、数据、顺序、风险与证据要求。
---

# test-planning

## 输入

- `discovery.md`
- `./qa/claude/bin/qa-agent store summary --module <Mxx>`
- 正式基线 / 候选基线
- 自主等级（A0–A3）

## 过程

1. 确定模式：正式（A3）、日常（A1）、写路径（A2）、只读探索（A0）。
2. 拉取模块下案例、状态、自动化能力、基线归属。
3. 按规则选择：
   - 正式：已确认/已自动化 + 在 Approved Baseline + 有自动化脚本；
   - 日常：已确认/已自动化 + 不在正式基线；
4. 每个排除项写原因：尚未确认 / 不在正式版本 / 无自动化能力 / 版本已变化。
5. 按风险等级与案例 ID 排序。
6. 定义数据准备与还原、证据要求、失败处置。
7. 落盘 `plan.json` 与 `plan.md`。

## 输出

- `$RWA_QA_EVIDENCE_DIR/plan.json`
- `$RWA_QA_EVIDENCE_DIR/plan.md`

## 安全边界

- 不执行测试；不改案例；不批准基线。
- 不编造案例 ID、接口、表名、期望值。
- 不允许静默排除；不允许为了凑数把未确认案例选进正式计划。
