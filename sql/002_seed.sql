USE app;

INSERT INTO jurisdiction (code, label, regulator, currency, currency_label) VALUES
  ('DEMO', '示例辖区', '内部', 'CNY', '人民币');

INSERT INTO org_unit (id, name, jurisdiction) VALUES
  ('demo-org', '示例机构', 'DEMO');

INSERT INTO sample_version (id, jurisdiction, version, name, status) VALUES
  ('kv-demo-1', 'DEMO', 'DEMO-1', '示例版本', 'published');

INSERT INTO sample_item (id, name, note, updated_at) VALUES
  ('item-1', '示例记录', '对话可以把名称改掉', '');

INSERT INTO app_role (id, name, description, is_super, status, menus_json) VALUES
  ('R_ADMIN', '超级管理员', '框架演示', 1, 'on', JSON_ARRAY('*'));

INSERT INTO app_user (id, username, name, role_id, dept, password_hash, status, orgs_json) VALUES
  ('U_ADMIN', 'admin', '管理员', 'R_ADMIN', '平台', '5f9ae6827152b4cd4b53c6262b5d1212a106c382f716ed235be6b7975ffebd84', 'on', JSON_ARRAY('demo-org'));
