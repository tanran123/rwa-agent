# 银行 Bank Return 监管规则配置管理 · 未通过用例与缺陷说明

| 项 | 内容 |
| --- | --- |
| 文档性质 | 未通过用例与测试发现专项说明 |
| 被测页面 | `/versions` 银行 Bank Return 监管规则配置管理 |
| QA 模块 | M01 监管规则配置 |
| 测试日期 | 2026-12-05 |
| 测试环境 | QA 独立栈：Koa 8781 / Flask 8767 / Vite 5174；数据库 `rwa_qa` |
| 关联文档 | 只读报告 `module-01-version-management-test-cases.md`；写路径报告 `module-01-version-management-write-test-report.md` |
| 关联缺陷 | `DEF-20261205-0001` |
| 结论 | 1 条用例未通过（TC-V11）；1 个高等级真实缺陷；5 项非阻断观察项 |
| W1 补测 | 发布链路与状态机新发现见 `module-01-version-management-w1-report.md`（3 个高等级缺陷，均已验证修复） |

---

## 修复复核（2026-12-06）

| 复核项 | 结果 |
| --- | --- |
| 顺序创建重复版本编号 | **已修复**：第二次返回 400「版本编号已存在：…」 |
| 更新为重复版本编号 | **已修复**：PUT 返回 400「版本编号已存在：…」 |
| 同一天自动版本号 | **已修复**：`HK-2026.12.6` → `HK-2026.12.6-2` |
| 并发创建重复版本编号 | **已修复**：数据库唯一索引应用后，TC-V11B 3/3 轮均一个 200、一个 400 |
| 数据库唯一索引 | **已应用（2026-12-06）**：`rwa_qa.rule_version` 已有 `uk_rule_version_version (version)`；迁移前重复数据 0 |
| 只读回归 | 5/5 PASS（17.7 秒） |
| 写路径回归 | 8/8 通过（含 TC-V11B 并发） |
| 结论 | **DEF-20261205-0001 已验证修复，待人工关闭** |

### 代码与运行环境核实

- `server/src/ruleWrite.js` 已增加 `assertVersionUnique()`，创建/更新时先查版本编号；
- `server/src/ruleWrite.js` 已增加 `uniqueAutoVersion()`，同一天同地区自动追加 `-2`、`-3`；
- `sql/001_schema.sql` 已增加 `UNIQUE KEY uk_rule_version_version (version)`；
- `rwa_qa` 已于 2026-12-06 手工执行 `ALTER TABLE rule_version ADD UNIQUE KEY uk_rule_version_version (version)`；
- 仓库仍没有正式的数据库迁移脚本，生产/预发/其他 QA 库需要补同样的迁移。

### 并发残留风险

应用层校验是“先查再插”，两个请求同时执行时可能都查到“不存在”，然后都插入成功；顺序请求才会被应用层拦截。加上数据库唯一索引后，第二个插入会触发 `uk_rule_version_version`，接口映射为 400。2026-12-06 迁移后 TC-V11B 3/3 轮通过。

### 复核证据

- `qa/reports/agent-tasks/ADHOC-versions-retest/retest.json`
- `qa/reports/agent-tasks/VER-migration-retest/migration-evidence.json`
- 写路径回归：`qa/reports/agent-tasks/VER-migration-retest/`
- 只读回归：`qa/reports/agent-tasks/VER-retest-readonly/`
- 回归用例：`qa/tests/e2e/versions-write.spec.js` · TC-V11 / TC-V11B

### 其他观察项复核

| 编号 | 状态 | 说明 |
| --- | --- | --- |
| OBS-W01 自动版本号日期粒度 | **已修复** | 实测 `HK-2026.12.6` / `HK-2026.12.6-2` |
| OBS-01 `EMPTY` 未中文化 | **未修复** | `client/src/utils/versionText.js` 仍未映射 `EMPTY` |
| OBS-02 版本编号截断 | **未修复** | `.dl-code` 仍无 `title`，列宽仍为 10% |
| OBS-03 删除文案不一致 | **主要入口已修复** | 行内删除文案已包含规则文档/快照/任务；旧的 `remove()` 抽屉文案仍保留旧版本 |
| OBS-04 与 UI 改造清单差异 | **未变更** | 设计目标差异，不是功能缺陷 |


