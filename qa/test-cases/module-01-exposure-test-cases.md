# 模块 01 详细测试案例：敞口划分（`/exposure-config`）

| 项 | 内容 |
| --- | --- |
| 对应测试点 | `module-01-exposure-test-points.md` 的 TP-01 ~ TP-18 |
| 用例数量 | **17 个已实现**（TC-01 ~ TC-17），另有 3 个测试点未单独成例（见 §4） |
| 实现位置 | `tests/e2e/module01-exposure.spec.js`（10 个只读）、`tests/e2e/module01-exposure-write.spec.js`（7 个状态/写入） |
| 数据还原 | 每条写入用例 `finally` 内还原 + 整组结束后 `npm run sync:apply -- --yes` |
| 执行结果 | **17 / 17 通过**，详见 `reports/module-01-exposure-report.md` |

---

## 1. 环境与数据基线

| 项 | 值 |
| --- | --- |
| QA 栈 | Koa 8781 / Flask 8767 / Vite 5174 |
| 版本 | `HK-SA-2026.1`（`draft`，页面可编辑） |
| 分类文档 | `STC_EXPOSURE_CLASSIFICATION` v1.2.0（23 条规则 / 99 字段 / 13 字段组） |
| 权重文档 | `STC_RISK_WEIGHT` v1.2.0（21 条规则 / 129 字段 / 15 字段组） |
| 参数表 / 名单 | 23 张 / 7 张 |
| 页面规模 | 8 条泳道 · 109 个节点 chip（首屏可见 53）· 25 行分类矩阵 · 10 个流程框 |

### 1.1 关键选择器（均来自现有模板）

| 元素 | 选择器 |
| --- | --- |
| 视图按钮 | `.xp-tabs button`（规则全景 / 分类矩阵 / 规则流程图 / JSON 配置） |
| 泳道 | `.xp-lane`、`.xp-lname` |
| 节点 | `.xp-nchip`，其 id 在子元素 `span.id` |
| 名单/参数表标签 | `.xp-otag`（名单另带 `l` 类） |
| 分类矩阵 | `.xp-mx tbody tr` |
| 流程图 | `.xp-fbox`、`.xp-sitem`、`.xp-sgroup`、`.xp-zbtn`、`.xp-zval` |
| JSON 配置 | `.jw-body` |
| 抽屉 | `.drawer`（含 `.drawer-body`）、关闭按钮 `.modal-close` |
| 参数表/名单抽屉内容 | `.xp-ov-name`、`.xp-ov-body` |
| 提示 | `.notice.danger` / `.notice.warn` / `.notice.ok` |

---

## 2. 只读用例（10 个）

### TC-01 四视图加载与切换 · P0

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 打开 `?jurisdiction=HK&version=HK-SA-2026.1` | 无 `.notice.danger`；`.xp-tabs` 可见 |
| 2 | 读四个按钮文本 | 依次为 规则全景 / 分类矩阵 / 规则流程图 / JSON 配置 |
| 3 | 默认视图 | `.xp-lane` = 8；`.xp-nchip` = 109；`.xp-otag` = 173 |
| 4 | 切分类矩阵 | `.xp-mx tbody tr` = 25 |
| 5 | 切规则流程图 | `.xp-fbox` = 10；`.xp-sitem` = 25 |
| 6 | 切 JSON 配置 | `.jw-body` 可见 |

### TC-02 版本上下文：缺版本号自动补全 · P0

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 访问 `?jurisdiction=HK`（无 version） | `.notice.warn` 含「未指定版本号，已使用当前版本」 |
| 2 | 看地址栏 | 已被补上 `version=HK-SA-2026.1` |
| 3 | 访问 `?jurisdiction=HK&version=`（空串） | 同样的提示与补全 |

### TC-03 非法版本与非法辖区 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | `version=NOT-EXIST-1.0` | `.notice.warn` 含「不存在，已切换到」；无 danger；地址栏回到 HK-SA-2026.1 |
| 2 | `jurisdiction=XX` | `.notice.danger` 含「司法管辖区 XX 没有可用的监管规则版本」；`.xp-tabs` = 0；`.xp-lane` = 0 |

### TC-04 分类规则的结构化呈现 · P0

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 打开全景 | `.xp-lname` = 8，且每道都有名称 |
| 2 | 数节点与标签 | `.xp-nchip` = 109；`.xp-otag` = 173 |
| 3 | 抽查节点 CLS005 | 可见（id 在 `span.id` 内） |

### TC-05 风险权重的三种渲染 · P0

| # | 节点 | 数据 | 断言 |
| --- | --- | --- | --- |
| 1 | RW100 | 无 `result` | 抽屉含「风险权重」与「—」 |
| 2 | RW200 | `risk_weight = 0` | 抽屉含「0%」 |
| 3 | RW190 | `risk_weight = "$context.retail_rw.risk_weight"` | 抽屉含该表达式原文（**当前把表达式拼上 % 显示，见报告 §4.2**） |

> 第四种「人工复核」（`risk_weight = null`）在首屏可视节点里没有样本，未覆盖。

