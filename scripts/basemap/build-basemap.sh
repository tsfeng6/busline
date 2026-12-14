#!/usr/bin/env bash
# Build or extract Protomaps global/regional vector basemap (`basemap.pmtiles`).
# Dependencies: pmtiles CLI (https://github.com/protomaps/go-pmtiles/releases)
#
# Usage:
#   # 1. Extract China + East Asia region (smaller & faster, ~2.5 GB):
#   BBOX="70,0,145,56" MAXZOOM=15 ./scripts/basemap/build-basemap.sh
#
#   # 2. Extract global overview + China detail, or download a full global build:
#   PROTOMAPS_BUILD="20250401" MODE=global ./scripts/basemap/build-basemap.sh

set -euo pipefail

OUT_DIR="${OUT_DIR:-./dist-basemap}"
OUT_FILE="${OUT_DIR}/basemap.pmtiles"
PROTOMAPS_BUILD="${PROTOMAPS_BUILD:-20250401}"
SOURCE_URL="${SOURCE_URL:-https://build.protomaps.com/${PROTOMAPS_BUILD}.pmtiles}"
MODE="${MODE:-extract}"   # extract | global
BBOX="${BBOX:-70,0,145,56}"
MAXZOOM="${MAXZOOM:-15}"

mkdir -p "$OUT_DIR"

if ! command -v pmtiles >/dev/null 2>&1; then
  echo "Error: pmtiles CLI not found."
  echo "Install via Homebrew: brew install protomaps/tap/pmtiles"
  echo "Or download binary from: https://github.com/protomaps/go-pmtiles/releases"
  exit 1
fi

echo "==> Source: ${SOURCE_URL}"
echo "==> Output: ${OUT_FILE}"

if [[ "$MODE" == "global" ]]; then
  echo "==> Downloading global Protomaps PMTiles (note: ~120 GB)..."
  curl -L --fail --continue-at - -o "$OUT_FILE" "$SOURCE_URL"
else
  echo "==> Extracting bbox=${BBOX}, maxzoom=${MAXZOOM}..."
  pmtiles extract "$SOURCE_URL" "$OUT_FILE" \
    --bbox="$BBOX" \
    --maxzoom="$MAXZOOM"
fi

echo "==> Verifying PMTiles archive header..."
pmtiles show "$OUT_FILE"

cat <<'EOF'

Note on China boundary compliance:
- `src/map/basemapStyle.ts` masks all native `protomaps` boundaries and conflicting
  country/capital/Zangnan place labels inside China and surrounding sensitive areas
  using `CN_COMPLIANCE_MASK_POLYGON`, and overlays authoritative boundaries & labels
  from `cn-boundaries.pmtiles`.
- Build `cn-boundaries.pmtiles` with `./scripts/basemap/build-cn-boundaries.sh`
  before syncing both archives to Cloudflare R2 (`https://tiles.busline.cc`).
EOF
