/**
 * 同步白名单与作用域定义（唯一事实来源）。
 *
 * 设计约束（见 phase3-sync-design-report.md）：
 *  - 只同步"当前 HK 版本的基础配置"，不同步运行数据、客户、用户、日志；
 *  - 自然键优先取数据库唯一键，取不到才用业务组合键；
 *  - 自增主键（product_field / exposure_document）**绝不复制源 id**；
 *  - 写入顺序按依赖排列，删除顺序相反。
 */

export const SYNC_VERSION = "HK-SA-2026.1";

/** 不参与内容哈希的列：都是"谁在什么时候改的"这类元数据。 */
export const HASH_EXCLUDE_COLUMNS = ["created_at", "updated_at", "created_by", "updated_by"];

/**
 * scope 说明：
 *  - { version: true }        按 rule_version / version 字符串过滤（值为 SYNC_VERSION）
 *  - { ruleVersionId: true }  按 rule_version_id 过滤（值为源库解析出的 id）
 *  - { inProductCodes: true } 按 product_code ∈ 源库该版本的产品代码
 *  - { inClauseIds: true }    按 clause_id ∈ 源库该版本的条款 id
 */
export const TABLES = [
  {
    name: "rule_version",
    naturalKey: ["id"],
    scope: { version: true },
    versionColumn: "version",
    order: 1
  },
  {
    name: "rule_document",
    naturalKey: ["jurisdiction", "rule_version", "kind", "name"],
    scope: { version: true },
    versionColumn: "rule_version",
    order: 2
  },
  {
    name: "clause_doc",
    naturalKey: ["id"],
    scope: { ruleVersionId: true },
    order: 3,
    // 条款 id 是"条款身份"，不随版本变化：新版本会把同一 id 的 rule_version_id 迁移过来。
    // 因此允许命中其它版本的行并按源库改写，但报告里必须显式列出。
    crossVersionUpdate: true
  },
  {
    name: "rule_list",
    naturalKey: ["rule_version_id", "list_id", "list_version"],
    scope: { ruleVersionId: true },
    order: 4
  },
  {
    name: "rule_parameter_table",
    naturalKey: ["rule_version_id", "table_id", "table_version"],
    scope: { ruleVersionId: true },
    order: 4
  },
  {
    name: "product_type",
    naturalKey: ["code"],
    scope: { version: true },
    versionColumn: "rule_version",
    order: 2,
    // 产品族 code 是身份：同一 code 只应有一行，新版本迁移其 rule_version。
    crossVersionUpdate: true
  },
  {
    name: "product_field",
    naturalKey: ["product_code", "code"],
    scope: { inProductCodes: true },
    order: 5
  },
  {
    name: "ead_product_config",
    naturalKey: ["rule_version_id", "product_code"],
    scope: { ruleVersionId: true },
    order: 5
  },
  {
    name: "ead_product_rule",
    naturalKey: ["rule_version_id", "product_code", "seq"],
    scope: { ruleVersionId: true },
    order: 6
  },
  {
    name: "crm_product_config",
    naturalKey: ["rule_version_id", "product_code"],
    scope: { ruleVersionId: true },
    order: 5
  },
  {
    name: "crm_slot_column",
    naturalKey: ["rule_version_id", "product_code", "attr", "slot"],
    scope: { ruleVersionId: true },
    order: 6
  },
  {
    name: "crm_eligible_type",
    naturalKey: ["rule_version_id", "product_code", "code"],
    scope: { ruleVersionId: true },
    order: 6
  },
  {
    name: "clause_ref",
    naturalKey: ["clause_id", "rule_name"],
    scope: { inClauseIds: true },
    order: 6
  },
  {
    name: "exposure_document",
    naturalKey: ["name"],
    scope: { version: true },
    versionColumn: "rule_version",
    order: 2,
    // name 是全局唯一键，身份型；允许跨版本迁移。
    crossVersionUpdate: true,
    // id 是 int NOT NULL 且**非自增**、无默认值：不能复制源 id（会撞主键），
    // 必须由 QA 侧按 MAX(id)+1 重新分配。
    surrogateKey: "id"
  }
];

/** 删除时必须检查的 QA 侧引用（表 → 引用列）。全量扫描这几张表。 */
export const DELETE_REFERENCES = {
  rule_version: [
    ["rule_document", "rule_version_id"],
    ["rule_list", "rule_version_id"],
    ["rule_parameter_table", "rule_version_id"],
    ["clause_doc", "rule_version_id"],
    ["ead_product_config", "rule_version_id"],
    ["ead_product_rule", "rule_version_id"],
    ["crm_product_config", "rule_version_id"],
    ["crm_slot_column", "rule_version_id"],
    ["crm_eligible_type", "rule_version_id"],
    ["product_group_session", "rule_version"],
    ["product_group_run", "rule_version"],
    ["product_group_proposal", "rule_version"],
    ["product_group_constraint", "rule_version"]
  ],
  clause_doc: [
    ["clause_ref", "clause_id"],
    ["ead_product_rule", "clause_id"],
    ["crm_eligible_type", "clause_id"]
  ],
  product_type: [
    ["product_field", "product_code"],
    ["ead_product_config", "product_code"],
    ["ead_product_rule", "product_code"],
    ["crm_product_config", "product_code"],
    ["crm_slot_column", "product_code"],
    ["crm_eligible_type", "product_code"]
  ]
};

/** 明确不同步的表（写进报告，避免"漏了"和"故意不同步"混淆）。 */
export const EXCLUDED_TABLES = [
  { table: "customer", reason: "客户数据，任务禁止同步" },
  { table: "app_user / app_role / org_unit", reason: "用户与组织，任务禁止同步" },
  { table: "llm_config", reason: "含模型凭据" },
  { table: "product_group_session / _session_message / _proposal / _run / _constraint / _decision_audit", reason: "Session 与运行记录" },
  { table: "rwa_task / rwa_task_sub / measure_batch / measure_line", reason: "任务与计量记录" },
  { table: "hqla_*", reason: "HQLA 任务、运行与结果" },
  { table: "login_log / operation_log / token_log / assistant_turn / config_revision", reason: "日志与审计流水" },
  { table: "rule_config_snapshot / rule_config_snapshot_item", reason: "历史快照；_item 无业务唯一键" },
  { table: "rule_clause_relation", reason: "仅自增主键，无业务唯一键，无法稳定识别增删" },
  { table: "liquidity_*", reason: "Tier 2，本阶段不测 LCR" }
];
