-- T_STC_CCF：未被分类/权重规则文档引用，业务确认不需要，删除演示参数表。
-- 历史 rule_config_snapshot 是审计快照，保持原样，不改写。
-- 1) 先备份/确认目标行
SELECT * FROM rule_parameter_table WHERE table_id = 'T_STC_CCF';

-- 2) 删除实时参数表
DELETE FROM rule_parameter_table WHERE table_id = 'T_STC_CCF';
