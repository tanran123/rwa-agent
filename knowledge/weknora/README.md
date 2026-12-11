# 外部知识库示例

对接代码放这个目录。不要拿 `../local/` 里的 Markdown 当外部库的回答。

地址和密钥只读仓库根目录 `.env`：

- `WEKNORA_BASE_URL`
- `WEKNORA_API_KEY`

`weknora.py` 示范怎么读这两项。真正发请求的函数留给领域自己写，不要在壳里编接口路径。
