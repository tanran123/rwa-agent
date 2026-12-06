# 银行 Bank Return 监管规则配置管理 · W1 发布链路与状态机补测报告

| 项 | 内容 |
| --- | --- |
| 补测范围 | W1：发布成功、已发布只读、撤回、直接停用、API 绕过、任务创建约束、删除引用全类型、并发重复 |
| 被测页面 | `/versions` 银行 Bank Return 监管规则配置管理 |
| 测试日期 | 2026-12-06 |
| 测试环境 | QA 独立栈：Koa 8781 / Flask 8767 / Vite 5174；数据库 `rwa_qa` |
| 自动化用例 | `qa/tests/e2e/versions-w1.spec.js`（9 条） |
| 执行开关 | `QA_VERSION_W1_TESTS=1` |
| 执行结果 | **8 条通过；1 条 BLOCKED（TC-V13）** |
| 套件结果 | `8 passed (32.8s)`、`1 skipped` |
| 数据影响 | 测试版本全部清理；版本总数 8；无引用残留 |
| 关联缺陷 | `DEF-20261206-0001`、`-0002`、`-0003`（均已验证修复，待人工关闭） |

> 重要说明：本轮用“临时版本 + 合成已发布快照”验证只读、撤回、停用逻辑，**不代表真实发布成功**。TC-V13 因 QA 库没有完整配置版本而 BLOCKED；TC-V11B 已在数据库唯一索引迁移后通过。

---

## 1. 结果总览

| 用例 | 结果 | 说明 |
| --- | --- | --- |
| TC-V13 发布成功与发布快照 | **BLOCKED** | QA 库没有完整配置、能通过校验的可发布测试版本 |
| TC-V14 已发布版本必须只读 | **PASS** | 原 `DEF-20261206-0001` 已修复：接口 409、页面不显示编辑按钮 |
| TC-V15 撤回发布 | **PASS** | 状态 draft、配置状态 CONFIGURING、快照 SUPERSEDED、快照 ID 清空 |
| TC-V16 直接停用已发布版本 | **PASS** | 原 `DEF-20261206-0002` 已修复：停用同时撤回快照 |
| TC-V16b 已被取代版本停用/恢复 | **PASS（观察项）** | superseded → disabled → draft 可完成，是否允许需业务确认 |
| TC-V17 API 直接创建/更新为 published | **PASS** | 原 `DEF-20261206-0003` 已修复：创建/更新 published 均返回 400 |
| TC-V20 未发布版本不能创建正式任务 | **PASS** | 返回 400，提示未发布/缺少快照/配置不完整 |
| TC-V19 删除引用保护全类型 | **PASS** | 7 类引用全部返回 400“引用” |
| TC-V11B 并发重复版本编号 | **PASS** | 数据库唯一索引已迁移；3/3 轮一个 200、一个 400 |

实际业务结论：**8 条通过、1 条阻塞**。此前 3 个高等级状态机/数据完整性缺陷均已验证修复；唯一剩余阻塞是 TC-V13（缺少完整配置的可发布测试版本）。

---

## 2. 数据与安全约束

| 约束 | 做法 |
| --- | --- |
| 显式开关 | 必须 `QA_VERSION_W1_TESTS=1` |
| 只操作测试版本 | 名称 `QA-W1-` 前缀，内部编号 `rv-qa-w1-` 前缀 |
| 不碰业务版本 | 不发布、不停用、不删除任何已有 8 个业务版本 |
| 合成已发布状态 | 临时版本 + 直接插入 PUBLISHED 快照 + 更新 rule_version，仅用于验证状态机 |
| 清理 | 每条用例 `finally` + `afterAll` 前缀兜底；删除快照、引用和版本 |
| 执行后核对 | 版本总数 8；W1 测试版本 0；7 类引用残留 0 |

---

## 3. 逐用例说明

### TC-V13 发布成功与发布快照（BLOCKED）

**业务目的**：完整配置的草稿版本应能发布，生成正式快照，并进入只读。

**前置条件**：存在一个完整配置、校验通过的可发布测试版本。

**实际结果**：

