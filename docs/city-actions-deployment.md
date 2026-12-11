# 城市数据在东京的上传、审核与发布

## 线上流程

1. 普通用户从 `/edit/` 登录并向 `/route-editor/` 提交线路变更或批量数据。东京 8471 端口的 `busline-data.service` 处理草稿、证据和审核。审核通过后，发布进程把新快照与贡献清单写入东京数据仓库，增量更新快照索引、瓦片和搜索。
2. 经授权的直接文件导入使用同源 `/city-upload/`，同样由 8471 处理。网关校验导入权限和分片，读取本地上传后放入发布队列。若服务启用了 `ROUTE_REVIEW_UPLOADS_REQUIRED`，相关直接导入端点会提示用户改到绘制页送审。
3. 发布成功后切换独立数据目录 `/srv/busline-data/current`。Nginx 按 `/city-data/v1/` 提供清单与分片。前端读取同源数据，并在可用时核对任务返回的快照 ID。

服务环境文件为 `/etc/busline-data.env`，数据根目录默认为 `/srv/busline-data`。上传密钥、回调签名密钥和限流盐留在服务端。账号和巴士猜线由东京 8472 及 Supabase 提供，配置见 [账号部署](./supabase-game-auth.md)。服务安装、Nginx 和数据发布见 [东京部署手册](../deploy/tokyo/README.md)。

## GitHub Actions 的职责

- `deploy-tokyo.yml` 负责构建前端和通过 SSH 发布到东京，由 `main` 的推送或手动运行触发。产物不包含城市快照或瓦片。
- `update-city-data.yml` 保留手动调度的采集、诊断和兼容数据任务。诊断模式只发固定的小请求。其他模式需要网关签发的任务 ID、可接收签名回调的地址和相应密钥，产出保存在 `busline-data` 分支。这些任务不会触发前端发布，正常东京上传与审核使用本地队列。
- 维护采集任务从签名配置接口读取高德服务 Key，并按脚本规则回退至配置的 `AMAP_WEB_SERVICE_KEY`。采集 Key 和签名密钥均为服务端或 Actions 密钥。

## 验证

在测试环境提交一个小批次，确认审核或文件任务推进，检查新快照可以从 `/city-data/v1/` 读回，再验证同一城市的搜索与瓦片。通过 `journalctl -u busline-data` 查看服务日志，通过站点的发布清单核对数据版本。自动化回归使用 `npm run test:city-data` 和 `npm run test:account-gateway`。
