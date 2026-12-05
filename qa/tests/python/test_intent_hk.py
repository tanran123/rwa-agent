import pytest

from agent.core.product_group.intent import classify_intent


HK_FIELDS = [
    {"name": "bank_licensed_flag", "label": "是否银行"},
    {"name": "hk_government_flag", "label": "是否香港特区政府或外汇基金"},
    {"name": "international_organisation_flag", "label": "是否附表1第10部有关国际组织"},
    {"name": "mdb_recognised_flag", "label": "是否监管认可的多边开发银行"},
    {"name": "obligor_country", "label": "债务人所在国家或地区"},
    {"name": "umb_flag", "label": "是否未明确多边机构"},
    {"name": "qnbfi_as_corporate_election", "label": "QNBFI是否选择按公司暴露处理"},
]


def test_hk_answer_question_does_not_change_decision():
    intent = classify_intent("QNBFI_CORP_ELECTION 是什么？", HK_FIELDS)
    assert intent["type"] == "answer"
    assert intent["tasks"][0]["type"] == "answer"


@pytest.mark.xfail(
    reason="规则兜底把问题里的“应用”当成 refine 关键词；真实工作流由模型意图识别，"
           "该用例用于记录规则兜底的已知边界，待产品确认后再调整分类器",
    strict=True,  # 分类器修好后必须变红，提醒把 xfail 转正
)
def test_hk_rule_fallback_application_question_is_answer():
    intent = classify_intent("QNBFI_CORP_ELECTION 的含义以及应用到哪些暴露划分规则中去了", HK_FIELDS)
    assert intent["type"] == "answer"


def test_hk_single_field_refine_targets_bank_flag():
    intent = classify_intent("将 bank_licensed_flag 的默认值设置为 false", HK_FIELDS)
    assert intent["type"] == "local_refine"
    assert intent["targets"] == ["bank_licensed_flag"]


def test_hk_multi_field_refine_keeps_both_targets():
    intent = classify_intent("把 hk_government_flag 和 international_organisation_flag 都改为待人工", HK_FIELDS)
    assert intent["type"] == "local_refine"
    assert set(intent["targets"]) == {"hk_government_flag", "international_organisation_flag"}


def test_hk_review_and_propose():
    assert classify_intent("帮我检查本组配置是否完整", HK_FIELDS)["type"] == "review"
    assert classify_intent("重新生成本组建议", HK_FIELDS)["type"] == "propose"


def test_unknown_question_is_not_forced_into_refine():
    intent = classify_intent("能介绍一下这个分组的背景吗？", HK_FIELDS)
    assert intent["type"] == "answer"
