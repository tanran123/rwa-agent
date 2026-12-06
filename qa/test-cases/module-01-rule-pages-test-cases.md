# M01 监管规则配置 · 规则页面测试报告

| 项 | 内容 |
| --- | --- |
| 补测范围 | `/versions` 与 `/exposure-config` 之外的 M01 规则页面 |
| 页面 | 条款库、机构管理、风险权重、通用暴露分类、产品线路、信用风险缓释、决策树、规则助手 |
| 测试日期 | 2026-12-06 |
| 测试环境 | QA 独立栈：Koa 8781 / Flask 8767 / Vite 5174；数据库 `rwa_qa` |
| 只读用例 | `qa/tests/e2e/module01-rule-pages.spec.js`（8 条，**8/8 PASS**） |
| 写路径用例 | `qa/tests/e2e/module01-rule-pages-write.spec.js`（5 条，**4 PASS + 1 已知缺陷**） |
| 数据一致性用例 | `qa/tests/e2e/module01-rule-pages-data.spec.js`（7 条，**7/7 PASS**） |
| 写路径开关 | `QA_M01_RULE_WRITE_TESTS=1` |
| 数据影响 | 机构总数 3；HK 条款 1；QA-M01 临时数据 0 残留 |
| 新缺陷 | `DEF-20261206-0004` 条款新建未绑定当前草稿版本 |

---

## 1. 只读用例（8/8 PASS）

| 用例 | 页面 | 验证内容 | 数据锚点 | 结果 |
| --- | --- | --- | --- | --- |
| TC-RP-01 | `/clauses` | 条款列表、表头、搜索、空态、详情抽屉 | HK 1 条条款 | PASS |
| TC-RP-02 | `/orgs` | 机构列表、默认地区、全部地区、地区筛选、搜索、新建入口 | 3 个机构（CN/HK/MO 各 1） | PASS |
| TC-RP-03 | `/weights` | 三张权重表：权重规则、第一档银行评级、澳门评级档 | 54 / 3 / 6 行 | PASS |
| TC-RP-04 | `/generic` | 通用分类瀑布图、工具栏、节点 | 分类文档 1 份 | PASS |
| TC-RP-05 | `/exposure` | 产品页签、专属规则表头、空态 | 16 个产品；债券投资等页签 | PASS |
| TC-RP-06 | `/crm` | 缓释工具表、表头 | 5 条缓释工具 | PASS |
| TC-RP-07 | `/tree` | 决策树页签、图表 | 1 个分类页签 | PASS |
| TC-RP-08 | `/assistant` | 对话式规则配置、聊天区、输入框、播放按钮 | 4 段预置脚本 | PASS |

### 执行方式

```bash
cd qa
QA_REPORT_DIR="$PWD/reports/agent-tasks/M01-rule-pages" \
  node_modules/.bin/playwright test tests/e2e/module01-rule-pages.spec.js --reporter=list
```

结果：`8 passed (21.4s)`。

### 1.1 数据一致性（新增，7/7 PASS）

只读用例验证“页面能打开、关键元素存在”；这一组进一步验证“页面数据与接口一致”。

| 用例 | 验证内容 | 数据锚点 | 结果 |
| --- | --- | --- | --- |
| TC-RP-D01 | 条款库行数与接口一致 | HK 1 条 | PASS |
| TC-RP-D02 | 机构库行数与接口一致 | 3 个机构 | PASS |
| TC-RP-D03 | 风险权重三表行数与首行字段一致 | 54 / 3 / 6 | PASS |
| TC-RP-D04 | 产品线路页签与当前版本产品一致 | HK 8 个产品 | PASS |
| TC-RP-D05 | 缓释工具行数与接口一致 | 5 条 | PASS |
| TC-RP-D06 | 决策树页签与分类文档列表一致 | 1 个分类 | PASS |
| TC-RP-D07 | 规则助手播放脚本且不产生写请求 | 4 段脚本 | PASS |

```bash
cd qa
QA_REPORT_DIR="$PWD/reports/agent-tasks/M01-rule-pages-data" \
  node_modules/.bin/playwright test tests/e2e/module01-rule-pages-data.spec.js --reporter=list
```

结果：`7 passed (21.1s)`。

### 说明

- 机构页默认按当前会话地区（香港）筛选，所以初始显示“共 1 个机构”；点“全部地区”后显示 3 个。这是预期行为，不是缺陷。
- 产品线路页顶部还有“分类规则 / 产品线路 / 缓释”页面切换页签；产品测试必须先点产品页签（如“债券投资”），不能点页面切换页签。
- 债券投资当前没有专属规则，页面显示空态；这是数据现状，不是渲染失败。

---

## 2. 写路径用例（4 PASS + 1 已知缺陷）

