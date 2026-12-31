#!/usr/bin/env bash
# Gửi tin web chat đầu tiên tới máy chủ đang chạy với dữ liệu mẫu, chờ Agent trả lời, rồi xem tin đó trong hộp thư.
#   bash cong-cu/thu-compose.sh [http://127.0.0.1:8080]      không chạy bằng Compose thì đặt KHOA_QUAN_TRI
set -euo pipefail
GOC="${1:-http://127.0.0.1:8080}"
TOKEN=$(curl -fsS -X POST "$GOC/api/chat/phien" | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -fsS -X POST "$GOC/api/chat/tin" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -d '{"chu":"Cà phê sữa bao nhiêu một ly vậy shop?"}' >/dev/null
for _ in $(seq 10); do
  TIN=$(curl -fsS "$GOC/api/chat/tin?sau=0" -H "authorization: Bearer $TOKEN")
  case "$TIN" in *'"nguon":"AGENT"'*) break ;; esac
  sleep 1
done
case "$TIN" in *'"nguon":"AGENT"'*) ;; *) echo "Sau 10 giây Agent chưa trả lời: $TIN" >&2; exit 1 ;; esac
case "$TIN" in *25.000đ*) echo "Web chat: Agent trả lời đúng giá" ;; *) echo "Agent trả lời sai giá: $TIN" >&2; exit 1 ;; esac

KHOA="${KHOA_QUAN_TRI:-$(docker compose exec -T crm node may-chu/chay.mjs khoa)}"
COOKIE=$(printf '{"khoa":"%s"}' "$KHOA" | curl -fsS -D - -o /dev/null -X POST "$GOC/api/tk/login" -H 'content-type: application/json' --data-binary @- | sed -nE 's/^[Ss]et-[Cc]ookie: ([^;]+).*/\1/p')
SO=$(curl -fsS "$GOC/api/dash/crm-hop-thu?limit=1" -H "cookie: $COOKIE" | sed -E 's/.*"items":\[\{"id":([0-9]+).*/\1/')
HOP=$(curl -fsS "$GOC/api/dash/crm-hop-thu/$SO/messages" -H "cookie: $COOKIE")
case "$HOP" in *'Cà phê sữa bao nhiêu'*25.000đ*) echo "Hộp thư: thấy tin của khách và câu trả lời" ;; *) echo "Hộp thư thiếu tin: $HOP" >&2; exit 1 ;; esac
curl -fsS "$GOC/" | grep -q 'id="root"' || { echo "Trang chủ không phải giao diện quản trị" >&2; exit 1; }
