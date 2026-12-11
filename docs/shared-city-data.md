# 城市线路共享数据

## 读取与发布

浏览器从同源 `/city-data/v1/` 读取东京发布的静态数据。推荐先读取 `publication.json` 和 `provinces/index.json`，再按省级索引查找城市。原有 `/city-data/v1/<城市>/` 路径继续通过相对符号链接兼容旧客户端。

```text
city-data/v1/publication.json
city-data/v1/provinces/index.json
city-data/v1/北京/latest.json
city-data/v1/北京/meta.json
city-data/v1/北京/bvpk/<SHA-256>.bvpk
city-data/v1/北京/history.json
```

客户端兼容旧 JSON、旧 gzip 分片和 BVPK1。地图普通浏览使用视野瓦片和浏览器本地行政区边界，查看完整线路、历史或游戏出题时按需读取快照。加载失败时重试同源资源。城市入口的 404 表示尚未发布，已引用分片缺失则视为暂不可用。

东京数据服务通过审核队列或授权文件导入接收数据。发布前校验格式和快照标识，以增量方式更新数据、瓦片与索引，再原子切换 `/srv/busline-data/current`。不完整快照仍标记为 `retrievalComplete: false`，供读取方识别。已有数据的格式、归属和贡献署名随清单保存。

## 运维

- 前端发布与城市数据发布独立。东京前端构建使用 `VITE_CITY_DATA_ENABLED=true`，并保持构建产物内无 `city-data`。
- 数据读取使用东京 Nginx 静态映射。上传走 `/city-upload/`，线路投稿和审核走 `/route-editor/`。日常运维以 [东京部署手册](../deploy/tokyo/README.md) 和 [城市发布流程](./city-actions-deployment.md) 为准。
- `scripts/retain-city-history.ts` 用于只读核对当前及历史快照。存储兼容和数据回滚参见 [BVPK1 迁移报告](./city-bvpk-migration.md)。

应使用获得授权的来源数据。坐标、格式和版本校验只能确认数据结构及发布一致性，单条线路的真实性仍需结合来源或审核证据判断。
