#!/usr/bin/env bash
# Installs or updates Dayline on Debian or Ubuntu (an LXC container, a VM or a plain server).
# Run as root from the unpacked dayline folder. Your data in /var/lib/dayline is never touched.
set -euo pipefail

PORT="${DAYLINE_PORT:-}"
here="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
[ -f "$here/app/server.py" ] || { echo "app/server.py is missing. Run this from the unpacked dayline folder." >&2; exit 1; }
[ "$here" != /opt/dayline ] || { echo "Unpack Dayline somewhere other than /opt/dayline." >&2; exit 1; }
[ -z "$PORT" ] || [[ "$PORT" =~ ^[0-9]+$ ]] || { echo "DAYLINE_PORT must be a number." >&2; exit 1; }

if ! command -v python3 >/dev/null; then
  echo "Installing Python..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends python3 >/dev/null
fi
python3 -c 'import sys, sqlite3; sys.exit(sys.version_info < (3, 9))' \
  || { echo "Dayline needs Python 3.9 or newer." >&2; exit 1; }

id dayline >/dev/null 2>&1 || useradd --system --home-dir /var/lib/dayline --shell /usr/sbin/nologin dayline
install -d -o dayline -g dayline -m 700 /var/lib/dayline

# The port is kept across updates unless a new one is given.
if [ -n "$PORT" ] || [ ! -f /etc/default/dayline ]; then
  printf 'DAYLINE_PORT=%s\nDAYLINE_DATA=/var/lib/dayline\n' "${PORT:-8080}" > /etc/default/dayline
fi
PORT="$(sed -n 's/^DAYLINE_PORT=//p' /etc/default/dayline)"

rm -rf /opt/dayline.new
cp -R "$here/app" /opt/dayline.new
chown -R root:root /opt/dayline.new
chmod -R u=rwX,go=rX /opt/dayline.new
rm -rf /opt/dayline
mv /opt/dayline.new /opt/dayline

cat > /etc/systemd/system/dayline.service <<'UNIT'
[Unit]
Description=Dayline hour log
After=network.target

[Service]
User=dayline
Group=dayline
EnvironmentFile=/etc/default/dayline
ExecStart=/usr/bin/python3 -B /opt/dayline/server.py
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/bin/dayline-reset-password <<'CMD'
#!/bin/sh
exec runuser -u dayline -- env DAYLINE_DATA=/var/lib/dayline python3 -B /opt/dayline/server.py reset-password
CMD
chmod 755 /usr/local/bin/dayline-reset-password

systemctl daemon-reload
systemctl enable dayline >/dev/null 2>&1
systemctl restart dayline

for _ in $(seq 1 30); do
  if python3 -c "import urllib.request as u; u.urlopen('http://127.0.0.1:$PORT/healthz', timeout=2)" 2>/dev/null; then
    ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    echo "Dayline is running: http://${ip:-localhost}:$PORT"
    exit 0
  fi
  sleep 0.5
done
echo "Dayline didn't start. See why with: journalctl -u dayline -n 30" >&2
exit 1
