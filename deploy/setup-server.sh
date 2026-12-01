#!/usr/bin/env bash
# One-time (and safe to re-run) hardening and preparation of an Ubuntu 22.04 / 24.04 server
# (AWS EC2 or any VPS) for Jain Distributor.
#
#   sudo DEPLOY_PUBKEY="ssh-ed25519 AAAA... github-actions-deploy" bash setup-server.sh
#
# What it does:
#   - installs Docker Engine + Compose plugin, ufw, fail2ban, unattended-upgrades, jq
#   - hardens Docker (log rotation, live-restore, no-new-privileges by default)
#   - hardens SSH (keys only, no root login, no passwords) after checking your own key is in place
#   - firewall: only SSH (rate-limited), HTTP and HTTPS are open
#   - creates a locked-down "deploy" user whose SSH key can ONLY run deploy commands (jd-ssh-gate)
#   - installs /opt/jain-distributor with deploy.sh, backup/restore scripts and a .env with generated secrets
#   - schedules a nightly verified database backup (02:30 server time)
#   - adds swap on small instances and a few kernel network hardening settings
#
# Optional environment variables:
#   DEPLOY_USER (default deploy)    APP_DIR (default /opt/jain-distributor)    SSH_PORT (default 22)
#   DEPLOY_PUBKEY  public key GitHub Actions deploys with (restricted to the deploy gate)
#   AUTO_REBOOT=1  let unattended-upgrades reboot at 03:30 when a kernel update needs it
#   SKIP_SSH_HARDENING=1  leave sshd untouched
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-deploy}"
APP_DIR="${APP_DIR:-/opt/jain-distributor}"
SSH_PORT="${SSH_PORT:-22}"
DEPLOY_PUBKEY="${DEPLOY_PUBKEY:-}"
ADMIN_USER="${SUDO_USER:-ubuntu}"
REPO_RAW="https://raw.githubusercontent.com/Inveon-Technologies/Jain-distributor/main/deploy"
GATE=/usr/local/bin/jd-ssh-gate

[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo bash $0" >&2; exit 1; }
log() { printf '\n==> %s\n' "$*"; }
warn() { printf '\n!!  %s\n' "$*" >&2; }

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo /nonexistent)"
# Files next to this script are used when present (scp'd deploy/ folder), otherwise fetched from GitHub.
fetch() {
  if [ -f "$SRC_DIR/$1" ]; then cp "$SRC_DIR/$1" "$2"
  else curl -fsSL "$REPO_RAW/$1" -o "$2" || { warn "could not fetch $1, copy deploy/$1 to $2 yourself"; return 1; }; fi
}

# ---------------------------------------------------------------------------------------------
log "Installing base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl gnupg jq ufw fail2ban unattended-upgrades apt-listchanges
apt-get upgrade -y

log "Enabling automatic security updates"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
APT
if [ "${AUTO_REBOOT:-0}" = "1" ]; then
  cat >/etc/apt/apt.conf.d/52jain-reboot <<'APT'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "03:30";
APT
fi

# ---------------------------------------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1; then
  log "Installing Docker Engine"
  curl -fsSL https://get.docker.com | sh
fi

log "Hardening the Docker daemon"
mkdir -p /etc/docker
[ -s /etc/docker/daemon.json ] || echo '{}' >/etc/docker/daemon.json
jq '. + {
  "log-driver": "json-file",
  "log-opts": {"max-size": "10m", "max-file": "5"},
  "live-restore": true,
  "no-new-privileges": true
}' /etc/docker/daemon.json >/etc/docker/daemon.json.new
if ! cmp -s /etc/docker/daemon.json /etc/docker/daemon.json.new; then
  mv /etc/docker/daemon.json.new /etc/docker/daemon.json
  systemctl restart docker
else
  rm -f /etc/docker/daemon.json.new
fi
systemctl enable --now docker

# ---------------------------------------------------------------------------------------------
log "Creating the '$DEPLOY_USER' user (deploys only)"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
fi
passwd -l "$DEPLOY_USER" >/dev/null
# The docker group is root-equivalent; the deploy key is therefore pinned to jd-ssh-gate below.
usermod -aG docker "$DEPLOY_USER"

if [ -f "$SRC_DIR/jd-ssh-gate" ] || [ ! -f "$GATE" ]; then
  fetch jd-ssh-gate "$GATE.new" && install -m 755 -o root -g root "$GATE.new" "$GATE" && rm -f "$GATE.new"
fi

AUTH="/home/$DEPLOY_USER/.ssh/authorized_keys"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
touch "$AUTH"
if [ -n "$DEPLOY_PUBKEY" ]; then
  key_body=$(awk '{for (i=1;i<=NF;i++) if ($i ~ /^(ssh-|ecdsa-)/) {print $(i+1); exit}}' <<<"$DEPLOY_PUBKEY")
  [ -n "$key_body" ] || { echo "DEPLOY_PUBKEY does not look like an SSH public key" >&2; exit 1; }
  # Replace any earlier (possibly unrestricted) entry for the same key.
  grep -vF "$key_body" "$AUTH" >"$AUTH.new" || true
  echo "command=\"$GATE\",restrict $DEPLOY_PUBKEY" >>"$AUTH.new"
  mv "$AUTH.new" "$AUTH"
