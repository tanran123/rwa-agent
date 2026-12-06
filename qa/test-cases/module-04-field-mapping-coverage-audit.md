# M04 字段映射 · 47 个案例覆盖审计

| 项 | 内容 |
| --- | --- |
| 审计对象 | `qa/manager/data/store.json` 中 M04 的 47 个案例（SC-A/B/C/D/E 系列） |
| 现有相关用例 | `field-mapping.spec.js`（2 条）、`module03-product-workbench*.spec.js`（32 条）、`module03-assistant-accuracy.spec.js`（3 条） |
| 审计日期 | 2026-12-06 |
| 静态映射结论 | **39 COVERED / 4 PARTIAL / 4 NOT COVERED** |
| 当前执行结论 | **34 条相关用例：21 PASS / 13 FAIL**（基线漂移 + data_mapping 结构问题） |

> 说明：COVERED 表示已有明确用例行为覆盖；PARTIAL 表示只覆盖了部分断言；NOT COVERED 表示没有对应用例。当前执行失败多为**测试基线过旧**，不等于产品全部失败。

---

## 1. 案例映射

### A. 配置列表与筛选（7）

| 案例 | 标题 | 现有覆盖 | 状态 |
| --- | --- | --- | --- |
| M04-SC-A1 | 默认展示全部 41 项 | TC-04（默认 41 行） | COVERED（基线需更新为 31） |
| M04-SC-A2 | 切换到「已配置 31」 | TC-04（芯片计数） | COVERED（基线需更新） |
| M04-SC-A3 | 切换到「冲突 0」 | TC-04 | COVERED |
| M04-SC-A4 | 切换到「必填未配 0」 | TC-04 | COVERED |
| M04-SC-A5 | 「加载更多」能翻出剩余行 | — | **NOT COVERED** |
| M04-SC-A6 | 清除筛选回到全部 | TC-04（点击“全部”芯片，非清除按钮） | PARTIAL |
| M04-SC-A7 | 计数自洽（数据一致性） | TC-04（31 + 10 = 41 断言） | COVERED（当前数据 31，需更新） |

### B. 映射编辑抽屉（10）

| 案例 | 标题 | 现有覆盖 | 状态 |
| --- | --- | --- | --- |
| M04-SC-B1 | 点映射单元格打开编辑抽屉 | TC-15 | COVERED |
| M04-SC-B2 | 抽屉四个分区齐全 | TC-15 | COVERED |
| M04-SC-B3 | 映射方式下拉六种且当前值正确 | TC-19 | COVERED |
| M04-SC-B4 | 切换映射方式切换面板内容 | TC-20 | COVERED |
| M04-SC-B5 | 抽屉操作按钮齐全 | TC-19 | COVERED |
| M04-SC-B6 | 取消编辑不写库 | TC-15 / TC-20 | COVERED |
| M04-SC-B7 | 仅打开关闭不写库 | TC-15 | COVERED |
| M04-SC-B8 | 保存映射并关闭后落库 | TC-25 | COVERED（当前因保存提示/数据问题失败） |
| M04-SC-B9 | ~ SC-B14 六种类型 | TC-31（B9~B14 合并） | COVERED（当前失败） |
| M04-SC-B15 | 切类型后旧参数是否残留 | — | **NOT COVERED** |

### C. 关系画布（6）

| 案例 | 标题 | 现有覆盖 | 状态 |
| --- | --- | --- | --- |
| M04-SC-C1 | 切换到关系画布 | TC-07 / TC-16 | COVERED（TC-16 当前失败） |
| M04-SC-C2 | 画布有节点 | TC-16 | COVERED（当前失败） |
| M04-SC-C3 | 画布有连线 | TC-16 | COVERED（当前失败） |
| M04-SC-C4 | 画布工具栏存在且可用 | TC-21 | COVERED |
| M04-SC-C5 | 缩放按钮改变比例 | TC-21 | COVERED |
| M04-SC-C6 | 切回配置列表 | TC-07 | COVERED（当前失败） |

### D. 标准字段库与抽屉（7）

| 案例 | 标题 | 现有覆盖 | 状态 |
| --- | --- | --- | --- |
| M04-SC-D1 | 标准字段库抽屉 | TC-18 | COVERED |
| M04-SC-D2 | 数据标准抽屉 | TC-18 | COVERED |
| M04-SC-D3 | 标准字段编辑抽屉 | TC-18（＋新建字段） | COVERED |
| M04-SC-D4 | 码值字典抽屉 | TC-22 | COVERED |
| M04-SC-D5 | 分组管理抽屉 | TC-23 | COVERED |
| M04-SC-D6 | 分组生成向导 | TC-18（只打开 `.wz-app`） | PARTIAL |
| M04-SC-D7 | 抽屉叠加与关闭顺序 | TC-26 | COVERED |

### E. 智能助手（17）

