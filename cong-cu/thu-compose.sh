#!/usr/bin/env bash
# Gửi tin web chat đầu tiên tới máy chủ đang chạy với dữ liệu mẫu và chờ Agent trả lời.
#   bash cong-cu/thu-compose.sh [http://127.0.0.1:8080]
set -euo pipefail
GOC="${1:-http://127.0.0.1:8080}"
TOKEN=$(curl -fsS -X POST "$GOC/api/chat/phien" | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -fsS -X POST "$GOC/api/chat/tin" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"chu":"Cà phê sữa bao nhiêu một ly vậy shop?"}' >/dev/null
for _ in $(seq 10); do
  TIN=$(curl -fsS "$GOC/api/chat/tin?sau=0" -H "authorization: Bearer $TOKEN")
  case "$TIN" in *'"nguon":"AGENT"'*) echo "$TIN"; case "$TIN" in *25.000đ*) exit 0 ;; esac; echo "Agent trả lời sai giá" >&2; exit 1 ;; esac
  sleep 1
done
echo "Sau 10 giây Agent chưa trả lời: $TIN" >&2; exit 1