- QA 库 3 个草稿版本校验均失败：
  - `CN-SA-2026.1-review`：5 个错误；
  - `HK-SA-2026.1`：229 个错误；
  - `MO-SA-2026.2-draft`：5 个错误；
- 3 个已发布版本校验也失败，且都没有 `publishedSnapshotId`；
- 没有 `rv-qa-` 前缀的完整测试版本。

**结论**：**BLOCKED**。不能在缺少完整配置的情况下伪造发布成功。

**解除条件**：

1. 准备一个完整配置的测试版本（克隆库/测试种子）；
2. 或对 QA 库做备份/还原后，用一个完整草稿版本做发布验证；
3. 发布成功后验证：状态 published、config_status PUBLISHED、`published_snapshot_id` 生成、快照 PUBLISHED、快照内容/哈希正确、工作台只读。

---

### TC-V14 已发布版本必须只读（FAIL）

**业务目的**：已发布版本不能在页面或接口被修改；修改必须先撤回发布。

**操作步骤**：

1. 创建临时版本并合成“已发布 + PUBLISHED 快照”；
2. 调用 `PUT /api/rule-versions/:id`，保持 `status=published`，只改名称；
3. 打开该版本工作台，检查“编辑版本信息”按钮。

**预期结果**：接口返回 400/409；页面不显示“编辑版本信息”。

**实际结果**：

```json
{
  "putStatus": 200,
  "row": { "name": "QA-W1-证据-已改名", "status": "published", "revision": 2 },
  "expected": "400 / 只读",
  "actual": "200，已发布版本被修改"
}
```

页面检查：

```text
getByRole('button', { name: '编辑版本信息' }) → 1 个（预期 0 个）
```

**首次结论（2026-12-06）**：**FAIL → DEF-20261206-0001**。已发布版本元数据可被接口和页面修改，违反 `M01-TP-13`。

**修复复核（2026-12-06）**：PUT 返回 **409**「已发布版本只读，请先撤回发布」；页面不显示“编辑版本信息”；TC-V14 通过。

---

### TC-V15 撤回发布（PASS）

**业务目的**：已发布版本撤回后应恢复可编辑，原发布快照应失效。

**操作步骤**：合成已发布版本 → `POST /withdraw` → 检查版本和快照。

**实际结果**：

- 接口返回 200；
- `rule_version.status = draft`；
- `rule_version.config_status = CONFIGURING`；
- `rule_version.published_snapshot_id = ''`；
- 原快照 `status = SUPERSEDED`。

**结论**：**PASS**。撤回发布的字段和快照状态符合预期。

---

### TC-V16 直接停用已发布版本（FAIL）

**业务目的**：停用一个已发布版本后，不能继续挂着“已发布”快照，否则任务/审计会看到不一致状态。

**操作步骤**：合成已发布版本 → `PUT status=disabled` → 检查组、配置状态、快照 ID、快照状态。

**预期结果**：`status=disabled` 后，`published_snapshot_id` 为空，快照不再是 PUBLISHED；或者直接禁止停用已发布版本（必须先撤回）。

**实际结果**：

```json
{
  "putStatus": 200,
  "row": {
    "status": "disabled",
    "config_status": "PUBLISHED",
    "published_snapshot_id": "QASNAP…"
  },
  "snapshotStatus": "PUBLISHED"
}
```

**首次结论（2026-12-06）**：**FAIL → DEF-20261206-0002**。版本已停用，但发布快照仍是 PUBLISHED，配置状态仍是 PUBLISHED。

**修复复核（2026-12-06）**：停用已发布版本时同步把快照标记 `SUPERSEDED`、清空 `published_snapshot_id`、`config_status` 改为 `CONFIGURING`；TC-V16 通过。

---

### TC-V16b 已被取代版本停用/恢复（PASS，观察项）

**业务目的**：确认 `superseded` 状态的版本能否被停用、再恢复为草稿。

**实际结果**：

```text
superseded → disabled（200）→ draft（200）
```

**结论**：**PASS（观察项）**。技术上可以恢复为草稿；业务上是否允许“已被取代版本重新变成草稿”需要产品确认；如果不能，应补状态机限制。

---

### TC-V17 API 直接创建/更新为 published（FAIL）

