---
name: calculation-order
description: 计算顺序。问做到哪一步、某一步能不能算时使用。
---

# 计算顺序

只有写进 `agent/core/pipeline/registry.py` 的 `ENABLED` 的步骤会执行。当前 ENABLED 是 example。问做到哪一步时调用工具 pipeline_steps，只按工具原文说。

名单里没有的步骤停住。不要编造金额或结果。数字只使用工具返回的原文。
