#!/usr/bin/env bash
# Installs the newest GitHub release of Dayline. Puts the old version and data back if it fails.
set -euo pipefail

REPO="$(cat /etc/dayline-repo)"
STATE=/var/lib/dayline-deploy
UNIT=/etc/systemd/system/dayline.service
mkdir -p "$STATE"
chmod 700 "$STATE"

latest="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
  | python3 -c 'import json, sys; print(json.load(sys.stdin)["tag_name"])')"
current="v$(sed -n 's/^VERSION = "\(.*\)"/\1/p' /opt/dayline/server.py)"

[ "$latest" != "$current" ] || exit 0
if [ "$latest" = "$(cat "$STATE/failed" 2>/dev/null || true)" ]; then
  echo "$latest already failed here. Waiting for a newer release."
  exit 0
fi

echo "Updating from $current to $latest"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
for file in dayline.tar.gz dayline.tar.gz.sha256; do
  curl -fsSLO "https://github.com/$REPO/releases/download/$latest/$file"
done
sha256sum --check --quiet dayline.tar.gz.sha256
tar -xzf dayline.tar.gz

# Stop first, so the database is copied while nothing is writing to it.
systemctl stop dayline
rm -rf "$STATE/before"
mkdir "$STATE/before"
cp -a /opt/dayline "$STATE/before/app"
cp -a /var/lib/dayline "$STATE/before/data"
cp -a "$UNIT" "$STATE/before/dayline.service"

# install.sh starts the new version and fails if /healthz doesn't answer.
if bash dayline/install.sh; then
  echo "Now running $latest"
  exit 0
fi

echo "$latest failed. Going back to $current"
systemctl stop dayline || true
rm -rf /opt/dayline /var/lib/dayline
cp -a "$STATE/before/app" /opt/dayline
cp -a "$STATE/before/data" /var/lib/dayline
cp -a "$STATE/before/dayline.service" "$UNIT"
systemctl daemon-reload
systemctl start dayline
echo "$latest" > "$STATE/failed"
exit 1