**业务目的**：发布必须走“校验 → 生成快照 → 置为 published”的流程，不能通过普通创建/更新接口绕过。

**操作步骤**：

1. `POST /api/rule-versions`，请求体带 `status=published`；
2. 创建草稿版本，再 `PUT` 把 `status` 改成 `published`；
3. 检查是否生成发布快照。

**预期结果**：两次都应返回 400；即使允许，也必须生成 PUBLISHED 快照并通过校验。

**实际结果**：

```json
{
  "createStatus": 200,
  "createRow": { "status": "published", "config_status": "PUBLISHED", "published_snapshot_id": "" },
  "snapshotCount": 0,
  "updateStatus": 200,
  "updateRow": { "status": "published", "config_status": "CONFIGURING", "published_snapshot_id": "" },
  "updateSnapshotCount": 0
}
```

**首次结论（2026-12-06）**：**FAIL → DEF-20261206-0003**。可以创建/更新为 published，且没有校验、没有发布快照。

**修复复核（2026-12-06）**：创建 `status=published` 返回 400「新建版本只能是草稿」；更新为 published 返回 400「已发布状态只能通过发布接口产生」；TC-V17 通过。

---

### TC-V20 未发布版本不能创建正式计量任务（PASS）

**业务目的**：草稿/未发布版本不能用于正式计量任务。

**操作步骤**：创建草稿测试版本 → `POST /api/rwa-tasks`。

**实际结果**：返回 400，提示包含“未发布 / 还没有发布正式配置快照 / 规则配置不完整”。

**结论**：**PASS**。任务创建入口正确拦截未发布版本。

---

### TC-V19 删除引用保护全类型（PASS）

**业务目的**：被业务数据引用的版本不能删除，避免规则依据丢失。

**操作步骤**：分别构造 7 类引用，再尝试删除版本：

1. `product_type`
2. `ead_product_config`
3. `product_exposure_rule`
4. `measure_batch`
5. `rule_document`
6. `rule_config_snapshot`
7. `rwa_task`

**实际结果**：7 类引用全部返回 **400**，错误信息包含“引用”；删除引用后版本可删除。

**结论**：**PASS**。服务端引用保护覆盖全部检查类型。

---

### TC-V11B 并发重复版本编号（PASS）

**业务目的**：并发创建同一版本编号时只能有一个成功。

**实际结果**：2026-12-06 已对 `rwa_qa` 执行 `ALTER TABLE rule_version ADD UNIQUE KEY uk_rule_version_version (version)`（迁移前重复数据 0）；重跑 3/3 轮，每轮均一个 200、一个 400。

**结论**：**PASS**。数据库唯一索引解决了应用层“先查再插”的并发竞态。

---

## 4. 新缺陷（均已验证修复）

### 4.1 DEF-20261206-0001 · 已发布版本仍可编辑（VERIFIED）

| 项 | 内容 |
| --- | --- |
| 严重度 | 高 |
| 分类 | 产品缺陷（状态机/审计） |
| 现象 | `PUT /api/rule-versions/:id` 对已发布版本返回 200；页面仍显示“编辑版本信息” |
| 期望 | 已发布版本只读；修改必须先撤回发布 |
| 实际 | 名称被改、revision +1；页面按钮存在 |
| 影响 | 发布快照与实际版本元数据不一致；审计无法证明“发布时是什么” |
| 建议 | `updateRuleVersion` 增加 `status === 'published'` 拦截；页面隐藏/禁用编辑按钮；状态变更只允许通过 publish/withdraw |
| 证据 | `qa/reports/agent-tasks/W1-versions/defects-evidence.json`；TC-V14 |

### 4.2 DEF-20261206-0002 · 停用已发布版本未清理发布快照（VERIFIED）

