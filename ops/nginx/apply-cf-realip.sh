#!/usr/bin/env bash
# Make the origin take the client IP only from Cloudflare, so a caller who hits
# 38.242.233.166 directly cannot fake CF-Connecting-IP and dodge the login /
# password-reset rate limits.
#
# Run on the server, from the repo checkout:   sudo /root/kds/ops/nginx/apply-cf-realip.sh
#
# It only touches the two HummyTummy vhosts (hummytummy.com and
# wildcard.hummytummy.com); other sites on the server are unchanged. Backups go
# to /root/nginx-backup-cf-realip-<time>/ and are restored automatically if
# `nginx -t` fails. To undo later: copy the backups back and reload nginx.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ts="$(date +%Y%m%d-%H%M%S)"
B="/root/nginx-backup-cf-realip-${ts}"
SITES=(/etc/nginx/sites-available/hummytummy.com /etc/nginx/sites-available/wildcard.hummytummy.com)

mkdir -p "$B" /etc/nginx/snippets
cp -a "${SITES[@]}" "$B/"
install -m 0644 "$HERE/cloudflare-realip.conf" /etc/nginx/snippets/cloudflare-realip.conf

for f in "${SITES[@]}"; do
  grep -q 'cloudflare-realip.conf' "$f" && { echo "already applied: $f"; continue; }
  python3 - "$f" <<'PY'
import re, sys
p = sys.argv[1]
s = open(p).read()
# trust CF-Connecting-IP only from Cloudflare ranges, per server block
s = re.sub(r"(\n(\s*)server_name [^\n]*;\n)",
           lambda m: m.group(1) + m.group(2) + "include /etc/nginx/snippets/cloudflare-realip.conf;\n", s)
# hand the backend one verified address instead of a client-extendable chain
s = re.sub(r"\n(\s*)proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;",
           lambda m: "\n" + m.group(1) + "proxy_set_header X-Forwarded-For $remote_addr;\n"
                     + m.group(1) + "proxy_set_header CF-Connecting-IP $remote_addr;", s)
open(p, "w").write(s)
PY
done

if nginx -t; then
  systemctl reload nginx
  echo "applied; backup in $B"
else
  cp -a "$B"/* /etc/nginx/sites-available/
  rm -f /etc/nginx/snippets/cloudflare-realip.conf
  echo "nginx -t failed, restored from $B" >&2
  exit 1
fi
