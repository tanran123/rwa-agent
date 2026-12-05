-- ============================================================================
-- 同步专用账号（人工确认后执行；脚本不自动运行）
-- ============================================================================
-- 目标：
--   rwa_ro        只能 SELECT 正式库 rwa 的 14 张白名单表，不能写、不能 DDL
--   rwa_qa_sync   只能对 QA 库 rwa_qa 的同样 14 张表做 DML，不能连正式库
--
-- 执行前替换占位符：
--   __SYNC_CLIENT_HOST__   客户端出口 IP（当前 36.112.191.162）
--   __RO_PASSWORD__        只读账号密码
--   __SYNC_PASSWORD__      QA 同步账号密码
--
-- 安全约束（逐条核对）：
--   * 不使用 ON *.* （无全局权限）
--   * 不使用 WITH GRANT OPTION
--   * 不授予 rwa_ro 任何 INSERT/UPDATE/DELETE/DDL
--   * 不授予 rwa_qa_sync 对 rwa 的任何权限
--   * 不修改 root 或任何既有账号
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 步骤 1：创建两个账号
--   服务器默认插件是 caching_sha2_password，但 Koa/脚本客户端未配 TLS，
--   首次认证会要求取 RSA 公钥而失败，因此显式使用 mysql_native_password。
-- ---------------------------------------------------------------------------
CREATE USER IF NOT EXISTS 'rwa_ro'@'__SYNC_CLIENT_HOST__'
  IDENTIFIED WITH mysql_native_password BY '__RO_PASSWORD__';

CREATE USER IF NOT EXISTS 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__'
  IDENTIFIED WITH mysql_native_password BY '__SYNC_PASSWORD__';


-- ---------------------------------------------------------------------------
-- 步骤 2：rwa_ro —— 正式库，仅 SELECT，逐表授予
-- ---------------------------------------------------------------------------
GRANT SELECT ON `rwa`.`rule_version`            TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`rule_document`           TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`rule_list`               TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`rule_parameter_table`    TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`clause_doc`              TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`clause_ref`              TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`product_type`            TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`product_field`           TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`ead_product_config`      TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`ead_product_rule`        TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`crm_product_config`      TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`crm_slot_column`         TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`crm_eligible_type`       TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';
GRANT SELECT ON `rwa`.`exposure_document`       TO 'rwa_ro'@'__SYNC_CLIENT_HOST__';


-- ---------------------------------------------------------------------------
-- 步骤 3：rwa_qa_sync —— QA 库，仅这 14 张表的 DML
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`rule_version`          TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`rule_document`         TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`rule_list`             TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`rule_parameter_table`  TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`clause_doc`            TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`clause_ref`            TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`product_type`          TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`product_field`         TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`ead_product_config`    TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`ead_product_rule`      TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`crm_product_config`    TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`crm_slot_column`       TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`crm_eligible_type`     TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `rwa_qa`.`exposure_document`     TO 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';


-- ---------------------------------------------------------------------------
-- 步骤 4：验证（只读）
--   期望：rwa_ro 只出现 14 条 SELECT ON `rwa`.`<表>`，无 *.*、无 GRANT OPTION
--         rwa_qa_sync 只出现 14 条 DML ON `rwa_qa`.`<表>`，无 rwa 权限
-- ---------------------------------------------------------------------------
SHOW GRANTS FOR 'rwa_ro'@'__SYNC_CLIENT_HOST__';
SHOW GRANTS FOR 'rwa_qa_sync'@'__SYNC_CLIENT_HOST__';


-- ---------------------------------------------------------------------------
-- 步骤 5：验收（用两个账号分别连接）
--   A. rwa_ro 连 rwa 执行 SELECT 1                          → 成功
--   B. rwa_ro 连 rwa_qa                                     → 拒绝
--   C. rwa_ro 对 rwa.rule_document 执行 INSERT              → 拒绝
--   D. rwa_ro 对 rwa.customer（白名单外）执行 SELECT        → 拒绝
--   E. rwa_qa_sync 连 rwa_qa 对白名单表执行 SELECT          → 成功
--   F. rwa_qa_sync 连 rwa                                   → 拒绝
--   G. rwa_qa_sync 对 rwa_qa.rule_document 执行 INSERT      → 成功（在事务内回滚）
-- ---------------------------------------------------------------------------