---

## 0. 总览

本轮一共执行 **12 条用例**：

| 范围 | 用例数 | 通过 | 未通过 |
| --- | ---: | ---: | ---: |
| 只读功能（列表、筛选、搜索、新建入口、维护入口） | 5 | 5 | 0 |
| 写路径（新建保存、必填、发布阻断、停用/启用、删除、引用保护、重复编号） | 7 | 6 | **1** |
| 合计 | 12 | 11 | **1** |

- **未通过用例**：TC-V11 重复版本编号被拒绝。
- **真实缺陷**：`DEF-20261205-0001` 版本编号可以重复创建（严重度：高）。
- **非阻断观察项**：OBS-W01、OBS-01、OBS-02、OBS-03、OBS-04。

---

# 一、未通过用例：TC-V11 重复版本编号被拒绝

## 1.1 基本信息

| 项 | 内容 |
| --- | --- |
| 用例编号 | TC-V11 |
| 用例名称 | 重复版本编号被拒绝 |
| 所属范围 | `/versions` 银行 Bank Return 监管规则配置管理 · 写路径 |
| 优先级 | P0 |
| 类型 | 写路径 / 数据完整性 |
| 对应需求 | `M01-FR-VER-11`（本次梳理建议编号）/ `M01-TP-VER-11`；父需求 `M01-BR-001` |
| 业务目的 | 版本编号是业务识别版本的唯一口径，不能被两个版本同时使用 |
| 执行结果 | **FAIL** |
| 关联缺陷 | `DEF-20261205-0001` |

## 1.2 业务背景

版本编号（例如 `HK-SA-2026.1`）不是页面上的普通文本，它是后续所有业务数据的关联键：

- 规则文档用 `rule_version` 记录自己属于哪一版；
- 产品注册用 `rule_version` 记录适用版本；
- EAD 配置、专属规则用 `version` 关联；
- 计量批次用 `version` 记录当时使用的规则版本；
- 任务用 `rule_version_id` 和版本字符串关联。

如果两个版本使用同一个版本编号，后续查询“这一版规则是什么”“这个批次用的哪一版”就无法确定唯一对象。

## 1.3 前置条件与测试数据

- QA 独立栈：Koa 8781 / Flask 8767 / Vite 5174；
- 数据库 `rwa_qa`；
- 测试开关 `QA_VERSION_WRITE_TESTS=1`；
- 测试数据全部使用 `QA-版本管理-` 名称前缀和 `rv-qa-` 内部编号前缀；
- 测试前版本总数 8（业务版本），测试后仍为 8。

## 1.4 操作步骤（实际执行）

1. 创建版本 A：
   - 内部编号 `rv-qa-dup-a-…`
   - 版本编号 `QA-DUP-…`
   - 名称 `QA-版本管理-DUP-A-…`
2. 创建版本 B：
   - 内部编号 `rv-qa-dup-b-…`（不同）
   - 名称 `QA-版本管理-DUP-B-…`（不同）
   - **版本编号与 A 完全相同**
3. 查看两次创建的接口返回；
4. 查询版本列表，检查同一版本编号是否出现多条；
5. 清理 A、B 两条测试数据，并核对无残留。

## 1.5 预期结果与实际结果

| 项 | 预期 | 实际 |
| --- | --- | --- |
| 第一次创建 A | 200，创建成功 | 200，创建成功 |
| 第二次创建 B | **400，提示“版本编号已存在”** | **200，创建成功** |
| 版本列表 | 同一版本编号只有 1 条 | **同一版本编号出现 2 条** |
| 数据完整性 | 版本编号唯一 | 被破坏 |

自动化断言失败原文：

```text
Expected: 400
Received: 200
at versions-write.spec.js:210
```

最终执行结果：

```text
✘ TC-V11 重复版本编号被拒绝（已知缺陷） (1.6s)
7 passed (33.1s)
```

说明：最终用例使用 Playwright 的 `test.fail` 标注为“已知缺陷”，所以套件把它计为预期失败、整体退出码为 0；业务结论仍然是 **6 条通过 + 1 条真实失败**。

## 1.6 证据

接口证据 `duplicate-version-evidence.json`：

