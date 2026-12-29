#!/bin/bash
# Bộ cài NextCore Connector cho macOS (@KIEU@). Mở Terminal, gõ «bash » (có dấu cách), kéo tệp này vào rồi nhấn Enter.
set -euo pipefail
[ "$(uname -s)" = Darwin ] || { echo "Tệp này chỉ dành cho macOS." >&2; exit 2; }
[ "$(id -u)" != 0 ] || { echo "Đừng chạy bằng sudo: Connector cài cho riêng tài khoản của bạn." >&2; exit 2; }
if [ "@KIEU@" = arm64 ] && [ "$(uname -m)" != arm64 ]; then echo "Máy này dùng chip Intel. Hãy tải bản x64." >&2; exit 2; fi
T="$(mktemp -d "${TMPDIR:-/tmp}/nc-connector-cai.XXXXXX")"
trap 'rm -rf "$T"' EXIT
tail -n +@DONG@ "$0" | tar -xzf - -C "$T"
chmod 700 "$T/node"
"$T/node" --disable-warning=ExperimentalWarning --use-system-ca "$T/ban/connector/may-khach/lenh.mjs" cai "$@"
exit $?
