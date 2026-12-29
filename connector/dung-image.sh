#!/usr/bin/env bash
# Dựng image Connector trên máy này (không đẩy lên registry). Chỉ đưa đúng các tệp cần vào ngữ cảnh.
#   bash connector/dung-image.sh [tên:thẻ]                 mặc định nc-connector:<PHIEN_BAN trong chay.mjs>
#   docker save nc-connector:<bản> | gzip > nc-connector-image-<bản>.tgz    để chép sang VPS rồi docker load
set -euo pipefail
cd "$(dirname "$0")/.."
BAN=$(sed -n "s/^export const PHIEN_BAN = '\([0-9.]*\)'.*/\1/p" connector/chay.mjs); [ -n "$BAN" ] || { echo "✖ không đọc được PHIEN_BAN" >&2; exit 1; }
tar -c connector/Dockerfile connector/chay.mjs connector/lib connector/may-khach/bo-noi.mjs connector/may-khach/goi.mjs connector/may-khach/chung.mjs connector/khoa-cap-nhat.pub api/lib/connector/giao-thuc.mjs api/lib/connector/khach.mjs | docker build -q -t "${1:-nc-connector:$BAN}" -f connector/Dockerfile -
