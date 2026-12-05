from agent.llm.capabilities.product_group import _normalize_decisions


def test_fixed_default_phrase_normalizes_reuse_to_constant_default():
    payload = {
        "text": "将 bank_licensed_flag 默认值设置为false",
        "group": {"id": "OBLIGOR_PROFILE"},
        "targetFields": [
            {"name": "bank_licensed_flag", "label": "是否银行", "type": "boolean", "required": False}
        ],
        "existingStandardFields": [],
        "existingMappings": [],
        "dictionaries": []
    }
    parsed = {
        "decisions": [{
            "targetField": "bank_licensed_flag",
            "decisionType": "reuse",
            "standardField": {"name": "BANK_LICENSED_FLG", "label": "是否银行"},
            "mapping": {
                "targetField": "bank_licensed_flag",
                "sourceField": "BANK_LICENSED_FLG",
                "mappingType": "direct",
                "defaultValue": "false"
            },
            "reason": "测试固定默认值"
        }]
    }
    fields, mappings, dictionaries, warnings = [], [], [], []
    decisions = _normalize_decisions(parsed, payload, fields, mappings, dictionaries, warnings)
    bank = next(item for item in decisions if item["targetField"] == "bank_licensed_flag")
    assert bank["decisionType"] == "default"
    assert bank["mapping"]["mappingType"] == "constant"
    assert bank["mapping"]["defaultValue"] == "false"
    assert bank["defaultValue"] == "false"
