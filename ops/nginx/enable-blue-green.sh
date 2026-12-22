#!/usr/bin/env bash
# One-time switch: make the host nginx reach the prod app through the
# kds_backend / kds_frontend upstreams, so scripts/deploy-blue-green.sh can move
# traffic between colours by flipping one symlink.
#
#   sudo ops/nginx/enable-blue-green.sh --check   # print the diff, change nothing
#   sudo ops/nginx/enable-blue-green.sh           # apply
#   sudo ops/nginx/enable-blue-green.sh --undo <backup-dir>
#
# It edits the LIVE vhosts in place (the repo copies are known to differ, see
# README.md) and only swaps loopback :3000 / :8080 proxy targets for the
# upstream names. The upstream starts on blue, which is those same two ports, so
# applying it moves no traffic. Backed up, and restored if `nginx -t` fails.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
NGINX_DIR="${NGINX_DIR:-/etc/nginx}"
UP_DIR="$NGINX_DIR/kds-upstreams"
LINK="$UP_DIR/kds-upstream-active.conf"
INCLUDE="$NGINX_DIR/conf.d/kds-upstreams.conf"
MODE="${1:-apply}"

if [[ "$MODE" == --undo ]]; then
  # Only valid while blue is live: the restored vhosts point at blue's ports.
  B="${2:?usage: enable-blue-green.sh --undo <backup-dir>}"
  [[ "$(readlink -f "$LINK")" == "$UP_DIR/upstream-blue.conf" ]] \
    || { echo "blue is not the live colour — flip back to blue first" >&2; exit 1; }
  while read -r f; do cp -a "$B/$(basename "$f")" "$f"; done < "$B/files"
  rm -f "$INCLUDE" "$LINK"
  nginx -t && systemctl reload nginx
  echo "undone from $B"; exit 0
fi

if [[ -L "$LINK" && -f "$INCLUDE" ]]; then echo "already enabled ($(readlink "$LINK"))"; exit 0; fi

TARGET_RE='proxy_pass[[:space:]]+http://(127\.0\.0\.1|localhost):(3000|8080)([/;])'
# Resolve sites-enabled links so the edit lands in sites-available, once each.
mapfile -t FILES < <(grep -lE "$TARGET_RE" "$NGINX_DIR"/sites-enabled/* "$NGINX_DIR"/conf.d/*.conf 2>/dev/null \
  | xargs -r readlink -f | sort -u)
(( ${#FILES[@]} )) || { echo "no vhost proxies to loopback :3000/:8080 — nothing to do" >&2; exit 1; }

rewrite() {
  sed -E 's#(proxy_pass[[:space:]]+http://)(127\.0\.0\.1|localhost):3000([/;])#\1kds_backend\3#g;
          s#(proxy_pass[[:space:]]+http://)(127\.0\.0\.1|localhost):8080([/;])#\1kds_frontend\3#g' "$1"
}

for f in "${FILES[@]}"; do
  echo "== $f"
  diff <(cat "$f") <(rewrite "$f") || true
done
[[ "$MODE" == --check ]] && exit 0

B="/root/nginx-backup-blue-green-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$B" "$UP_DIR"
printf '%s\n' "${FILES[@]}" > "$B/files"
for f in "${FILES[@]}"; do cp -a "$f" "$B/"; done

for f in "${FILES[@]}"; do rewrite "$B/$(basename "$f")" > "$f"; done
install -m 0644 "$HERE/upstream-blue.conf" "$HERE/upstream-green.conf" "$UP_DIR/"
ln -sfn "$UP_DIR/upstream-blue.conf" "$LINK"
# conf.d is loaded into http{}; the colour files themselves stay outside it
# because both declare the same upstream names.
echo "include $LINK;" > "$INCLUDE"

if nginx -t; then
  systemctl reload nginx
  echo "enabled on blue; backup in $B"
else
  for f in "${FILES[@]}"; do cp -a "$B/$(basename "$f")" "$f"; done
  rm -f "$INCLUDE" "$LINK"
  echo "nginx -t failed, restored from $B" >&2
  exit 1
fi
