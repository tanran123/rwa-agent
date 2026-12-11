---
name: page-actions
description: 按当前页面的对话填写或保存表单。只处理这一页已经列出的表单和接口。
---

# 当前页面操作

只处理当前页面。字段值只使用这次对话里已经说出的内容。

用户要在这一页填写、修改或保存时，先用白话写出建议和还缺的项。不要编造接口，也不要补对话里没说的值。然后调用工具 page_actions。不要在回答里写 JSON。不要提 path、form、fields、save、page_actions 或技能名。这一页没有可填表单时，直接说做不了。

- path 必须是当前页面。
- form 和 fields 的 key 只能用这一页列出的。
- 用户明确要保存时，save 设为 true。
- 只是询问时，save 设为 false。
- 删除不要放进 actions。
- 不要输出跳到别的页面的步骤。
- 计算文件仍用工具，不要放进 actions。
- 没有要执行的操作时，不要调用 page_actions，也不要在回答里写 {"actions":[]}。