| 用例 | 内容 | 结果 |
| --- | --- | --- |
| TC-RP-W01 | 机构管理：新建 → 列表可见 → 删除 | PASS |
| TC-RP-W02 | 条款库：UI 新建应绑定当前草稿版本 | **FAIL → DEF-20261206-0004** |
| TC-RP-W03 | 条款库：接口显式指定草稿版本可创建，页面可见 | PASS |
| TC-RP-W04 | 条款库：必填校验不写库 | PASS |
| TC-RP-W05 | 机构管理：同地区同名机构被拒绝 | PASS |

### 执行方式

```bash
cd qa
QA_M01_RULE_WRITE_TESTS=1 \
QA_REPORT_DIR="$PWD/reports/agent-tasks/M01-rule-pages-write" \
  node_modules/.bin/playwright test tests/e2e/module01-rule-pages-write.spec.js --reporter=list
```

结果：`5 passed (38.9s)`，其中 TC-RP-W02 为 `test.fail` 预期失败；业务结论是 **4 通过 + 1 真实缺陷**。

### 数据清理

- 机构：新建的 `QA-M01-ORG-*` 已通过 UI 删除；清理后 `org_unit` 总数 3；
- 条款：接口创建的 `QA-M01-API-CL-*` 已删除；UI 新建因 409 未落库；
- 数据库核对：`QA-M01%` 机构 0、条款 0；HK 条款仍为 1。

---

## 3. 新缺陷：DEF-20261206-0004

### 3.1 现象

在 `/clauses?jurisdiction=HK&version=HK-SA-2026.1`（当前 HK 草稿版本）点击“新建”，填写条款信息后保存：

```text
当前版本已发布，配置只读；请先撤回发布
```

保存失败，抽屉保持打开，条款未创建。

### 3.2 期望

在版本上下文中选择 `HK-SA-2026.1`（草稿）时，新建条款应保存到该草稿版本。

### 3.3 实际

- 页面加载使用 `scopeVersion=HK-SA-2026.1`；
- 但 `ClausesView.payload()` 没有带 `ruleVersion` / `version`；
- 服务端 `clauseVersionId()` 回退到“该地区最新版本”，排序为 published 优先；
- 结果选中了已发布的 HK 版本，`assertVersionWritable()` 返回 409。

### 3.4 证据

- UI 用例：TC-RP-W02（`test.fail`）
- 接口对照：TC-RP-W03 显式传 `ruleVersion: "HK-SA-2026.1"` 创建成功，说明后端能力正常，问题在前端未绑定版本
- 错误原文：`当前版本已发布，配置只读；请先撤回发布`
- 证据目录：`qa/reports/agent-tasks/M01-rule-pages-write/`

### 3.5 影响

- 业务人员无法为草稿版本新建条款；
- 条款库是规则配置的基础数据，影响规则引用、EAD/专属规则配置和后续计量；
- 用户可能误以为“草稿版本也不可编辑”。

### 3.6 建议修复

1. `ClausesView.payload()` 增加 `ruleVersion: scopeVersion.value`（或 `version`）；
2. 服务端 `clauseVersionId()` 优先使用请求体指定的版本，不要回退到已发布版本；
3. 保存失败时在表单错误区明确显示“当前版本不可写”；
4. 回归：TC-RP-W02 应从预期失败变为通过。

---

## 4. 未覆盖范围

| 范围 | 原因 | 建议 |
| --- | --- | --- |
| 风险权重写路径 | 全局权重表，影响所有版本；需要专门的数据准备/还原 | 单独 A2 批次，使用测试权重并清理 |
| 通用分类写路径 | 会改分类文档；需快照/还原 | 单独 A2 批次 |
| 产品线路写路径 | 会改产品专属规则；需按产品清理 | 单独 A2 批次 |
| 缓释写路径 | 全局缓释工具，影响计量 | 单独 A2 批次 |
| 决策树写路径 | 会改分类文档/建版本 | 高风险，需备份还原 |
| 规则助手保存 | 会生成草稿规则 | 需确认保存语义后测试 |
| 批量删除/权限 | 页面有批量删除和菜单权限 | 单独权限矩阵 |

---

## 5. 技术附录

| 项 | 路径 |
| --- | --- |
| 只读用例 | `qa/tests/e2e/module01-rule-pages.spec.js` |
| 写路径用例 | `qa/tests/e2e/module01-rule-pages-write.spec.js` |
| 只读报告 | `qa/reports/agent-tasks/M01-rule-pages/` |
| 写路径报告 | `qa/reports/agent-tasks/M01-rule-pages-write/` |
| 条款前端实现 | `client/src/view/rule/ClausesView.vue` |
| 条款服务端实现 | `server/src/ruleWrite.js`（`createClause`、`clauseVersionId`、`assertVersionWritable`） |
| 机构实现 | `client/src/view/rule/OrgsView.vue`、`server/src/ruleWrite.js`（`createOrg`/`deleteOrg`） |

> 只读用例全部通过；写路径用例中 4 条通过、1 条命中真实缺陷。未覆盖项已单列，不以只读结论替代写路径结论。
