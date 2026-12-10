# 东京数据源与前端发布

线上读取路径保持为 `/city-data/v1/`。Nginx 从 `/srv/busline-data/current/city-data/` 读取。相对路径 `provinces/index.json` 列出省级分组，各省索引列出城市、地区或原有非城市数据集。实际快照存放在 `provinces/省份/数据集/`，旧城市地址由相对符号链接保留。共享瓦片保留原有空间路径。未知条目归入「未归类」，可在数据根目录的 `province-overrides.json` 用数据集目录名指定省级名称。

## 安装现有数据及上传服务

将这一版本的代码放到 `/opt/busline-server`，安装 Node.js 22 和 Git，在代码目录执行 `npm ci`。以下命令假设旧站目录与东京试部署一致。

```bash
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin busline-data
sudo install -d -o busline-data -g busline-data -m 0755 /srv/busline-data
sudo install -d -o busline-data -g busline-data -m 0700 /srv/busline-data/tmp
cd /opt/busline-server
sudo -u busline-data node --import tsx scripts/tokyo-city-data.ts seed /var/www/busline-trial/current
```

迁移先复制并核对数据集总数，然后才建立 `current` 链接。保留原试部署目录。创建仅 root 可读的 `/etc/busline-data.env`，用原文件上传密钥设置 `CITY_FILE_UPLOAD_KEY`，另设独立随机值 `CALLBACK_SECRET` 和 `RATE_LIMIT_SALT`（可分别用 `openssl rand -hex 32`）。不要把这些值提交到 GitHub。

```bash
sudo install -m 0644 deploy/tokyo/busline-data.service /etc/systemd/system/busline-data.service
sudo systemctl daemon-reload
sudo systemctl enable --now busline-data
sudo install -m 0644 deploy/tokyo/city-data-cache.nginx /etc/nginx/conf.d/00-busline-data-cache.conf
sudo install -m 0644 deploy/tokyo/city-data.nginx /etc/nginx/snippets/busline-city-data.conf
```

在 `busline.cc` 的 HTTPS `server` 块加上 `include /etc/nginx/snippets/busline-city-data.conf;`。若已有同名 `location`，用片段中的定义替换。执行 `sudo nginx -t && sudo systemctl reload nginx`。先验证主域名的 `/city-data/v1/publication.json`、`/city-data/v1/provinces/index.json` 和一个旧瓦片。切换后的第一批上传会补建规划瓦片并预热发布缓存，所需时间和临时空间高于后续增量更新。查看进度用 `sudo journalctl -u busline-data -f`。

## 重排已上线的数据

更新服务器的发布脚本后，在上传队列空闲时暂停上传服务。重排命令复制当前数据到新发布目录、校验总数，然后一次切换 `current`，无需重新计算瓦片。它保留上一份发布目录。复制前确认数据盘有足够空间容纳一次现有发布。

```bash
cd /opt/busline-server
sudo systemctl stop busline-data
sudo -u busline-data node --import tsx scripts/tokyo-city-data.ts reorganize
sudo systemctl start busline-data
```

安装更新后的两个 Nginx 配置文件，测试后重载。JSON 响应按请求压缩。带哈希的 BVPK 和线路瓦片允许缓存 30 天，目录和版本指针继续校验。

## GitHub 只发布前端

创建专用 SSH 部署用户，只让它写 `/var/www/busline-frontend`。将 `receive-frontend.sh` 安装为 root 所有的 `/usr/local/sbin/busline-receive-frontend`（权限 0755）。部署公钥在 `authorized_keys` 中使用 `restrict,command="/usr/local/sbin/busline-receive-frontend"`。初次切换可以让该目录的 `current` 指向原试部署站点，再把 HTTPS 虚拟主机的 `root` 改为 `/var/www/busline-frontend/current`。独立数据仍由上面的 Nginx 片段从 `/srv/busline-data` 提供。

在 GitHub Actions 配置：

- Variable `BUSLINE_SITE_HOST` 为 `tokyo`。
- 上传服务已通过验证后，将 Variable `TOKYO_FILE_UPLOADS_ENABLED` 改为 `true`。
- Variable `TOKYO_DEPLOY_TARGET` 为 `部署用户名@43.153.147.45`。
- Secret `TOKYO_DEPLOY_KEY` 为专用部署私钥，公钥写入部署用户的 `authorized_keys`。
- Secret `TOKYO_KNOWN_HOSTS` 为通过服务器控制台核验过的 SSH 主机公钥记录。
- 保留原有高德、游戏和检索网关配置。

合并到 `main` 后，Actions 只构建并传输前端，原子切换网页目录。文件导入页用同域 `/city-upload/`，分片、校验、快照及瓦片发布均在东京完成。地图读取路径无需变化。公众号配置继续使用与东京服务相同的上传密钥。

## 绘制线路图审核队列

`/edit` 提供地图绘制、批量变更提交及按城市审核，`/admin` 提供账号标签管理。审核通过的提交保留待发布状态，供后续增量发布流程消费。普通用户必须登录现有账号才能提交。审核权限由东京服务器上的审核队列数据库保存。

