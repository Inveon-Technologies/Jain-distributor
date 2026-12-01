#!/usr/bin/env bash
# Zero-touch deploys with automatic rollback for the production server.
#
#   deploy.sh deploy <tag>   pull <IMAGE_PREFIX>-api:<tag> / -web:<tag>, back up the database, restart,
#                            health-check, and roll back to the previous release if anything fails
#   deploy.sh rollback       go back to the release before the current one
#   deploy.sh status         show what is running
#   deploy.sh backup         take a database backup now
#
# GitHub Actions calls it through the SSH gate (jd-ssh-gate) with a bundle on stdin:
#   line 1     registry token (may be empty; used once for `docker login` and logged out right after)
#   the rest   tar.gz with docker-compose.prod.yml, caddy/Caddyfile, deploy.sh, backup-db.sh, restore-db.sh
# Run by hand on the server as the deploy user, e.g.:  ./deploy.sh deploy sha-<commit>  </dev/null
#
# Note: database migrations only move forward. A rollback restores the previous images and config,
# not the schema; migrations in this project are additive, so older code keeps working. If data must
# go back too, use restore-db.sh with the backup taken at the start of the failed deploy.
set -Eeuo pipefail
umask 027

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")" && pwd)}"
cd "$APP_DIR"
COMPOSE=(docker compose -f docker-compose.prod.yml)
REL_DIR="$APP_DIR/releases"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-180}"
BUNDLE_FILES=(docker-compose.prod.yml caddy/Caddyfile deploy.sh backup-db.sh restore-db.sh)

log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

env_get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true; }
env_set() {
  if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >>.env; fi
}

preflight() {
  [ -f .env ] || die "$APP_DIR/.env is missing (copy .env.production.example and fill it in)"
  local dups
  dups=$(grep -E '^[A-Z_]+=' .env | cut -d= -f1 | sort | uniq -d || true)
  [ -z "$dups" ] || die "duplicate keys in .env (the last one silently wins), remove them: $dups"
  for k in POSTGRES_PASSWORD JWT_SECRET ADMIN_EMAIL ADMIN_PASSWORD DOMAIN; do
    [ -n "$(env_get "$k")" ] || die ".env: $k is empty"
  done
  [ "$(env_get JWT_SECRET | wc -c)" -gt 32 ] || die ".env: JWT_SECRET must be at least 32 characters (openssl rand -hex 32)"
  if is_hostname "$(env_get DOMAIN)" && [ -z "$(env_get ACME_EMAIL)" ]; then
    die ".env: ACME_EMAIL is required for HTTPS on $(env_get DOMAIN)"
  fi
  [ "$(stat -c %a .env)" = "600" ] || chmod 600 .env
}

