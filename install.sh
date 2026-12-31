#!/usr/bin/env bash
# Installs or updates Hourshelf on Debian or Ubuntu (an LXC container, a VM or a plain server).
# Run as root from the unpacked hourshelf folder. Your data in /var/lib/hourshelf is never touched.
set -euo pipefail

PORT="${HOURSHELF_PORT:-}"
here="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
[ -f "$here/app/server.py" ] || { echo "app/server.py is missing. Run this from the unpacked hourshelf folder." >&2; exit 1; }
[ "$here" != /opt/hourshelf ] || { echo "Unpack Hourshelf somewhere other than /opt/hourshelf." >&2; exit 1; }
[ -z "$PORT" ] || [[ "$PORT" =~ ^[0-9]+$ ]] || { echo "HOURSHELF_PORT must be a number." >&2; exit 1; }

if ! command -v python3 >/dev/null; then
  echo "Installing Python..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends python3 >/dev/null
fi
python3 -c 'import sys, sqlite3; sys.exit(sys.version_info < (3, 9))' \
  || { echo "Hourshelf needs Python 3.9 or newer." >&2; exit 1; }

id hourshelf >/dev/null 2>&1 || useradd --system --home-dir /var/lib/hourshelf --shell /usr/sbin/nologin hourshelf

moving=
if [ -f /opt/dayline/server.py ] && [ -d /var/lib/dayline ] && [ ! -e /var/lib/hourshelf ]; then
  moving=1
  PORT="${PORT:-$(sed -n 's/^DAYLINE_PORT=//p' /etc/default/dayline)}"
  bash "$here/deploy/from-dayline.sh" start
fi
install -d -o hourshelf -g hourshelf -m 700 /var/lib/hourshelf

# The port is kept across updates unless a new one is given.
if [ -n "$PORT" ] || [ ! -f /etc/default/hourshelf ]; then
  printf 'HOURSHELF_PORT=%s\nHOURSHELF_DATA=/var/lib/hourshelf\n' "${PORT:-8080}" > /etc/default/hourshelf
fi
PORT="$(sed -n 's/^HOURSHELF_PORT=//p' /etc/default/hourshelf)"

rm -rf /opt/hourshelf.new
cp -R "$here/app" /opt/hourshelf.new
chown -R root:root /opt/hourshelf.new
chmod -R u=rwX,go=rX /opt/hourshelf.new
rm -rf /opt/hourshelf
mv /opt/hourshelf.new /opt/hourshelf

cat > /etc/systemd/system/hourshelf.service <<'UNIT'
[Unit]
Description=Hourshelf hour log
After=network.target

[Service]
User=hourshelf
Group=hourshelf
EnvironmentFile=/etc/default/hourshelf
ExecStart=/usr/bin/python3 -B /opt/hourshelf/server.py
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/bin/hourshelf-reset-password <<'CMD'
#!/bin/sh
exec runuser -u hourshelf -- env HOURSHELF_DATA=/var/lib/hourshelf python3 -B /opt/hourshelf/server.py reset-password
CMD
chmod 755 /usr/local/bin/hourshelf-reset-password

systemctl daemon-reload
systemctl enable hourshelf >/dev/null 2>&1
systemctl restart hourshelf

for _ in $(seq 1 30); do
  if python3 -c "import urllib.request as u; u.urlopen('http://127.0.0.1:$PORT/healthz', timeout=2)" 2>/dev/null; then
    [ -z "$moving" ] || bash "$here/deploy/from-dayline.sh" finish
    ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    echo "Hourshelf is running: http://${ip:-localhost}:$PORT"
    exit 0
  fi
  sleep 0.5
done
echo "Hourshelf didn't start. See why with: journalctl -u hourshelf -n 30" >&2
[ -z "$moving" ] || bash "$here/deploy/from-dayline.sh" undo
exit 1
