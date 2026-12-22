# Zero-downtime prod deploys (blue-green)

Every release boots a second copy of backend + frontend, checks it, moves nginx
over to it and only then stops the old copy. Visitors never meet a stopped
server; the old in-place deploy (`scripts/deploy.sh`) left the API unreachable
for about 20 seconds per release.

| Piece | Role |
|---|---|
| `scripts/deploy-blue-green.sh` | `prod <vX.Y.Z>` / `prod rollback` / `prod status` |
| `docker-compose.color.yml` | One colour of backend + frontend. Blue 3000/8080, green 3010/8190, loopback only |
| `docker-compose.prod.yml` (project `kds-prod`) | postgres, redis, landing, developer, help. Not coloured |
| `ops/nginx/upstream-{blue,green}.conf` | `kds_backend` / `kds_frontend` for each colour |
| `ops/nginx/enable-blue-green.sh` | One-time nginx switch (`--check`, apply, `--undo <backup>`) |
| `/etc/nginx/kds-upstreams/kds-upstream-active.conf` | Symlink to the live colour. Its existence is what makes CI use this path |
| `/var/lib/kds-deploy/active-color-prod` | Live colour, previous colour, version of each |

**No data moves.** The colours join the `kds-prod_kds_network` network and mount
the `kds-prod_invoice_storage` / `kds-prod_uploads_storage` volumes that already
exist. (An earlier design copied the database into new volumes; that is gone.)

## 1. Check first (read-only)

```bash
free -m                                   # room for a second backend (~400 MB)
docker network inspect kds-prod_kds_network >/dev/null && echo network ok
docker volume ls | grep -E 'kds-prod_(invoice|uploads)_storage'
curl -s -o /dev/null -w '%{http_code}\n' localhost:3000/api/healthz/ready   # must be 200
ss -ltn | grep -E ':(3010|8190) ' && echo 'PORT TAKEN'
# Other stacks reaching the backend through a host IP instead of nginx or the
# container name would lose it: the colour ports bind 127.0.0.1 only.
ss -tn state established '( sport = :3000 or sport = :8080 )'
ops/nginx/enable-blue-green.sh --check
```

## 2. Switch over (once)

```bash
./scripts/backup-database.sh prod
ops/nginx/enable-blue-green.sh      # upstreams start on blue = the running ports; no traffic moves
curl -fsS https://hummytummy.com/api/health
```

The next release then does the first cutover by itself: the running
`kds_backend_prod` / `kds_frontend_prod` pair plays blue, green is booted next
to it, traffic moves, and the old pair is removed after the drain.

## 3. What a release does

backup → migration doctor → pull → boot the idle colour → `prisma migrate
deploy` inside it → `/api/healthz/ready` three times + socket.io + frontend →
flip symlink + `nginx reload` → public check → 60 s drain → stop the old colour
→ update portals → reproject entitlements → monitoring.

The script requests the public site once a second throughout and prints
`availability during deploy: N of M public requests failed`.

- Fails before the flip: the new colour is removed, visitors notice nothing.
- Fails after the flip: nginx goes back to the old colour, which is still up.

Migrations run while the old version still serves, so they must stay
**expand-only**: drop, rename or NOT NULL goes in a later release than the code
that stopped using the old shape.

Scheduled jobs run in both colours for the ~70 s of overlap, so a new `@Cron`
must take the advisory lock or claim its rows atomically.

## 4. Rollback

`scripts/deploy-blue-green.sh prod rollback` re-boots the previous colour at the
version it last ran and flips to it the same way. The database is not rolled back.

## 5. Going back to the in-place deploy

Only while **blue** is live (deploy or roll back once if green is):

```bash
ops/nginx/enable-blue-green.sh --undo /root/nginx-backup-blue-green-<time>
rm /var/lib/kds-deploy/active-color-prod
docker compose -p kds-prod-blue ... down     # frees 3000/8080 (outage starts)
./scripts/deploy.sh prod vX.Y.Z              # outage ends
```

## Known limits

- landing / developer / help are recreated in place when their image or the env
  file changes, so those three can blink for a few seconds.
- A server reboot is still an outage; this covers releases only.