is_hostname() { [[ "$1" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; }

# The www redirect only makes sense for a real hostname, not for DOMAIN=:80 or an IP address.
write_caddy_extras() {
  local domain; domain=$(env_get DOMAIN)
  mkdir -p caddy/conf.d
  if is_hostname "$domain" && [[ "$domain" != www.* ]]; then
    printf 'www.%s {\n\timport security_headers\n\tredir https://%s{uri} permanent\n}\n' "$domain" "$domain" >caddy/conf.d/www.caddy
  else
    rm -f caddy/conf.d/www.caddy
  fi
  # Caddy runs without capabilities (no DAC_OVERRIDE), so its config must be world-readable even
  # though the files belong to the deploy user. It holds no secrets.
  chmod 755 caddy caddy/conf.d
  find caddy -type f -exec chmod 644 {} +
}

snapshot() { # save the running release so it can be restored
  local dest="$REL_DIR/previous"
  rm -rf "$dest.tmp"; mkdir -p "$dest.tmp/caddy"
  for f in "${BUNDLE_FILES[@]}"; do [ -f "$f" ] && cp -p "$f" "$dest.tmp/$f"; done
  { echo "API_IMAGE=$(env_get API_IMAGE)"; echo "WEB_IMAGE=$(env_get WEB_IMAGE)"; cat "$REL_DIR/current" 2>/dev/null | grep '^TAG=' || echo "TAG=unknown"; } >"$dest.tmp/release"
  rm -rf "$dest"; mv "$dest.tmp" "$dest"
}

restore_snapshot() { # restore_snapshot [dir], default releases/previous
  local src="${1:-$REL_DIR/previous}"
  [ -f "$src/release" ] || die "no previous release to roll back to"
  for f in "${BUNDLE_FILES[@]}"; do [ -f "$src/$f" ] && install -D -m "$(stat -c %a "$src/$f")" "$src/$f" "$f"; done
  env_set API_IMAGE "$(grep '^API_IMAGE=' "$src/release" | cut -d= -f2-)"
  env_set WEB_IMAGE "$(grep '^WEB_IMAGE=' "$src/release" | cut -d= -f2-)"
}

container_health() { # prints healthy / unhealthy / starting / missing
  local id; id=$("${COMPOSE[@]}" ps -q "$1" 2>/dev/null || true)
  [ -n "$id" ] || { echo missing; return; }
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo missing
}

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT)) api web caddy
  while [ $SECONDS -lt $deadline ]; do
    api=$(container_health api); web=$(container_health web); caddy=$(container_health caddy)
    if [ "$api" = healthy ] && [ "$web" = healthy ] && [ "$caddy" = healthy ] && curl -fsS --max-time 5 http://127.0.0.1:4000/health/ready >/dev/null 2>&1; then
      log "api, web and caddy are healthy"; return 0
    fi
    sleep 3
  done
  log "health check timed out (api=$api web=$web caddy=$caddy)"
  "${COMPOSE[@]}" ps >&2 || true
  "${COMPOSE[@]}" logs --tail=80 api web caddy >&2 || true
  return 1
}

start_stack() {
  write_caddy_extras
  "${COMPOSE[@]}" config -q
  "${COMPOSE[@]}" up -d --remove-orphans
  "${COMPOSE[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || "${COMPOSE[@]}" restart caddy
}

record() { # record <tag>
  mkdir -p "$REL_DIR"
  printf 'TAG=%s\nAPI_IMAGE=%s\nWEB_IMAGE=%s\nDEPLOYED_AT=%s\n' "$1" "$(env_get API_IMAGE)" "$(env_get WEB_IMAGE)" "$(date -Is)" >"$REL_DIR/current"
  printf '%s %s %s\n' "$(date -Is)" "$2" "$1" >>"$REL_DIR/history.log"
}

prune_images() { # keep current and previous release images, drop older ones of this app
  local keep prefix
  prefix=$(env_get IMAGE_PREFIX)
  keep="$(env_get API_IMAGE) $(env_get WEB_IMAGE) $(grep -hE '^(API|WEB)_IMAGE=' "$REL_DIR/previous/release" 2>/dev/null | cut -d= -f2- | tr '\n' ' ')"
  if [ -n "$prefix" ]; then
    docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E "^${prefix}-(api|web):" | while read -r img; do
      case " $keep " in *" $img "*) ;; *) docker image rm "$img" >/dev/null 2>&1 || true ;; esac
    done
  fi
  docker image prune -f >/dev/null 2>&1 || true
}

backup() {
  if [ "$(container_health db)" = healthy ]; then
    bash ./backup-db.sh
  else
    log "database is not running yet, skipping backup (first deploy)"
  fi
}

