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