### TC-06 节点详情抽屉 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 点 CLS030 | `.drawer` 出现，`.xp-detail-head` 可见 |
| 2 | 读内容 | 含「规则名称」「判断条件」「规则结果」 |
| 3 | 点关闭 | 抽屉消失 |

### TC-07 参数表抽屉 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 点 CLS030 | 抽屉打开 |
| 2 | 读第一个 `.xp-chip` | 文本为 `T_STC_RW_CONSTANTS` |
| 3 | 点它 | `.xp-ov-body` 可见且有内容 |

### TC-08 名单抽屉 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 点第一个 `.xp-otag.l` | 标签有文本 |
| 2 | 展开 | `.xp-ov-body` 可见 |

### TC-10 视图交互不产生写操作 · P2

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 监听所有 `/api/` 的 POST/PUT/DELETE | 全程记录 |
| 2 | 切到流程图，点 `＋` 三次 | `.xp-zval` 在 100%–150% 之间 |
| 3 | 切换视图 | 写请求列表为空 |

> 全景视图的缩放按钮在模板里没有类名，因此缩放断言放在流程图视图。

### TC-18 无文档版本的降级 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 打开 `CN / CN-SA-2026.1` | `.notice.warn` 含「当前版本还没有同时配置分类规则和风险权重规则」 |
| 2 | 检查结构 | `.xp-tabs` = 0；`.xp-lane` = 0；无 danger |

---

## 3. 状态与写入用例（7 个）

### TC-11 校验能发现问题且不写库 · P0

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | `POST /rule-documents/validate`（原样正文） | 200，`ok = true` |
| 2 | 把 `name` 改成小写后再校验 | 200，`ok = false`，errors 含 `name` |
| 3 | 查数据库 | `revision` / `content_hash` / `updated_at` 三元未变 |

### TC-12 保存后接口与页面都看到新内容 · P0

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | `PUT /rule-documents/:id`（标题加 `-QA`，带 `baseRevision`） | 200，返回 `revision + 1` |
| 2 | 查数据库 | `revision + 1`；`content_hash` 变化 |
| 3 | `GET /exposure-overview` | `classification.title` 含 `-QA`（说明缓存已失效） |
| 4 | 刷新页面 → JSON 配置 | `.jw-body` 含 `-QA` |
| 5 | finally | 写回原正文 |

### TC-13 已发布版本拒绝写入 · P0

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 直连 QA 库把版本状态改为 `published` | — |
| 2 | 打开页面 → JSON 配置 | 出现「已发布只读」标签 |
| 3 | `PUT /rule-documents/:id` | **409**，文案含「已发布」 |
| 4 | finally | 状态改回 `draft` |

### TC-14 乐观锁：旧修订号被拒绝 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 用 `baseRevision = 实际值 - 1` 提交保存 | **409**，文案含「刷新」 |
| 2 | 查数据库 | `revision` 与 `content_hash` 未变 |

### TC-15 缓存：写前一致、写后立即失效 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 连续两次 `GET /exposure-overview` | 标题与 revision 完全一致 |
| 2 | 保存一次（标题加 `-CACHE`） | 200 |
| 3 | 再取一次 overview | 标题含 `-CACHE` |
| 4 | finally | 写回原正文 |

### TC-16 参数表与名单的引用完整性 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 从两份文档收集所有 `param_ref` / `parameter_lookup.table_id` / `derivation.*` 引用 | 集合 T |
| 2 | 与数据库可用参数表比对 | T ⊆ 库中表（差集为空） |
| 3 | 收集 `lists[].list_id` 与库中名单比对 | 差集为空 |
| 4 | 库中有、但两份文档都没声明的表 | 恰好为 `["T_STC_CCF"]` |

### TC-17 兜底规则存在但图形视图不渲染 · P1

| # | 操作 | 断言 |
| --- | --- | --- |
| 1 | 读数据库 | 分类文档 `otherwise.exposure_class = OTHER`；权重文档 `otherwise.risk_weight = null` |
| 2 | 规则全景 / 分类矩阵 / 规则流程图 | 页面正文**都不含**「未命中任何分类规则」或「兜底」 |
| 3 | JSON 配置 | `.jw-body` 可见（原文里能看到 otherwise） |

---

## 4. 未单独成例的测试点

| 测试点 | 处置 |
| --- | --- |
| TP-15（声明 vs 引用的口径） | 由 TC-16 以"引用 ⊆ 库"的硬断言 + "未声明仅 T_STC_CCF"的基线断言覆盖 |
| TP-16（T_STC_CCF 未被引用） | 同上，作为基线断言 |
| TP-07/08 的"数据行数一致性" | 当前**无法断言行数**：7 张名单在正式库里 `rows_json` 全为 0 行（见报告 §4.3） |

---

## 5. 执行方式

```bash
cd qa
npm run stack:start:web                                  # 起 QA 栈（8781 / 8767 / 5174）
npx playwright test tests/e2e/module01-exposure.spec.js --reporter=list
npx playwright test tests/e2e/module01-exposure-write.spec.js --reporter=list
npm run sync:apply -- --yes                              # 写入组跑完复位
npm run stack:stop
```

前置：`node scripts/rebind-qa-accounts.mjs --yes`（出口 IP 变化时）。
