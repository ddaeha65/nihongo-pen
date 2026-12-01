#!/usr/bin/env bash
# GitHub Pages 배포: 저장소(ddaeha65/nihongo-pen)가 이미 만들어진 뒤 실행하세요.
set -euo pipefail
cd "$(dirname "$0")"
python3 build.py
git add -A
git commit -m "update: nihongo-pen $(date +%Y-%m-%d\ %H:%M)" || true
git push -u origin main
# Pages 활성화 (이미 켜져 있으면 무시)
gh api -X POST "repos/ddaeha65/nihongo-pen/pages" \
  -f "source[branch]=main" -f "source[path]=/" 2>/dev/null || \
gh api -X PUT "repos/ddaeha65/nihongo-pen/pages" \
  -f "source[branch]=main" -f "source[path]=/" 2>/dev/null || true
sleep 5
gh api "repos/ddaeha65/nihongo-pen/pages" --jq '.html_url + " | " + .status'
echo "URL: https://ddaeha65.github.io/nihongo-pen/"
