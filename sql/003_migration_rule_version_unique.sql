-- Migration: rule_version.version 全局唯一
-- Defect: DEF-20261205-0001
-- 口径: 全局唯一（跨地区）。rule_document、product_type、ead_product_config、
--       measure_batch、rwa_task 等按 version 字符串关联，跨地区同名也会产生歧义。
-- 前置: 先执行第 1 步重复检查，结果为空才继续。
-- 回滚: ALTER TABLE rule_version DROP INDEX uk_rule_version_version;

-- 1) 重复检查（期望 0 行；有结果时先改名、合并或删除，再继续）
SELECT version, COUNT(*) AS n, GROUP_CONCAT(id ORDER BY id) AS ids
FROM rule_version
GROUP BY version
HAVING COUNT(*) > 1;

-- 2) 幂等加唯一索引：有重复则不动，索引已存在则跳过。
SET @has_duplicate := (
  SELECT COUNT(*) FROM (
    SELECT version FROM rule_version GROUP BY version HAVING COUNT(*) > 1
  ) AS duplicate_versions
);
SET @has_index := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'rule_version'
    AND index_name = 'uk_rule_version_version'
);
SET @ddl := IF(
  @has_duplicate > 0,
  'SELECT ''存在重复版本编号，未执行迁移；请先处理重复数据'' AS migration_result',
  IF(
    @has_index = 0,
    'ALTER TABLE rule_version ADD UNIQUE KEY uk_rule_version_version (version)',
    'SELECT ''uk_rule_version_version 已存在，跳过'' AS migration_result'
  )
);
PREPARE migration_stmt FROM @ddl;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
