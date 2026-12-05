---
name: test-reporting
description: 汇总测试计划、执行结果、缺陷与证据，按六态口径出具任务级报告和剩余风险。
---

# test-reporting

## 输入

- `plan.json`、`cases/*/run.json`
- `analysis.md`、`defect-proposal.json`
- 运行前后指纹

## 过程

1. 统计每案例状态；缺失报告按 NOT_VERIFIED。
2. 按六态聚合：`INVALID > FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS`。
3. 写报告：
   - 任务号、appSha、harnessSha、时间、环境；
   - 计划与排除原因；
   - 逐案例结果与证据路径；
   - 缺陷清单；
   - 剩余风险与未覆盖；
   - 指纹结论。
4. 生成 `summary.json` 供编排器读取。

## 输出

- `$RWA_QA_EVIDENCE_DIR/report.md`
- `$RWA_QA_EVIDENCE_DIR/summary.json`

## 硬规则

- 无证据不写 PASS；
- 未执行不写 PASS；
- 指纹变化写 INVALID；
- 不隐藏 BLOCKED、不美化失败。
