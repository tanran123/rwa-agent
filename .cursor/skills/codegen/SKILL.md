---
name: codegen
description: >-
  按仓库结构说明生成前端页面、Koa 接口、库表或计算步骤的代码。在用户说加功能、新增页面、新增接口、加菜单、加字段、加一个计算步、生成代码时使用。
---

# 按结构说明写代码

用户提出一个功能时，先读仓库根目录 `AGENTS.md`，再按它点名的说明写文件。

1. 读 `AGENTS.md`、`README.md`、`CONTENT.md`，判断改 `client/`、`server/`、`agent/` 还是 `knowledge/`。
2. 打开对应的 `client/README.md`、`server/README.md`、`agent/README.md` 或 `knowledge/README.md`，只按里面的清单落文件。
3. 写字段、路径、列名或样式类之前，打开 `AGENTS.md` 里「什么必须从文件里抄」对应的源文件。本轮没打开的名字不要写进代码。
4. 跨层时顺序是库表、接口、前端 API、页面和菜单。计算步按 `CONTENT.md` 第 4 节。
5. 回复里列出文件路径、对应清单的哪一条，以及核对过的源文件。

不要编造领域常量或金额。不要把密钥写进代码。
