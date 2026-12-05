from agent.llm.workflows.group_config.graph import _after_prepare, _route


def test_route_answer_local_refine_and_propose():
    assert _route({"intent": {"type": "answer"}}) == "answer"
    assert _route({"intent": {"type": "local_refine"}}) == "refine"
    assert _route({"intent": {"type": "global_refine"}}) == "refine"
    assert _route({"intent": {"type": "propose"}}) == "propose"
    assert _route({"intent": {"type": "review"}}) == "review"


def test_route_composite_without_refine_goes_review():
    state = {
        "intent": {
            "type": "composite",
            "tasks": [{"type": "answer"}, {"type": "review", "scope": "group"}],
        }
    }
    assert _route(state) == "review"


def test_route_composite_with_propose_goes_composite():
    state = {
        "intent": {
            "type": "composite",
            "tasks": [{"type": "propose"}, {"type": "review", "scope": "group"}],
        }
    }
    assert _route(state) == "composite"


def test_resume_bypasses_classify():
    assert _after_prepare({"resume": True}) == "merge"
    assert _after_prepare({"resume": False}) == "classify"
