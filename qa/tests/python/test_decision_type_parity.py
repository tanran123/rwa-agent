"""决策类型一致性：QA 夹具镜像必须与产品枚举完全相等。

E2E 夹具曾注入 decisionType="manual"，而产品枚举里没有这个值
（真实流水线会把未知类型归一化为 missing），导致 E2E 验证了一个
不可能出现的状态。本用例把这种漂移固定成失败。
"""

from __future__ import annotations

import json
from pathlib import Path

from agent.llm.capabilities.product_group import _DECISION_TYPES, _MAPPING_TYPES

QA_ROOT = Path(__file__).resolve().parents[2]
MIRROR = QA_ROOT / "fixtures" / "decision-types.json"


def test_fixture_decision_types_match_product():
    data = json.loads(MIRROR.read_text(encoding="utf-8"))
    assert set(data["decisionTypes"]) == set(_DECISION_TYPES), (
        "QA 镜像与产品 _DECISION_TYPES 不一致："
        + str(sorted(data["decisionTypes"]))
        + " vs "
        + str(sorted(_DECISION_TYPES))
    )


def test_fixture_mapping_types_match_product():
    data = json.loads(MIRROR.read_text(encoding="utf-8"))
    assert set(data["mappingTypes"]) == set(_MAPPING_TYPES), (
        "QA 镜像与产品 _MAPPING_TYPES 不一致"
    )
