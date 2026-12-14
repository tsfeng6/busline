# 自托管 OSM PMTiles 矢量底图与合规界线构建指南

## 1. 目标 R2 目录结构（`https://tiles.busline.cc`）

```text
tiles.busline.cc/
├── basemap.pmtiles          # Protomaps 全球/区域矢量底图
├── cn-boundaries.pmtiles    # 中国官方标准国界、十段线、省界与标准中文标注
├── fonts/
│   └── {fontstack}/{range}.pbf   # 自托管 Noto Sans CJK / Latin PBF 字体
└── sprites/
    └── v4/light.{json,png,@2x.json,@2x.png}
```

## 2. `cn-boundaries.pmtiles` 图层与属性约定

| 图层名 (`source-layer`) | 几何类型 | 必需属性 | 说明 |
|---|---|---|---|
| `cn_national_border` | LineString / MultiLineString | `kind="national_border"`, `admin_level=2` | 中国完整国界线（含藏南、阿克赛钦） |
| `cn_nine_dash_line` | LineString / MultiLineString | `kind="nine_dash_line"`, `admin_level=2` | 南海十段线 |
| `cn_provincial_border` | LineString / MultiLineString | `kind="provincial_border"`, `admin_level=4` | 省级行政界线（台湾省使用省级样式） |
| `cn_admin_labels` | Point | `kind`, `name_zh`, `admin_level` | 标准政区与地名标注，见下表 |

`cn_admin_labels.kind` 取值约定：
- `country`：`中国`
- `province`：各省、直辖市、自治区、特别行政区名称（含 `台湾省`）
- `capital`：省会/首府（含 `台北` 按省会样式）
- `region_label` / `island` / `sea_label`：`藏南地区`、`南海诸岛`、`钓鱼岛`、`赤尾屿` 等标准中文标注

## 3. 构建与部署步骤

```bash
# 1. 构建/裁剪 Protomaps 底图
BBOX="70,0,145,56" MAXZOOM=15 ./scripts/basemap/build-basemap.sh

# 2. 生成样例目录并替换为标准 WGS-84 GeoJSON 后编译 cn-boundaries.pmtiles
./scripts/basemap/build-cn-boundaries.sh --init-sample
# （将权威 WGS-84 GeoJSON 放入 ./data/cn-boundaries/）
./scripts/basemap/build-cn-boundaries.sh

# 3. 将 Protomaps fonts/ 与 sprites/ 放入 ./dist-basemap/

# 4. 在 Cloudflare R2 Bucket 规则中应用 scripts/basemap/r2-cors.json

# 5. 同步至 R2
R2_BUCKET="busline-tiles" DIST_DIR="./dist-basemap" ./scripts/basemap/sync-assets.sh
```
