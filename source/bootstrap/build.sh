#!/usr/bin/env bash
# 构建 StartPro Launcher 轻量引导器（Windows x64 单 EXE）。
# 用法：./build.sh [输出目录，默认 dist]
set -euo pipefail
cd "$(dirname "$0")"
OUT="${1:-dist}"
mkdir -p "$OUT"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
  go build -trimpath -buildvcs=false -ldflags="-s -w -buildid=" \
  -o "$OUT/StartPro-Bootstrap.exe" .
ls -l "$OUT/StartPro-Bootstrap.exe"
sha256sum "$OUT/StartPro-Bootstrap.exe"