cmd_deploy() {
  local tag="${1:-}" token="" staging prefix
  [[ "$tag" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || die "invalid tag '$tag'"
  preflight

  staging=$(mktemp -d)
  trap 'rm -rf "$staging"' RETURN
  if [ ! -t 0 ]; then
    IFS= read -r token || true
    if ! tar -xzf - -C "$staging" 2>/dev/null; then
      log "no bundle on stdin, keeping the files already on the server"
    fi
  fi
  for f in "${BUNDLE_FILES[@]}"; do
    if [ -e "$staging/$f" ] && { [ -L "$staging/$f" ] || [ ! -f "$staging/$f" ]; }; then die "bundle: $f is not a regular file"; fi
  done

  prefix=$(env_get IMAGE_PREFIX)
  [ -n "$prefix" ] || die ".env: IMAGE_PREFIX is empty (e.g. ghcr.io/inveon-technologies/jain-distributor)"
  local api_img="$prefix-api:$tag" web_img="$prefix-web:$tag"

  log "deploying $tag"
  if [ -n "$token" ]; then
    printf '%s' "$token" | docker login "${prefix%%/*}" -u "${REGISTRY_USER:-github-actions}" --password-stdin >/dev/null
  fi
  local pulled=0
  docker pull -q "$api_img" >/dev/null && docker pull -q "$web_img" >/dev/null && pulled=1
  [ -n "$token" ] && docker logout "${prefix%%/*}" >/dev/null 2>&1 || true
  [ $pulled = 1 ] || { docker image inspect "$api_img" "$web_img" >/dev/null 2>&1 || die "could not pull $api_img / $web_img"; log "using local images"; }

  log "backing up the database"
  backup

  snapshot
  for f in "${BUNDLE_FILES[@]}"; do
    [ -f "$staging/$f" ] || continue
    case "$f" in *.sh) mode=750 ;; *) mode=640 ;; esac
    install -D -m "$mode" "$staging/$f" "$f"
  done
  env_set API_IMAGE "$api_img"
  env_set WEB_IMAGE "$web_img"

  if start_stack && wait_healthy; then
    record "$tag" deploy
    prune_images
    log "deployed $tag"
    return 0
  fi

  if [ -z "$(grep '^API_IMAGE=' "$REL_DIR/previous/release" | cut -d= -f2-)" ]; then
    log "deploy of $tag failed and there is no earlier release to roll back to (first deploy)"
    exit 1
  fi
  log "deploy of $tag failed, rolling back"
  restore_snapshot
  if start_stack && wait_healthy; then
    log "rolled back to $(grep '^TAG=' "$REL_DIR/previous/release" | cut -d= -f2-)"
  else
    log "ROLLBACK ALSO FAILED: the site may be down, check 'docker compose -f docker-compose.prod.yml ps'"
  fi
  exit 1
}

cmd_rollback() {
  preflight
  [ -f "$REL_DIR/previous/release" ] || die "no previous release recorded"
  local prev_tag; prev_tag=$(grep '^TAG=' "$REL_DIR/previous/release" | cut -d= -f2-)
  local cur_tag; cur_tag=$(grep '^TAG=' "$REL_DIR/current" 2>/dev/null | cut -d= -f2- || echo unknown)
  log "rolling back from $cur_tag to $prev_tag"
  # Swap current and previous so a second rollback returns to where we started.
  local tmp; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' RETURN
  cp -a "$REL_DIR/previous/." "$tmp/"
  snapshot
  restore_snapshot "$tmp"
  start_stack
  wait_healthy || die "rolled back to $prev_tag but it is not healthy"
  record "$prev_tag" rollback
  log "now running $prev_tag"
}

cmd_status() {
  cat "$REL_DIR/current" 2>/dev/null || echo "no release recorded yet"
  echo "previous: $(grep '^TAG=' "$REL_DIR/previous/release" 2>/dev/null | cut -d= -f2- || echo none)"
  "${COMPOSE[@]}" ps
}

exec 9>"$APP_DIR/.deploy.lock"
flock -n 9 || die "another deploy is running"

case "${1:-}" in
  deploy) shift; cmd_deploy "$@" ;;
  rollback) cmd_rollback ;;
  status) cmd_status ;;
  backup) preflight; backup ;;
  *) echo "usage: $0 deploy <tag> | rollback | status | backup" >&2; exit 2 ;;
esac
