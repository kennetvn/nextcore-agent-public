#!/usr/bin/env bash
# Ghép và chạy Connector trên VPS bằng một lệnh:
#   sudo NC_MAY_CHU=https://dia-chi-crm bash connector/cai.sh <mã 6 số> [tên máy]
# Biến: NC_MAY_CHU (bắt buộc, địa chỉ https của máy chủ CRM) · NC_ANH (nc-connector:0.2.0) · NC_TEN (tên container và volume, nc-connector)
#       NC_KHOA (tệp khoá mã hoá dữ liệu, mặc định /etc/nc-connector/khoa; tự tạo nếu chưa có) · NC_THEM (tham số docker run thêm)
# Mất tệp khoá là mất dữ liệu trong volume: khi đó thu hồi máy trên web rồi ghép lại.
set -euo pipefail
MA="${1:-}"; TEN_MAY="${2:-$(hostname)}"
MAY_CHU="${NC_MAY_CHU:?Đặt NC_MAY_CHU là địa chỉ https của máy chủ CRM}"; ANH="${NC_ANH:-nc-connector:0.2.0}"; TEN="${NC_TEN:-nc-connector}"; KHOA="${NC_KHOA:-/etc/nc-connector/khoa}"
[[ "$MA" =~ ^[0-9]{6}$ ]] || { echo "Dùng: sudo bash cai.sh <mã 6 số lấy trên web> [tên máy]" >&2; exit 2; }
[ "$(id -u)" = 0 ] || { echo "Cần chạy bằng root (sudo) để tạo tệp khoá" >&2; exit 2; }
command -v docker >/dev/null || { echo "Máy chưa có Docker" >&2; exit 2; }
if ! docker image inspect "$ANH" >/dev/null 2>&1; then
  TEP="nc-connector-image-${ANH##*:}.tgz"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
  echo "Đang tải $TEP…"
  for f in "$TEP" "$TEP.sha256"; do curl -fsSL --retry 3 -o "$T/$f" "$MAY_CHU/connector/$f" || { echo "Không tải được $f từ $MAY_CHU" >&2; exit 2; }; done
  (cd "$T" && sha256sum -c --quiet "$TEP.sha256") || { echo "Tệp tải về bị hỏng, chạy lại lệnh" >&2; exit 2; }
  docker load -q -i "$T/$TEP" >/dev/null; rm -rf "$T"; trap - EXIT
  docker image inspect "$ANH" >/dev/null || exit 2
fi
if docker container inspect "$TEN" >/dev/null 2>&1; then echo "Đã có container $TEN. Xem: docker logs $TEN" >&2; exit 3; fi

if [ ! -s "$KHOA" ]; then
  install -d -m 0711 "$(dirname "$KHOA")"
  (umask 077; head -c 48 /dev/urandom | base64 -w0 > "$KHOA.moi"; chown 10001:10001 "$KHOA.moi"; chmod 0400 "$KHOA.moi"; mv "$KHOA.moi" "$KHOA")
fi
# shellcheck disable=SC2206
CHUNG=(-v "$TEN:/data" -v "$KHOA:/run/secrets/nc-connector-khoa:ro" -e "NC_MAY_CHU=$MAY_CHU" --read-only --cap-drop ALL --security-opt no-new-privileges --memory 256m ${NC_THEM:-})
docker run --rm "${CHUNG[@]}" "$ANH" ghep "$MA" --ten "$TEN_MAY"
docker run -d --name "$TEN" --init --restart unless-stopped --stop-timeout 20 --log-opt max-size=10m --log-opt max-file=3 "${CHUNG[@]}" "$ANH" chay >/dev/null
echo "Connector đang chạy. Sau khi xác nhận trên web, xem: docker logs -f $TEN"
