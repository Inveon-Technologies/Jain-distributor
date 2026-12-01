#!/usr/bin/env bash
# Fallback for deploying WITHOUT GitHub Actions: builds the images on the server from a git checkout
# and hands them to deploy.sh, so you still get the pre-deploy backup, health check and rollback.
# Run as root:  sudo bash update-server.sh [git-ref]      (default: origin/main)
#
# Normal deploys go through GitHub Actions (push to main); see deploy/README.md.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/jain-distributor}"
SRC_DIR="${SRC_DIR:-/home/ubuntu/app}"
DEPLOY_USER="${DEPLOY_USER:-deploy}"
REF="${1:-origin/main}"

[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
[ -f "$APP_DIR/.env" ] || { echo "$APP_DIR/.env is missing." >&2; exit 1; }
[ -d "$SRC_DIR/.git" ] || { echo "$SRC_DIR is not a git checkout (git clone the repo there first)." >&2; exit 1; }

prefix=$(grep -E '^IMAGE_PREFIX=' "$APP_DIR/.env" | tail -n1 | cut -d= -f2-)
[ -n "$prefix" ] || prefix=ghcr.io/inveon-technologies/jain-distributor

cd "$SRC_DIR"
git fetch --all --prune
git checkout --force --detach "$REF"
sha=$(git rev-parse HEAD)
tag="local-${sha:0:12}"
echo "==> Building $tag"
docker build -t "$prefix-api:$tag" ./backend
docker build -t "$prefix-web:$tag" .

echo "==> Deploying $tag"
bundle=$(mktemp)
trap 'rm -f "$bundle"' EXIT
{ echo ""; tar -C deploy -czf - docker-compose.prod.yml caddy/Caddyfile deploy.sh backup-db.sh restore-db.sh; } >"$bundle"
chmod 644 "$bundle"
# Root reads the bundle and pipes it to the deploy user, who runs the deploy.
cat "$bundle" | sudo -u "$DEPLOY_USER" "$APP_DIR/deploy.sh" deploy "$tag"
