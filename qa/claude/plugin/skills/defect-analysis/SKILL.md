---
name: defect-analysis
description: 对失败结果分类，生成最小复现、期望/实际、影响范围和证据索引，形成缺陷移交单。
---

# defect-analysis

## 输入

- 失败 `run.json`、`blocked.json`、日志、截图、trace
- 相关源码与规则

## 过程

1. 判断失败类别：PRODUCT / CASE / ENV / DATA / ASSERTION / UNKNOWN。
2. 做最小复现：去掉无关步骤，确认稳定复现。
3. 写期望（来源：需求/规则/oracle）与实际。
4. 评估影响：模块、页面、接口、报表、计算。
5. 给出建议排查点（文件/函数/规则），不下结论式修复方案。
6. 写 `analysis.md` 与 `defect-proposal.json`。

## 输出

- `$RWA_QA_EVIDENCE_DIR/analysis.md`
- `$RWA_QA_EVIDENCE_DIR/defect-proposal.json`

## 安全边界

- 不改 PASS/FAIL；
- ENV/DATA 不判 PRODUCT；
- 证据不足写 UNKNOWN；
- 不修改业务代码。