在测试服务器的 `/etc/busline-data.env` 配置 `ROUTE_EDITOR_ENABLED=true`、`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`ROUTE_ADMIN_KEY` 和至少 32 字符的独立 `ROUTE_ADMIN_SESSION_SECRET`。将可信维护账号的 ID 写入 `ROUTE_ADMIN_OWNERS`（逗号分隔）。这些账号登录并输入管理员密钥后，可为已访问编辑系统的用户分配标签。审核某城仍要求同时拥有管理员标签和该城市标签。生产前端入口通过 Actions 变量 `TOKYO_ROUTE_EDITOR_ENABLED=true` 开启。

审核队列试运行会转交旧的文件上传入口。请在增量发布接入并完成验收后再对生产用户开启该开关。账号和成绩迁移独立进行。

### 线路修改池

用户提交审核后，已有线路的修改和删除会写入 `edit_pool`，保存该线路当前最新的待审版本。其他人打开同一线路时会自动载入池中的版本。后提交的待审修改会合并取代前一份待审修改：前者标记为「已合并」，后者被驳回后前者恢复待审。审核页按「线上已发布版本 → 池中最新版本」对比；审核通过并完成发布后，对应线路的池记录自动清除。新增线路仍走原有审核流程，不进入修改池。

### 定期清理

`scripts/cleanup-storage.ts` 负责每日/每周清理，发布进行中或已批准队列非空时自动跳过：

- 每日 04:30：删除旧瓦片临时目录；前端 release 只保留当前和上一份；nginx access 日志超过 200MB 时轮转；删除 7 天前已发布的批量 `edit_items`。
- 每周日 05:00：清空各城市历史快照、把 `snapshots` 的 git 历史压缩成当前一份、VACUUM 数据库。

安装定时器：

```bash
sudo install -m 0644 deploy/tokyo/busline-cleanup-daily.service deploy/tokyo/busline-cleanup-daily.timer \
  deploy/tokyo/busline-cleanup-weekly.service deploy/tokyo/busline-cleanup-weekly.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now busline-cleanup-daily.timer busline-cleanup-weekly.timer
```

## 账号、成绩与头像

生产账号服务运行在东京的 `/srv/busline-local-accounts`。该服务包含 PostgreSQL、Auth、PostgREST 和头像存储，仅通过回环地址 `127.0.0.1:8790` 接受站内调用。浏览器访问主域名的 `/account-gateway/`，微信公众号继续使用 `upload.busline.cc/wechat/callback`。

- `stage-local-accounts.sh` 准备或重启账号服务。保留该目录的 `.env`，其中包含数据库密码和登录签名密钥。
- `restore-local-accounts.sh` 将托管项目导出的数据库备份导入空的东京数据库。它恢复账号、身份、业务表及头像桶。头像文件需要另外迁移。原有的登录会话需要重新建立。
- `check-local-accounts.py compare` 接受原账号网关环境文件，对比两边账号和业务数据并同步头像。`smoke` 接受网关基地址，可另传线路编辑服务基地址，用临时账号验证登录和会话。
- 生产网关及审核服务均设置 `BUSLINE_LOCAL_ACCOUNTS=true`、`SUPABASE_URL=http://127.0.0.1:8790`，并使用本机生成的密钥。审核服务的账号目录密钥在 `/etc/busline-route-directory.env`。数据库和头像文件均需纳入服务器备份。

后台管理员登录后拥有所有城市的审核权限，也可以审核自己提交的线路。管理后台仍需管理员密钥解锁。普通城市审核员可审核授权城市内的待审线路，包括自己提交的线路；顶层管理员账号的提交仍仅由管理员处理。

## 城市快照贡献清单

审核发布及东京上传的新 BVPK 快照会在清单中附上 `contributions`。客户端按城市目录解析其中的路径，校验原始 JSON 字节的 SHA-256，再用 Ed25519 验证签名。签名载荷是当前快照清单去掉 `contributions.signature` 后的紧凑 JSON，保留字段顺序，`publicKey` 为 Base64 编码的 SPKI DER。核对来源时应从 Busline 官方渠道取得并固定公钥，不能信任来路不明的清单所附公钥。每份贡献文件只记录新增条目，通过 `previous` 的路径和 SHA-256 引用旧记录。没有新贡献时直接复用已有文件。导出快照时应一起保留快照清单、分片和贡献链所引用的文件。

`firstRecordedIn` 标注贡献首次入账的快照。后续快照可能收录同一线路过去的贡献，当前方向应结合其 ID、摘要及版本判断。`matchedHistoricalRecord` 表示与已有发布记录匹配的历史条目。`unknown` 表示没有可核实的送审来源。文件只包含公开署名和来源类别，协议签署时间、内部账号标识、理由及照片留在审核服务。

签名私钥由发布服务生成在数据根目录的 `contribution-signing.pem`，权限为 0600。按发布密钥管理并备份，禁止加入数据 Git 仓库或静态目录。城市数据仓库保留旧清单及其贡献文件。旧快照可在暂停发布并取得发布锁后补记：

```sh
node --import tsx scripts/publish-route-edits.ts backfill-contributions /srv/busline-data
node --import tsx scripts/tokyo-city-data.ts publish /srv/busline-data
```

补记只处理当前及保留的 BVPK 快照中能按方向 ID 与线路内容匹配的已发布记录。
