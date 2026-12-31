#!/usr/bin/env bash
# Hourshelf was called Dayline up to version 2.7.0. install.sh uses this to move an old install over:
#   start    stop Dayline and copy its data
#   finish   once Hourshelf runs, remove Dayline's program and move its automatic updates over
#   undo     if Hourshelf doesn't start, take it away again and start Dayline
# The old data is copied, never moved, and stays in /var/lib/dayline.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"

case "$1" in
  start)
    echo "Moving from Dayline to Hourshelf..."
    systemctl stop dayline
    rm -rf /var/lib/hourshelf.new
    cp -a /var/lib/dayline /var/lib/hourshelf.new
    chown -R hourshelf:hourshelf /var/lib/hourshelf.new
    mv /var/lib/hourshelf.new /var/lib/hourshelf
    ;;
  finish)
    systemctl disable dayline >/dev/null 2>&1 || true
    rm -rf /opt/dayline /etc/default/dayline /etc/systemd/system/dayline.service /usr/local/bin/dayline-reset-password
    if [ -f /etc/dayline-repo ]; then
      repo="$(sed 's|^JamezonP123/dayline$|JamezonP123/hourshelf|' /etc/dayline-repo)"
      # Only the timer is stopped: its service may be what's running this right now.
      systemctl disable --now dayline-deploy.timer >/dev/null 2>&1 || true
      rm -f /etc/systemd/system/dayline-deploy.{timer,service} /usr/local/sbin/dayline-deploy /etc/dayline-repo
      bash "$here/setup.sh" "$repo" \
        || echo "Automatic updates couldn't be checked. See why with: journalctl -u hourshelf-deploy -n 20" >&2
    fi
    systemctl daemon-reload
    echo "Moved to Hourshelf. A copy of your old data is still in /var/lib/dayline. Delete it whenever you like."
    ;;
  undo)
    echo "Going back to Dayline." >&2
    systemctl disable --now hourshelf >/dev/null 2>&1 || true
    rm -rf /opt/hourshelf /var/lib/hourshelf /etc/default/hourshelf /etc/systemd/system/hourshelf.service /usr/local/bin/hourshelf-reset-password
    systemctl daemon-reload
    systemctl start dayline
    ;;
esac
