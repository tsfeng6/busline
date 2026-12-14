#!/usr/bin/env bash
# Sync self-hosted PMTiles archives, fonts, and sprites to Cloudflare R2 (`tiles.busline.cc`).
#
# Supported uploaders (auto-detected):
#   1. rclone (configure remote named `r2` via `rclone config`)
#   2. aws CLI (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `R2_ENDPOINT`)
#
# Usage:
#   R2_BUCKET="busline-tiles" DIST_DIR="./dist-basemap" ./scripts/basemap/sync-assets.sh

set -euo pipefail

DIST_DIR="${DIST_DIR:-./dist-basemap}"
R2_BUCKET="${R2_BUCKET:-busline-tiles}"
RCLONE_REMOTE="${RCLONE_REMOTE:-r2}"

if [[ ! -d "$DIST_DIR" ]]; then
  echo "Error: DIST_DIR '${DIST_DIR}' not found."
  exit 1
fi

if command -v rclone >/dev/null 2>&1; then
  echo "==> Syncing via rclone to ${RCLONE_REMOTE}:${R2_BUCKET}..."
  for file in basemap.pmtiles cn-boundaries.pmtiles; do
    if [[ -f "${DIST_DIR}/${file}" ]]; then
      rclone copyto "${DIST_DIR}/${file}" "${RCLONE_REMOTE}:${R2_BUCKET}/${file}" \
        --header-upload "Cache-Control: public, max-age=604800" \
        --header-upload "Content-Type: application/vnd.pmtiles" \
        --progress
    fi
  done
  if [[ -d "${DIST_DIR}/fonts" ]]; then
    rclone sync "${DIST_DIR}/fonts" "${RCLONE_REMOTE}:${R2_BUCKET}/fonts" \
      --header-upload "Cache-Control: public, max-age=31536000, immutable" \
      --transfers=16 \
      --progress
  fi
  if [[ -d "${DIST_DIR}/sprites" ]]; then
    rclone sync "${DIST_DIR}/sprites" "${RCLONE_REMOTE}:${R2_BUCKET}/sprites" \
      --header-upload "Cache-Control: public, max-age=31536000, immutable" \
      --transfers=16 \
      --progress
  fi
elif command -v aws >/dev/null 2>&1 && [[ -n "${R2_ENDPOINT:-}" ]]; then
  echo "==> Syncing via AWS CLI to s3://${R2_BUCKET} (${R2_ENDPOINT})..."
  for file in basemap.pmtiles cn-boundaries.pmtiles; do
    if [[ -f "${DIST_DIR}/${file}" ]]; then
      aws s3 cp "${DIST_DIR}/${file}" "s3://${R2_BUCKET}/${file}" \
        --endpoint-url "$R2_ENDPOINT" \
        --content-type "application/vnd.pmtiles" \
        --cache-control "public, max-age=604800"
    fi
  done
  if [[ -d "${DIST_DIR}/fonts" ]]; then
    aws s3 sync "${DIST_DIR}/fonts" "s3://${R2_BUCKET}/fonts" \
      --endpoint-url "$R2_ENDPOINT" \
      --cache-control "public, max-age=31536000, immutable"
  fi
  if [[ -d "${DIST_DIR}/sprites" ]]; then
    aws s3 sync "${DIST_DIR}/sprites" "s3://${R2_BUCKET}/sprites" \
      --endpoint-url "$R2_ENDPOINT" \
      --cache-control "public, max-age=31536000, immutable"
  fi
else
  echo "Error: install rclone (recommended) or aws CLI with R2_ENDPOINT set."
  exit 1
fi

echo "==> R2 sync complete. Verify HTTP 206 Range support:"
echo "    curl -I -H 'Range: bytes=0-126' https://tiles.busline.cc/basemap.pmtiles"
