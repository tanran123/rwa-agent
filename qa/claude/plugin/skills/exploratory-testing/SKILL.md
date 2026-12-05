---
name: exploratory-testing
description: 基于风险做探索性测试，发现计划外问题并转成可复现步骤与候选缺陷。
---

# exploratory-testing

## 输入

- 目标模块、`discovery.md`、已知风险点
- 已有案例与失败历史

## 过程

1. 选 3–5 个高风险路径（金额、分类、权限、空值、边界、并发）。
2. 设计探索路径：输入、操作、观察点。
3. 执行并记录：实际行为、异常、控制台错误、接口响应。
4. 发现异常时立即最小化复现。
5. 对每个发现标注：可复现 / 偶发 / 未确认。
6. 产出候选缺陷，不直接判 PASS/FAIL。

## 输出

- `$RWA_QA_EVIDENCE_DIR/exploration.md`
- 候选缺陷 → `defect-proposal.json`

## 安全边界

- 不修改代码；
- 不把“未验证”写成“通过”；
- 探索范围不得越过 QA 环境。