```json
{
  "requestA": { "status": 200 },
  "requestB": { "status": 200 },
  "duplicateVersion": "QA-DUP-mxak9kl0",
  "duplicates": [
    { "id": "rv-qa-dup-a-mxak9kl0", "version": "QA-DUP-mxak9kl0", "status": "draft" },
    { "id": "rv-qa-dup-b-mxak9kl0", "version": "QA-DUP-mxak9kl0", "status": "draft" }
  ],
  "conclusion": "服务端允许重复版本编号"
}
```

页面证据：

![重复版本编号](images/module-01-version-management/06-重复版本编号.png)

截图里可以看到：搜索 `QA-DUP-…` 后，列表同时出现两行，版本编号相同，内部编号不同。

证据路径：

- `qa/reports/agent-tasks/ADHOC-versions-write/duplicate-version-evidence.json`
- `qa/test-cases/images/module-01-version-management/06-重复版本编号.png`
- `qa/reports/agent-tasks/ADHOC-versions-write/playwright.json`
- `qa/tests/e2e/versions-write.spec.js` · TC-V11

## 1.7 为什么这是产品缺陷，不是测试或环境问题

已排除以下可能：

| 可能原因 | 排查结论 |
| --- | --- |
| 测试环境不是 QA 库 | `/health/qa` 返回 `db=rwa_qa`，Flask runtime 在 `qa/.runtime`，`problems: []` |
| 测试数据是业务数据 | 两条记录都是 `QA-版本管理-` 测试前缀，执行后已清理 |
| 接口假成功 | 两次都返回 200；`GET /api/rule-versions` 实际返回两条同版本编号记录 |
| 测试断言写错 | 业务规则要求版本编号唯一；断言期望 400 符合规则 |
| 前端缓存/重复渲染 | 证据来自接口返回的列表，不是页面 DOM 重复 |
| 测试构造错误 | 最初一版用例复用了已被前一条用例删除的基线，导致误判；修正为“同一用例内先创建 A，再创建同版本编号的 B”，复现稳定，确认是真实缺陷 |

## 1.8 根因（代码核实）

### 根因 1：数据库没有版本编号唯一约束

`sql/001_schema.sql` 的 `rule_version` 表：

```sql
CREATE TABLE rule_version (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  jurisdiction CHAR(2) NOT NULL,
  version VARCHAR(40) NOT NULL,
  ...
  KEY idx_rule_version_jur (jurisdiction, status),
  KEY idx_rule_version_framework (framework, config_status)
)
```

只有 `id` 主键，没有 `UNIQUE(version)`，也没有 `UNIQUE(jurisdiction, version)`。

### 根因 2：创建/更新接口没有前置校验

`server/src/ruleWrite.js` 的 `createRuleVersion` / `updateRuleVersion`：

- 只校验字段格式、地区是否存在、`id` 是否重复；
- 没有查询“同版本编号是否已存在”；
- `write(..., "版本编号已存在")` 这个兜底文案只在数据库主键冲突时触发，而主键是 `id`，不是 `version`。

### 根因 3：页面也依赖自动编号

新建表单自动生成 `地区-年.月.日` 形式的版本编号，页面不要求用户输入版本编号。因此：

- 同一地区同一天创建第二个版本，会自动得到相同版本编号；
- 当前服务端不拦，直接创建成功；
- 一旦后续加唯一约束，同一天第二次新建会失败，需要同时调整自动编号规则（见 OBS-W01）。

## 1.9 业务影响（具体场景）

假设香港分行有两个人在同一天各新建一版规则：

1. 两人都得到版本编号 `HK-2026.12.5`；
2. 系统里出现两条 `HK-2026.12.5` 记录；
3. 之后配置规则文档时，`rule_document.rule_version = 'HK-2026.12.5'`，无法区分是 A 还是 B；
4. 建立计量批次时，`measure_batch.version = 'HK-2026.12.5'`，审计无法确定用的是哪一版；
5. 任务、EAD、产品注册等按版本字符串查询时，可能返回多条或取到错误版本；
6. 监管报送和审计追溯失去唯一依据。

这不是“页面不好看”的问题，而是**规则版本主数据的唯一性问题**，会影响下游计量和审计。

## 1.10 严重度判断

