from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
RULE_DOC = REPO / "docs" / "信用风险规则" / "08_风险权重规则与监管要求逐条比对.md"
RULE_DOC_07 = REPO / "docs" / "信用风险规则" / "07_监管原文与规则配置逐条比对.md"


def test_hk_rule_reference_contains_expected_nodes():
    if not RULE_DOC.is_file() or not RULE_DOC_07.is_file():
        import pytest
        pytest.skip("缺少香港规则对照文档")
    text = RULE_DOC.read_text(encoding="utf-8")
    text_07 = RULE_DOC_07.read_text(encoding="utf-8")
    for node in ("RW100-10", "RW100-20", "RW110-19", "RW110-20"):
        assert node in text, "缺少规则节点 " + node
    assert "CLS610" in text_07, "缺少 QNBFI 分类节点 CLS610"
