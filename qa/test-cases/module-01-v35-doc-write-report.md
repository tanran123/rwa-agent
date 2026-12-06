# M01 V3.5 规则文档写路径报告

| 项 | 内容 |
| --- | --- |
| 补测范围 | V3.5 规则文档写路径：`risk_weight`、`data_standard`、`product_registry`、`data_mapping` |
| 测试日期 | 2026-12-06 |
| 测试环境 | QA 独立栈：Koa 8781 / `rwa_qa` |
| 自动化用例 | `qa/tests/e2e/module01-v35-doc-write.spec.js`（3 条） |
| 执行开关 | `QA_M01_V35_WRITE_TESTS=1` |
| 结果 | **2 PASS + 1 已知缺陷**（`DEF-20261206-0007`） |
| 数据影响 | 文档 revision/title 已还原；版本恢复 draft |

---

## 1. 结果

| 用例 | 内容 | 结果 |
| --- | --- | --- |
| P1-V35-01 | `risk_weight`、`data_standard`、`product_registry` 无内容变更保存 + revision +1 + 还原 | PASS |
| P1-V35-02 | 已发布版本下四类文档保存均 409 | PASS |
| P1-V35-03 | 8 份 `data_mapping` 保存 | **FAIL → DEF-20261206-0007** |

套件输出：`3 passed`（含 1 条 `test.fail` 预期失败）。

## 2. 已通过部分

### 三类文档可写

对以下三类文档执行“同内容保存”：

```text
risk_weight / STC_RISK_WEIGHT
data_standard / STC_DATA_STANDARDS
product_registry / STC_PRODUCT_REGISTRY
```

结果：

- PUT 200；
- revision +1；
- `restoreDoc` 后 revision/title 恢复；
- 版本仍为 draft。

### 已发布只读

把 HK 版本临时置为 published 后：

```text
risk_weight          409
data_standard        409
product_registry     409
data_mapping         409
```

错误包含“已发布”；revision 不变。版本已恢复 draft。

## 3. 新缺陷：DEF-20261206-0007

### 现象

8 份 `data_mapping` 文档用 V3.5 接口保存（即使内容不变）均返回 **400**：

```text
结构校验没通过：mappings[1].target_field：目标字段 product_code 不在当前分类或权重规则文档中；
mappings[4].target_field：目标字段 accounting_book 不在当前分类或权重规则文档中；
mappings[5].target_field：目标字段 reporting_date 不在当前分类或权重规则文档中；
mappings[15].target_field：目标字段 domestic_currency_exposure_flag 是派生字段（source=calc），不能建立产品字段映射；
mappings[16].target_field：目标字段 issuer_type 不在当前分类或权重规则文档中
```

### 影响

- 8 份数据映射文档无法通过 V3.5 保存；
- M04 字段映射工作台的保存能力被阻塞；
- V3.5 写路径只覆盖 risk_weight/data_standard/product_registry，data_mapping 仍不可写。

### 根因判断

- 映射文档的目标字段与当前分类/权重文档不一致；
- 其中 `domestic_currency_exposure_flag` 是派生字段（`source=calc`），不应建立产品字段映射；
- 可能是规则文档与映射文档的版本/种子不一致。

### 建议

1. 由规则/数据维护人确认这些目标字段是否应存在于当前 HK 版本；
2. 从映射文档移除派生字段映射；
3. 修正后重跑 `module01-v35-doc-write.spec.js`；
4. `P1-V35-03` 应从 `test.fail` 变为通过。

## 4. 证据

| 内容 | 路径 |
| --- | --- |
| 用例 | `qa/tests/e2e/module01-v35-doc-write.spec.js` |
| 证据 | `qa/reports/agent-tasks/M01-v35-doc-write2/` |
| 缺陷单 | `qa/handoff/inbox/DEF-20261206-0007.md` |