fi
# Every key of the deploy user must go through the gate.
if grep -vE '^\s*(#|$)' "$AUTH" | grep -vq "^command=\"$GATE\",restrict "; then
  warn "$AUTH has keys that are not restricted to $GATE; re-run with DEPLOY_PUBKEY=<that key> or remove them."
fi
chown "$DEPLOY_USER:$DEPLOY_USER" "$AUTH"
chmod 600 "$AUTH"

# ---------------------------------------------------------------------------------------------
if [ "${SKIP_SSH_HARDENING:-0}" != "1" ]; then
  log "Hardening SSH"
  admin_keys="$(getent passwd "$ADMIN_USER" | cut -d: -f6)/.ssh/authorized_keys"
  if [ ! -s "$admin_keys" ]; then
    warn "$ADMIN_USER has no SSH key in $admin_keys, leaving sshd alone so you are not locked out."
  else
    cat >/etc/ssh/sshd_config.d/90-jain-hardening.conf <<SSHD
# Managed by Jain Distributor setup-server.sh
Port $SSH_PORT
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
AllowUsers $ADMIN_USER $DEPLOY_USER
Match User $DEPLOY_USER
    AllowTcpForwarding no
    PermitTTY no
    ForceCommand $GATE
SSHD
    if sshd -t; then
      systemctl reload ssh 2>/dev/null || systemctl reload sshd
    else
      warn "sshd config test failed, removing the hardening file"
      rm -f /etc/ssh/sshd_config.d/90-jain-hardening.conf
    fi
  fi
fi

# ---------------------------------------------------------------------------------------------
log "Configuring firewall (SSH $SSH_PORT rate-limited, HTTP, HTTPS)"
ufw default deny incoming
ufw default allow outgoing
ufw limit "$SSH_PORT/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

log "Configuring fail2ban"
cat >/etc/fail2ban/jail.d/jain.local <<F2B
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 5
backend = systemd

[sshd]
enabled = true
port = $SSH_PORT

[recidive]
enabled = true
F2B
systemctl enable fail2ban
systemctl restart fail2ban

log "Kernel network hardening"
cat >/etc/sysctl.d/90-jain-hardening.conf <<'SYSCTL'
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv4.icmp_echo_ignore_broadcasts = 1
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
SYSCTL
sysctl --system >/dev/null

mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$mem_mb" -lt 3000 ] && ! swapon --show | grep -q '/swapfile'; then
  log "Adding 2 GB swap (RAM is ${mem_mb} MB)"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

# ---------------------------------------------------------------------------------------------
log "Preparing $APP_DIR"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR" "$APP_DIR/releases"
# Caddy reads its config without root's override rights, so these stay world-readable (no secrets inside).
install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR/caddy" "$APP_DIR/caddy/conf.d"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR/backups"
for f in docker-compose.prod.yml caddy/Caddyfile deploy.sh backup-db.sh restore-db.sh; do
  # Only fill in missing files; later versions arrive with every deploy.
  [ -f "$APP_DIR/$f" ] || fetch "$f" "$APP_DIR/$f" || true
done
chmod 750 "$APP_DIR"/*.sh 2>/dev/null || true

if [ ! -f "$APP_DIR/.env" ]; then
  fetch .env.production.example "$APP_DIR/.env" || touch "$APP_DIR/.env"
  sed -i \
    -e "s|^POSTGRES_PASSWORD=$|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
    -e "s|^JWT_SECRET=$|JWT_SECRET=$(openssl rand -hex 32)|" \
    "$APP_DIR/.env"
fi
grep -q '^IMAGE_PREFIX=' "$APP_DIR/.env" || \
  echo "IMAGE_PREFIX=ghcr.io/inveon-technologies/jain-distributor" >>"$APP_DIR/.env"
chmod 600 "$APP_DIR/.env"
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR"

log "Scheduling nightly database backup (02:30 server time)"
cat >/etc/cron.d/jain-distributor-backup <<CRON
SHELL=/bin/bash
30 2 * * * $DEPLOY_USER $APP_DIR/backup-db.sh >>$APP_DIR/backups/backup.log 2>&1
CRON
chmod 644 /etc/cron.d/jain-distributor-backup

cat <<EOF

Server is ready.
  * Fill in the empty values in $APP_DIR/.env:   sudo -u $DEPLOY_USER nano $APP_DIR/.env
      DOMAIN, ACME_EMAIL, ADMIN_EMAIL, ADMIN_PASSWORD  (POSTGRES_PASSWORD and JWT_SECRET are generated)
  * Then push to main (or run the Deploy workflow) in GitHub; see deploy/README.md.
  * Status at any time:   sudo -u $DEPLOY_USER $APP_DIR/deploy.sh status
EOF
