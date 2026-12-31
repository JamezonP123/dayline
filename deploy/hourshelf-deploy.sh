#!/usr/bin/env bash
# Installs the newest GitHub release of Hourshelf. Puts the old version and data back if it fails.
set -euo pipefail

REPO="$(cat /etc/hourshelf-repo)"
STATE=/var/lib/hourshelf-deploy
UNIT=/etc/systemd/system/hourshelf.service
mkdir -p "$STATE"
chmod 700 "$STATE"

latest="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
  | python3 -c 'import json, sys; print(json.load(sys.stdin)["tag_name"])')"
current="v$(sed -n 's/^VERSION = "\(.*\)"/\1/p' /opt/hourshelf/server.py)"

[ "$latest" != "$current" ] || exit 0
if [ "$latest" = "$(cat "$STATE/failed" 2>/dev/null || true)" ]; then
  echo "$latest already failed here. Waiting for a newer release."
  exit 0
fi

echo "Updating from $current to $latest"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
for file in hourshelf.tar.gz hourshelf.tar.gz.sha256; do
  curl -fsSLO "https://github.com/$REPO/releases/download/$latest/$file"
done
sha256sum --check --quiet hourshelf.tar.gz.sha256
tar -xzf hourshelf.tar.gz

# Stop first, so the database is copied while nothing is writing to it.
systemctl stop hourshelf
rm -rf "$STATE/before"
mkdir "$STATE/before"
cp -a /opt/hourshelf "$STATE/before/app"
cp -a /var/lib/hourshelf "$STATE/before/data"
cp -a "$UNIT" "$STATE/before/hourshelf.service"

# install.sh starts the new version and fails if /healthz doesn't answer.
if bash hourshelf/install.sh; then
  echo "Now running $latest"
  exit 0
fi

echo "$latest failed. Going back to $current"
systemctl stop hourshelf || true
rm -rf /opt/hourshelf /var/lib/hourshelf
cp -a "$STATE/before/app" /opt/hourshelf
cp -a "$STATE/before/data" /var/lib/hourshelf
cp -a "$STATE/before/hourshelf.service" "$UNIT"
systemctl daemon-reload
systemctl start hourshelf
echo "$latest" > "$STATE/failed"
exit 1
