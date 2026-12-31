#!/usr/bin/env bash
# Runs the Proxmox installer against stand-ins for Proxmox's own commands. "Inside the container" is
# this machine, so run it as root somewhere disposable. It can't check Proxmox itself.
set -euo pipefail

source="$1" # where the release files are, as a URL
fake="$(mktemp -d)"
export fake
cat > "$fake/pct" <<'SH'
#!/usr/bin/env bash
echo "pct $*" >> "$fake/log"
case "$1" in
  create) touch "$fake/made" ;;
  status) [ -f "$fake/made" ] && [ "$2" = 105 ] && echo "status: running" ;;
  push) cp "$3" "$4" ;;
  exec) shift 3; exec "$@" ;;
esac
SH
cat > "$fake/pvesm" <<'SH'
#!/usr/bin/env bash
echo "Name Type Status Total Used Available %"
if [ "$3" = rootdir ]; then echo "big dir active 1 1 1 1%"; echo "local-lvm lvmthin active 1 1 1 1%"; else echo "local dir active 1 1 1 1%"; fi
SH
cat > "$fake/pveam" <<'SH'
#!/usr/bin/env bash
echo "pveam $*" >> "$fake/log"
[ "$1" != available ] || printf 'system debian-12-standard_12.%s-1_amd64.tar.zst\n' 7 12
SH
printf '#!/bin/sh\necho 105\n' > "$fake/pvesh"
printf '#!/bin/sh\nexit 0\n' > "$fake/getent"
chmod +x "$fake"/*
export PATH="$fake:$PATH" HOURSHELF_SOURCE="$source" YES=1

here="$(cd "$(dirname "$0")/.." && pwd)"
PORT=9124 bash "$here/get.sh"
grep -q 'pveam download local debian-12-standard_12.12-1' "$fake/log" # the newest template
grep -q 'pct create 105 .*--unprivileged 1 .*--rootfs local-lvm:4' "$fake/log"
curl -fsS http://127.0.0.1:9124/healthz
bash "$here/get.sh" update 105
curl -fsS http://127.0.0.1:9124/healthz # still on the port it was given
if CTID=105 bash "$here/get.sh" 2>/dev/null; then echo "It should refuse a number that's taken." >&2; exit 1; fi
echo "The Proxmox installer passed."
