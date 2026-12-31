#!/usr/bin/env bash
# Run once inside the Dayline container: bash setup.sh YOUR-USERNAME/dayline
set -euo pipefail
[[ "${1:-}" == */* ]] || { echo "Usage: bash setup.sh YOUR-USERNAME/dayline" >&2; exit 1; }
cd "$(dirname "$0")"

apt-get update -qq
apt-get install -y -qq curl ca-certificates
echo "$1" > /etc/dayline-repo
install -m 755 dayline-deploy.sh /usr/local/sbin/dayline-deploy

cat > /etc/systemd/system/dayline-deploy.service <<'UNIT'
[Unit]
Description=Install the newest Dayline release
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/dayline-deploy
UNIT

cat > /etc/systemd/system/dayline-deploy.timer <<'UNIT'
[Unit]
Description=Check for a new Dayline release every 5 minutes

[Timer]
OnBootSec=2min
OnUnitInactiveSec=5min

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now dayline-deploy.timer
systemctl start dayline-deploy.service
echo "Automatic deploys are on."