| 维度 | 判断 |
| --- | --- |
| 严重度 | **高（HIGH）** |
| 是否阻断发布 | **建议修复后再上线版本管理写路径** |
| 触发概率 | 中高：同一地区同一天多人新建时，自动编号会天然冲突 |
| 影响范围 | 规则文档、产品、EAD、专属规则、任务、计量批次、审计追溯 |
| 是否可绕过 | 业务上无法可靠绕过；只能靠人工避免同一天同地区建两版 |

没有定为“致命”，是因为它不会导致系统崩溃或数据立即丢失；但它会持续产生歧义数据，越晚修复清理成本越高。

## 1.11 修复建议

### 方案 A（推荐）：全局唯一 `version`

```sql
ALTER TABLE rule_version ADD UNIQUE KEY uk_rule_version (version);
```

理由：版本编号本身带地区前缀（`CN-` / `HK-` / `MO-`），业务上应全局唯一；下游大量按 `version` 字符串关联，全局唯一最安全。

### 方案 B：`(jurisdiction, version)` 唯一

```sql
ALTER TABLE rule_version ADD UNIQUE KEY uk_rule_jur_version (jurisdiction, version);
```

仅当业务明确允许“不同地区复用同一个版本编号”时采用。即使采用 B，也要确认下游按 `version` 单独查询的地方是否需要同时带地区条件。

### 配套修改

1. 创建/更新接口前置查询版本编号，返回 400 “版本编号已存在”；
2. 数据库唯一约束作为最后防线；
3. 迁移前扫描 `rule_version` 中已有重复版本号，按业务口径改名或合并；
4. 前端表单把后端 400 文案展示到表单错误区；
5. 自动版本号增加序号或时间，或允许维护人确认/修改版本编号（OBS-W01）。

## 1.12 修复后的回归验收

```bash
cd qa
QA_VERSION_WRITE_TESTS=1 \
QA_REPORT_DIR="$PWD/reports/agent-tasks/ADHOC-versions-write" \
  node_modules/.bin/playwright test tests/e2e/versions-write.spec.js
```

验收标准：

1. `TC-V11` 从“预期失败”变为真正通过；
2. 移除用例上的 `test.fail(true, ...)` 标注；
3. 第二次创建返回 400，列表中同一版本编号只有一条；
4. 增加一条并发创建用例，验证两个请求同时创建同一版本编号时只有一个成功；
5. 迁移脚本能在有重复数据的库上正确检测并阻止加约束，直到数据清理完成。

---

# 二、其他发现（未通过之外的观察项）

## 2.1 OBS-W01 · 自动版本号的日期粒度与唯一性冲突

| 项 | 内容 |
| --- | --- |
| 现象 | 新建版本自动生成 `地区-年.月.日`，例如 `HK-2026.12.5`；页面不提供版本编号输入 |
| 证据 | `client/src/view/rule/RuleWorkbenchView.vue` 的 `autoVersion()`；TC-V06 新建截图 |
| 业务影响 | 一旦按 1.11 增加唯一约束，同一天同一地区第二次新建会直接冲突；多人协作时更容易发生 |
| 建议 | 自动编号加序号或时间（如 `HK-2026.12.5-2`），或允许维护人确认/修改版本编号 |
| 严重度 | 中（与 DEF-20261205-0001 修复绑定） |

## 2.2 OBS-01 · 配置状态显示英文 `EMPTY`

| 项 | 内容 |
| --- | --- |
| 现象 | 8 个版本中有 4 行配置状态显示 `EMPTY`（CN 修订送审稿、HK 已停用、MO 征求意见稿、MO 历史版） |
| 证据 | 只读报告截图 01；`client/src/utils/versionText.js` 的状态映射没有 `EMPTY` |
| 业务影响 | 业务人员不知道 `EMPTY` 代表“未配置”，容易误读为异常或空数据 |
| 建议 | 映射为“未配置”或产品确认的中文名，与 UI 改造清单“统一状态语言”一致 |
| 严重度 | 低（文案/体验） |

## 2.3 OBS-02 · 版本编号列被截断且无悬浮提示

