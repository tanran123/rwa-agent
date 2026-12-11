# 写代码

这个文件给 Cursor 和其他编程助手用。用户说要加功能时，按这里写代码。

用户加功能时往往只给一句片段。自己对上现有页面、接口和库表，按根目录 `README.md` 和 `CONTENT.md` 做完。只有源文件里没有那个名字时才停下来问。

没有在本轮打开过的文件，就当作不存在。不要凭记忆补字段、路径、金额或示例数据。缺了就停下来，写出打开过的文件和缺的名字，不要编一个看起来合理的名字填上。

## 协作

结构约定在：根目录 `README.md`、`CONTENT.md`、`client/README.md`、`server/README.md`、`agent/README.md`、`knowledge/README.md`。先读说明，再打开要对齐的源文件，最后才改代码。说明里没有的目录不要新建。改了目录或清单，同时改对应的说明。

1. 读 `README.md`，判断功能属于前端、后端、计算智能体还是规则库。
2. 只打开要改的那一层，并按其中的清单落文件。
3. `agent/core/` 是纯 Python，禁止 import `agent.llm`；只有 `agent/llm/` 能调模型。
4. 一层不够时顺序：库表、接口、前端 API、页面和菜单。计算步骤不走这四步，按 `agent/README.md` 单独加目录。
5. 写每一处引用之前，打开被引用的文件，确认名字已经在里面。
6. 做完后列出新建和修改的文件。拿不准的值不要写进代码。

## 什么必须从文件里抄

| 要写的内容 | 先打开 |
| --- | --- |
| 页面长什么样 | `client/src/view/sample/ItemsView.vue` |
| 菜单和路由 | `client/src/utils/nav.js`、`client/src/router/index.js` |
| 当前客户、机构、地区、版本 | `client/src/store/index.js` 的 `state`。页面用 `useContext().session` |
| 接口路径 | `server/src/index.js` 已有的 `router.get` / `post` / `put`。前端 `client/src/api/*.js` 不要自己加 `/api` |
| 返回字段 | 同一个路由函数里的 `ctx.body` |
| 表和列 | `sql/001_schema.sql` |
| 加载和报错 | `client/src/components/AsyncView.vue`，属性只有 `load` |
| 样式类名 | `client/src/assets/css/` 里已经出现的类 |
| 计算步骤名单 | `agent/core/pipeline/registry.py` 的 `ENABLED` |
| 各步说明 | `agent/llm/prompts/agents/<名字>/AGENTS.md` |
| 智能体返回 | `reply`、`pages`（空数组）、`threadId`、`confirm`、`actions` |
| 加领域要准备什么 | `CONTENT.md` |

## 页面上下文里实际有的字段

`session`：`ready`、`error`、`customers`、`jurisdictions`、`versions`、`orgs`、`customerId`、`orgId`、`jurisdiction`、`versionId`、`baseDate`、`versionContextHidden`。

## 不能出现的写法

不要新增 npm 或 pip 依赖，除非用户明确要求，并且 `client/package.json` 或 `requirements.txt` 里本来就有这个包。
不要新建第二套 axios、路由或 Vuex。不要在 `.vue` 里直接写 `fetch` 或 `axios`。
不要在前端或 Koa 里另写一套计算结果。
某步的 `program.run` 还不能用真实输入跑通时，不要把它写进 `ENABLED`。
密钥不要写进代码，也不要提交 `.env`。