| 项 | 内容 |
| --- | --- |
| 严重度 | 高 |
| 分类 | 产品缺陷（数据一致性） |
| 现象 | 直接停用已发布版本后，`published_snapshot_id` 仍在，快照仍为 PUBLISHED，`config_status` 仍为 PUBLISHED |
| 期望 | 禁止直接停用已发布版本（必须先撤回）；或停用时同步把快照标记 SUPERSEDED、清空 published_snapshot_id、配置状态改为 CONFIGURING |
| 实际 | 状态 disabled，但快照/配置状态仍是已发布 |
| 影响 | 任务/审计可能继续引用一个已停用版本的发布快照；出现“停用但仍有正式快照”的脏状态 |
| 建议 | 在 `toggleStatus`/`updateRuleVersion` 中限制状态迁移；停用已发布版本必须走撤回或事务性同步快照 |
| 证据 | `defects-evidence.json`；TC-V16 |

### 4.3 DEF-20261206-0003 · 接口可直接创建/更新为 published（VERIFIED）

| 项 | 内容 |
| --- | --- |
| 严重度 | 高 |
| 分类 | 产品缺陷（绕过发布流程/数据完整性） |
| 现象 | `POST` 带 `status=published` 返回 200；`PUT` 把草稿改成 published 返回 200；两次都没有发布快照 |
| 期望 | 普通创建/更新只允许 draft；published 只能通过 `/publish` 产生，并伴随校验和快照 |
| 实际 | 直接产生 published 版本，`published_snapshot_id` 为空，快照数量 0 |
| 影响 | 可创建“已发布但没有快照”的版本；任务创建会失败或取不到快照；审计失真 |
| 建议 | 创建/更新接口白名单 status=draft；状态变更走显式动作接口；增加状态迁移校验；数据库约束作为最后防线 |
| 证据 | `defects-evidence.json`；TC-V17 |

---

## 5. 执行与清理

### 5.1 执行命令

```bash
cd qa
QA_VERSION_W1_TESTS=1 \
QA_REPORT_DIR="$PWD/reports/agent-tasks/W1-versions" \
  node_modules/.bin/playwright test tests/e2e/versions-w1.spec.js --reporter=list
```

### 5.2 结果

```text
2 skipped
7 passed (44.2s)
```

其中：

- `7 passed` 包含 3 条 `test.fail` 预期失败（DEF-0001/0002/0003）；
- 实际业务结论：4 通过、3 缺陷、2 BLOCKED。

### 5.3 清理核对

| 检查 | 结果 |
| --- | --- |
| `rule_version` 总数 | 8 |
| `QA-W1-` 测试版本残留 | 0 |
| product_type / ead / exposure_rule / measure_batch / rule_document / snapshot / rwa_task 残留 | 全部 0 |
| 业务版本修改 | 无 |

---

## 6. 结论与上线建议

1. **此前的 3 个高等级缺陷已验证修复**：已发布只读、停用快照一致性、API 绕过发布均通过回归。
2. **撤回发布的字段/快照逻辑通过**，但它是建立在合成已发布状态上的；真实发布成功仍未验证（TC-V13 BLOCKED）。
3. **删除引用保护完整通过**，7 类引用都被拦截。
4. **任务创建未发布版本拦截通过**。
5. **数据库唯一索引已应用**：TC-V11B 并发回归通过；生产/预发仍需补正式迁移脚本。
6. **唯一剩余阻塞**：TC-V13 需要完整配置、能通过校验的可发布测试版本；准备后即可完成真实发布成功 + 快照验证。

---

## 7. 技术附录

| 项 | 路径/说明 |
| --- | --- |
| 自动化用例 | `qa/tests/e2e/versions-w1.spec.js` |
| 执行开关 | `QA_VERSION_W1_TESTS=1` |
| 缺陷证据 | `qa/reports/agent-tasks/W1-versions/defects-evidence.json` |
| Playwright 报告 | `qa/reports/agent-tasks/W1-versions/` |
| 缺陷移交单 | `qa/handoff/inbox/DEF-20261206-0001.md`、`-0002`、`-0003` |
| 合成已发布说明 | 临时版本 + 直接插入 PUBLISHED 快照 + 更新 rule_version；不代表真实发布 |
| 数据清理 | 每条用例 finally + afterAll 前缀兜底；执行后核对 0 残留 |
| 本轮修复复核报告 | `qa/reports/agent-tasks/W1-versions-final/`、`VER-final-write/`、`VER-final-readonly/` |

> 本报告只记录实际执行结果；BLOCKED 项不当作通过，合成状态不等同于真实发布。
