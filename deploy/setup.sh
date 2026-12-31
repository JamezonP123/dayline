#!/usr/bin/env bash
# Run once inside the Hourshelf container: bash setup.sh YOUR-USERNAME/hourshelf
set -euo pipefail
[[ "${1:-}" == */* ]] || { echo "Usage: bash setup.sh YOUR-USERNAME/hourshelf" >&2; exit 1; }
cd "$(dirname "$0")"

if ! command -v curl >/dev/null; then
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates
fi
echo "$1" > /etc/hourshelf-repo
install -m 755 hourshelf-deploy.sh /usr/local/sbin/hourshelf-deploy

cat > /etc/systemd/system/hourshelf-deploy.service <<'UNIT'
[Unit]
Description=Install the newest Hourshelf release
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/hourshelf-deploy
UNIT

cat > /etc/systemd/system/hourshelf-deploy.timer <<'UNIT'
[Unit]
Description=Check for a new Hourshelf release every 5 minutes

[Timer]
OnBootSec=2min
OnUnitInactiveSec=5min

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now hourshelf-deploy.timer
systemctl start hourshelf-deploy.service
echo "Automatic deploys are on."
