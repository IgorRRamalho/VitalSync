"""A missing metric is unknown, never evidence that a rule cleared."""

import operator
from dataclasses import dataclass

from .models import Automation, Condition, Rules

OPS = {"gt": operator.gt, "lt": operator.lt, "gte": operator.ge, "lte": operator.le}


@dataclass
class Result:
    status: str
    value: float = 0
    threshold: float = 0
    policy: Automation | None = None


def conditions(state, rules: Rules, policies: dict[int, Automation], now):
    quiet = rules.silence_seconds
    age = now - state["timestamp"]
    offline = age >= quiet
    results = {"silence": Result("active" if offline else "resolved", int(age), quiet)}

    def check(tests: list[Condition]):
        if offline:
            return Result("offline")
        if any(now - state["times"].get(c.metric, float("-inf")) >= quiet for c in tests):
            return Result("stale")
        active = all(OPS[c.operator](state[c.metric], c.value) for c in tests)
        return Result("active" if active else "resolved", state[tests[0].metric], tests[0].value)

    results["high_hr"] = check([Condition(metric="hr_bpm", operator="gt", value=rules.hr_limit)])
    results["battery"] = check(
        [Condition(metric="battery", operator="lte", value=rules.battery_limit)]
    )
    if rules.stationary_minutes:
        result = check([Condition(metric="steps", operator="gte", value=0)])
        if result.status == "active":
            minutes = int((now - state["last_step_change"]) / 60)
            result = Result(
                "active" if minutes >= rules.stationary_minutes else "resolved",
                minutes,
                rules.stationary_minutes,
            )
        results["stationary"] = result
    for id, policy in policies.items():
        if policy.device_id and policy.device_id != state["device_id"]:
            continue
        if policy.group and policy.group != state.get("group"):
            continue
        result = check(policy.conditions)
        result.policy = policy
        results[f"rule-{id}"] = result
    return results