| 项 | 内容 |
| --- | --- |
| 现象 | 1440px 下长编号显示为 `CN-SA-2026....`、`MO-SA-2026....`，看不到完整编号 |
| 证据 | 只读报告截图 01、写路径缺陷截图 06；`.dl-code` 没有 `title` |
| 业务影响 | 同前缀版本难以辨认；业务人员可能选错版本 |
| 建议 | 加宽“版本编号”列，或给编号加悬浮显示完整值 |
| 严重度 | 低（体验） |

## 2.4 OBS-03 · 删除确认文案与后端保护范围不一致

| 项 | 内容 |
| --- | --- |
| 现象 | 前端提示“被产品、EAD、专属规则或计量批次引用的版本删不掉”；后端还检查规则文档、配置快照、计量任务 |
| 证据 | `client/src/view/rule/VersionsView.vue` 的 `removeRow`；`server/src/ruleWrite.js` 的 `deleteRuleVersion` |
| 业务影响 | 用户可能按前端提示判断“可以删”，实际被后端拒绝；不会误删，但提示不完整 |
| 建议 | 统一前后端文案，或改为“被引用时由系统提示具体原因” |
| 严重度 | 低（文案） |
| 说明 | 这是代码对照发现；本轮没有通过 UI 删除“被引用的业务版本”做端到端验证，避免误删业务数据 |

## 2.5 OBS-04 · 与 UI 改造清单的目标形态存在差异

| 项 | 内容 |
| --- | --- |
| 现象 | UI 改造清单 §01 建议“版本总数 / 已发布 / 配置异常 / 最近发布”指标条，§30 建议编号步骤表单；当前是“已发布 / 草稿 / 总计”汇总和单页新建表单 |
| 证据 | `docs/监管规则配置管理-UI改造清单.md` §01、§30；只读报告截图 01、04 |
| 业务影响 | 不影响当前功能；如果改造清单是验收依据，需要确认这些目标是否仍要求实现 |
| 建议 | 由产品确认改造清单优先级；若要求实现，另立改造任务 |
| 严重度 | 低（设计目标差异，不是功能失败） |

---

# 三、对版本管理模块的总体结论

## 3.1 已经验证通过的部分

- 版本列表、汇总、地区筛选、搜索、空态；
- 新建入口、维护入口；
- 新建保存、必填校验；
- 发布前校验阻断；
- 停用/启用；
- 删除未引用版本；
- 删除引用保护（服务端）。

## 3.2 当前不能签字通过的部分

**版本编号唯一性不成立（DEF-20261205-0001）。**

这意味着“版本管理”里最核心的主数据唯一口径没有满足。建议：

1. 先修复版本编号唯一性；
2. 修复后重跑 `versions-write.spec.js`；
3. 再补发布成功、撤回、已发布只读、并发创建；
4. 最后再给版本管理模块出正式验收结论。

## 3.3 未覆盖、不能算通过的部分

- 发布成功与发布快照生成；
- 撤回发布；
- 已发布版本工作台只读（`M01-TP-13`）；
- 通过 UI 删除被引用版本；
- 并发创建；
- 权限、菜单、角色；
- 性能、响应式、无障碍。

这些在写路径报告第 7 章已单列，不能拿本轮只读/写路径结果替代。

---

# 四、证据索引

| 内容 | 路径 |
| --- | --- |
| 只读业务报告 | `qa/test-cases/module-01-version-management-test-cases.md` |
| 写路径业务报告 | `qa/test-cases/module-01-version-management-write-test-report.md` |
| 缺陷移交单 | `qa/handoff/inbox/DEF-20261205-0001.md` |
| 重复版本证据 JSON | `qa/reports/agent-tasks/ADHOC-versions-write/duplicate-version-evidence.json` |
| 重复版本截图 | `qa/test-cases/images/module-01-version-management/06-重复版本编号.png` |
| 写路径自动化用例 | `qa/tests/e2e/versions-write.spec.js` |
| 写路径 Playwright 报告 | `qa/reports/agent-tasks/ADHOC-versions-write/` |
| 数据库表定义 | `sql/001_schema.sql:120-146` |
| 创建/更新版本实现 | `server/src/ruleWrite.js:168-220` |

---

> 一句话总结：**“版本编号唯一”已完成应用层 + 数据库层修复；顺序和并发回归均通过，DEF-20261205-0001 待人工关闭。**
