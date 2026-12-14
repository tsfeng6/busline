#!/usr/bin/env bash
# Build `cn-boundaries.pmtiles` from authoritative WGS-84 GeoJSON sources
# (exported from Natural Resources Ministry standard maps / Tianditu).
# Dependencies: tippecanoe (https://github.com/felt/tippecanoe)
#
# Expected input directory (`IN_DIR`, default `./data/cn-boundaries`):
#   - cn_national_border.geojson   (LineString/MultiLineString: China national border incl. Zangnan & Aksai Chin)
#   - cn_nine_dash_line.geojson    (LineString/MultiLineString: South China Sea ten-dash line)
#   - cn_provincial_border.geojson (LineString/MultiLineString: Provincial borders incl. Taiwan Province)
#   - cn_admin_labels.geojson      (Point: Standard Chinese admin labels; see schema below)
#
# Quick start:
#   ./scripts/basemap/build-cn-boundaries.sh --init-sample
#   ./scripts/basemap/build-cn-boundaries.sh

set -euo pipefail

IN_DIR="${IN_DIR:-./data/cn-boundaries}"
OUT_DIR="${OUT_DIR:-./dist-basemap}"
OUT_FILE="${OUT_DIR}/cn-boundaries.pmtiles"

if [[ "${1:-}" == "--init-sample" ]]; then
  mkdir -p "$IN_DIR"
  cat > "${IN_DIR}/cn_national_border.geojson" <<'EOF'
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": { "kind": "national_border", "admin_level": 2, "name_zh": "中华人民共和国国界" },
      "geometry": { "type": "LineString", "coordinates": [[73.5, 39.5], [79.0, 35.5], [91.5, 27.0], [97.4, 28.2]] }
    }
  ]
}
EOF
  cat > "${IN_DIR}/cn_nine_dash_line.geojson" <<'EOF'
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": { "kind": "nine_dash_line", "admin_level": 2, "name_zh": "南海诸岛十段线" },
      "geometry": { "type": "LineString", "coordinates": [[109.0, 16.5], [109.5, 11.5], [112.0, 4.0], [118.0, 10.0], [122.0, 21.5]] }
    }
  ]
}
EOF
  cat > "${IN_DIR}/cn_provincial_border.geojson" <<'EOF'
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": { "kind": "provincial_border", "admin_level": 4, "name_zh": "省界示例" },
      "geometry": { "type": "LineString", "coordinates": [[115.4, 40.9], [117.5, 40.2], [116.8, 39.5]] }
    }
  ]
}
EOF
  cat > "${IN_DIR}/cn_admin_labels.geojson" <<'EOF'
{
  "type": "FeatureCollection",
  "features": [
    { "type": "Feature", "properties": { "kind": "country", "admin_level": 2, "name_zh": "中国" }, "geometry": { "type": "Point", "coordinates": [104.2, 35.8] } },
    { "type": "Feature", "properties": { "kind": "province", "admin_level": 4, "name_zh": "台湾省" }, "geometry": { "type": "Point", "coordinates": [120.96, 23.70] } },
    { "type": "Feature", "properties": { "kind": "capital", "admin_level": 4, "name_zh": "台北" }, "geometry": { "type": "Point", "coordinates": [121.565, 25.033] } },
    { "type": "Feature", "properties": { "kind": "capital", "admin_level": 4, "name_zh": "北京" }, "geometry": { "type": "Point", "coordinates": [116.407, 39.904] } },
    { "type": "Feature", "properties": { "kind": "island", "admin_level": 6, "name_zh": "钓鱼岛" }, "geometry": { "type": "Point", "coordinates": [123.475, 25.745] } },
    { "type": "Feature", "properties": { "kind": "sea_label", "admin_level": 6, "name_zh": "南海诸岛" }, "geometry": { "type": "Point", "coordinates": [114.5, 12.0] } },
    { "type": "Feature", "properties": { "kind": "region_label", "admin_level": 5, "name_zh": "藏南地区" }, "geometry": { "type": "Point", "coordinates": [94.5, 28.1] } }
  ]
}
EOF
  echo "==> Sample GeoJSON files written to ${IN_DIR}/"
  echo "Replace them with your authoritative WGS-84 standard map GeoJSON before production deploy."
  exit 0
fi

if ! command -v tippecanoe >/dev/null 2>&1; then
  echo "Error: tippecanoe not found."
  echo "Install via Homebrew: brew install tippecanoe"
  exit 1
fi

for f in cn_national_border.geojson cn_nine_dash_line.geojson cn_provincial_border.geojson cn_admin_labels.geojson; do
  if [[ ! -f "${IN_DIR}/${f}" ]]; then
    echo "Error: missing ${IN_DIR}/${f}"
    echo "Run '$0 --init-sample' to generate the directory and sample schema."
    exit 1
  fi
done

mkdir -p "$OUT_DIR"

echo "==> Building ${OUT_FILE} via tippecanoe..."
tippecanoe \
  --output="$OUT_FILE" \
  --force \
  --minimum-zoom=1 \
  --maximum-zoom=14 \
  --no-feature-limit \
  --no-tile-size-limit \
  --simplification=2 \
  --detect-shared-borders \
  --named-layer="cn_national_border:${IN_DIR}/cn_national_border.geojson" \
  --named-layer="cn_nine_dash_line:${IN_DIR}/cn_nine_dash_line.geojson" \
  --named-layer="cn_provincial_border:${IN_DIR}/cn_provincial_border.geojson" \
  --named-layer="cn_admin_labels:${IN_DIR}/cn_admin_labels.geojson"

echo "==> Built ${OUT_FILE} successfully."
