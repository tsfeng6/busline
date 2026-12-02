# Cloudflare Pages 与 R2 试运行

Cloudflare Pages 只部署 `dist`。城市线路快照、历史数据、线网瓦片、缩略图和规划索引由发布脚本单独生成，放入私有 R2 存储桶。Pages Function 继续在同源 `/city-data/v1/` 提供读取，因此浏览器无需 R2 密钥。检索、提交、账号和排行榜仍使用现有 EdgeOne 服务。

## 配置预览

1. 创建一个专用的 Cloudflare Pages 项目和 R2 桶。使用 Direct Upload 项目，以便由 GitHub Actions 部署。为 Pages 的 Preview 环境增加名为 `CITY_DATA` 的 R2 绑定，指向试运行桶。保持 R2 公开访问关闭。
2. 设置 GitHub 仓库变量 `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_PAGES_PROJECT`、`CITY_R2_BUCKET`。配置仓库密钥 `CLOUDFLARE_API_TOKEN`（仅用于 Pages 部署）、`CITY_R2_ACCESS_KEY_ID`、`CITY_R2_SECRET_ACCESS_KEY`（使用限制到该桶的 R2 S3 访问令牌）。
3. 首次试运行可推送到 GitHub 的 `codex/cloudflare-r2-trial` 分支，触发 `Publish Cloudflare Pages and R2` 并发布到 Pages 的 `r2-trial` 预览分支。工作流进入默认分支后也可手动运行。验证 Pages 分支网址后，把实际预览来源加到 EdgeOne 的 `ALLOWED_ORIGINS`。若高德 Key 配置了域名白名单，也需加入预览域名。
4. 核对 `/city-data/v1/publication.json`、`/city-data/v1/planner-v1/index.json` 以及地图、规划和上传入口。前端构建会检查 `dist` 不包含 `city-data`。

## 正式切换

预览通过后，为 Pages 的 Production 环境配置 `CITY_DATA`，并设置仓库变量 `BUSLINE_SITE_HOST=cloudflare`。后续网站发布和城市上传后的刷新会走 Cloudflare 工作流。配置自定义域名和 DNS 前保留原站点，生产分支可通过 `CLOUDFLARE_PAGES_BRANCH` 指定，默认是 `main`。

R2 先上传完整快照，再更新 `active.json`。上传中断时，现有公开版本继续可读。Pages 对短期仍被引用的不可变文件可回读上一版本。同一份数据提交和发布格式会复用已上传版本，前端单独更新无需重新上传数据。如果改变静态数据的发布格式，请更新仓库变量 `CITY_R2_RELEASE_LABEL`（默认为 `v1`）。每份新的线路数据仍使用独立版本目录，历史发布会占用额外空间。清理旧版本前先确认当前及上一版本目录需要保留。

- [Cloudflare Pages 的 R2 绑定](https://developers.cloudflare.com/pages/functions/bindings/#r2-buckets)
- [通过 S3 兼容工具上传 R2 对象](https://developers.cloudflare.com/r2/objects/upload-objects/)
