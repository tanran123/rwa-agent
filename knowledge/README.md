# 规则包

本目录是领域规则的槽。对照示例：

| 路径 | 作用 |
| --- | --- |
| `local/` | 本地 Markdown / JSON。现有 `示例规则.md`、`示例参数.json` |
| `weknora/` | 外部知识库对接。现有 `weknora.py` 只读根目录 `.env` 的 `WEKNORA_BASE_URL`、`WEKNORA_API_KEY` |

加领域规则时：

- 本地正文放 `local/`，照着那两份示例改或另加文件
- 外部知识库请求放 `weknora/`，不要拿 `local/` 里的文件当外部库的回答
- 地址和密钥写在仓库根目录 `.env`，不要另写一份

对话技能 `local-rules` 通过工具 `local_rules` 读 `local/`。清单改了同时改本文件。