| 案例 | 标题 | 现有覆盖 | 状态 |
| --- | --- | --- | --- |
| M04-SC-E1 | 右侧面板两个模式互斥 | TC-17 | COVERED |
| M04-SC-E2 | 切换面板改变左侧列表 | TC-17 | COVERED |
| M04-SC-E3 | 建议面板内容渲染 | TC-24 | COVERED |
| M04-SC-E4 | 助手请求发生时机 | TC-27（空输入不请求）/ TC-29（有输入请求） | COVERED |
| M04-SC-E5 | 输入框存在且 placeholder 正确 | TC-27 | COVERED |
| M04-SC-E6 | 空输入按 Enter 不触发 | TC-27 | COVERED |
| M04-SC-E7 | 输入描述并按 Enter 触发生成决策 | TC-29 | COVERED |
| M04-SC-E8 | 分析过程可停止 | TC-29（点击停止但无断言） | PARTIAL |
| M04-SC-E9 | 分析结果落到待处理事项 | TC-30 | COVERED |
| M04-SC-E10 | 气泡式一问一答对话（未接线） | — | **NOT COVERED** |
| M04-SC-E11 | 输入原文被原样送达 | TC-32 | COVERED |
| M04-SC-E12 | 输入「改成直接映射」准确性 | TC-35 / TC-36 | COVERED |
| M04-SC-E13 | 输入「新建字段」 | — | **NOT COVERED** |
| M04-SC-E14 | 输入无关内容降级行为 | TC-37 | COVERED |
| M04-SC-E15 | 只读版本下输入被禁用 | TC-12（只验证页面只读/保存禁用） | PARTIAL |
| M04-SC-E16 | 错误事件未在 UI 提示（缺陷） | TC-33 / TC-37 | COVERED（缺陷已记录） |
| M04-SC-E17 | 模型回答未在界面展示（缺陷） | TC-37 | COVERED（缺陷已记录） |

---

## 2. 当前执行结果

执行：

```bash
cd qa
QA_REPORT_DIR="$PWD/reports/agent-tasks/M04-audit" \
  node_modules/.bin/playwright test \
  tests/e2e/field-mapping.spec.js \
  tests/e2e/module03-product-workbench.spec.js \
  tests/e2e/module03-product-workbench-extra.spec.js \
  tests/e2e/module03-product-workbench-write.spec.js
```

结果：`21 passed / 13 failed (6.2m)`。

### 2.1 失败分类

| 分类 | 失败用例 | 原因 |
| --- | --- | --- |
| 数据基线漂移 | TC-02/03/04/06/07/08、TC-14、TC-13、field-mapping | 监管目标字段 41 → 31、分组 8 → 7、芯片“共 41 项” → “共 31 项”、“完成度” → “覆盖100%(31/31)” |
| UI/交互变化 | TC-11、TC-16、TC-25、TC-31 | 保存检查弹窗、画布元素、保存成功提示的 DOM/文案变化 |
| 数据映射结构问题 | 保存类用例 | `DEF-20261206-0007`：8 份 data_mapping 结构校验不通过，保存被 400 拒绝 |

### 2.2 影响

- 39 个“已映射”案例中，有一部分对应的测试**当前是红的**；
- 不能把“有对应测试”直接等同于“当前已验证通过”；
- 需要先更新 M03/M04 基线，再谈 M04 覆盖率。

---

## 3. 建议

### 3.1 先更新基线（1–2 天）

1. 把 `TARGET_FIELDS` 从 41 改为 31、`GROUP_COUNT` 从 8 改为 7；
2. 更新“完成度”文案为“覆盖 100%(31/31)”；
3. 更新“共 41 项”为“共 31 项”；
4. 重新定位画布元素、保存检查弹窗、保存成功提示；
5. 重跑 34 条相关用例，目标恢复 34/34。

### 3.2 修复 data_mapping 结构（DEF-20261206-0007）

- 对齐目标字段与当前分类/权重文档；
- 移除派生字段 `domestic_currency_exposure_flag` 的映射；
- 修复后 TC-25/TC-31/TC-11/TC-13 才能稳定。

### 3.3 补 8 个缺口

| 缺口 | 建议用例 |
| --- | --- |
| SC-A5 加载更多 | 翻页/加载更多后行数增加且计数不变 |
| SC-A6 清除筛选 | 点击“清除筛选”后回到全部 |
| SC-B15 切类型旧参数残留 | 六种方式来回切换后检查隐藏字段 |
| SC-D6 分组生成向导 | 打开 → 走完流程 → 返回工作台 |
| SC-E8 停止分析 | 点击停止后断言分析终止、状态可操作 |
| SC-E10 气泡式对话 | 当前未接线，标记 NOT_APPLICABLE 或等实现 |
| SC-E13 新建字段 | 助手指令 → 新建字段抽屉/草案 |
| SC-E15 只读输入禁用 | 发布版本下助手 textarea 与发送按钮禁用 |

### 3.4 资产治理

- M04 当前 47 个案例、**0 个测试点**；
- 建议先补 M04 测试点，把 47 个案例按 SC-A/B/C/D/E 归组，再走复核/批准；
- 自动化路径统一登记到 `field-mapping.spec.js` 或新的 `module04-*.spec.js`，不要继续散落在 module03 脚本里。

---

## 4. 证据

| 内容 | 路径 |
| --- | --- |
| 本轮执行报告 | `qa/reports/agent-tasks/M04-audit/` |
| 现有映射用例 | `qa/tests/e2e/field-mapping.spec.js`、`module03-product-workbench*.spec.js` |
| data_mapping 缺陷 | `qa/handoff/inbox/DEF-20261206-0007.md` |
