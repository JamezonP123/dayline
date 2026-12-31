#!/usr/bin/env bash
# Run on the Proxmox host, as root, from the unpacked hourshelf folder.
#
#   bash proxmox-install.sh              create a container and install Hourshelf in it
#   bash proxmox-install.sh update 105   update Hourshelf in container 105
#
# Every question has a default. To skip them all, set YES=1. To change a value without being
# asked, set CTID, NAME, STORAGE, BRIDGE, IP (dhcp or 192.168.1.50/24), GATEWAY or PORT.
set -euo pipefail
cd "$(dirname "$0")"

die() { echo "Error: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run this as root."
command -v pct >/dev/null || die "pct wasn't found. Run this on the Proxmox host itself, not inside a VM or container."
[ -f app/server.py ] && [ -f install.sh ] || die "app/ or install.sh is missing. Unpack the whole archive first."

ask() { # ask VARIABLE "question" "default"
  local value="${!1:-}"
  if [ -z "$value" ]; then
    value="$3"
    if [ -z "${YES:-}" ] && [ -t 0 ]; then
      read -r -p "$2 [$3]: " value
      value="${value:-$3}"
    fi
  fi
  printf -v "$1" '%s' "$value"
}

deploy() { # copy the app into container $1 and run its installer, on port $2 if given
  local tar; tar="$(mktemp)"
  tar -cf "$tar" app deploy install.sh
  pct exec "$1" -- sh -c 'rm -rf /root/hourshelf-setup && mkdir -p /root/hourshelf-setup'
  pct push "$1" "$tar" /root/hourshelf-setup/hourshelf.tar
  rm -f "$tar"
  pct exec "$1" -- sh -c "cd /root/hourshelf-setup && tar -xf hourshelf.tar --no-same-owner && HOURSHELF_PORT='$2' bash install.sh && rm -rf /root/hourshelf-setup"
}

if [ "${1:-}" = update ]; then
  [[ "${2:-}" =~ ^[0-9]+$ ]] || die "give the container number, for example: bash proxmox-install.sh update 105"
  grep -q running <<<"$(pct status "$2")" || die "container $2 isn't running. Start it with: pct start $2"
  pct exec "$2" -- sh -c 'test -d /var/lib/hourshelf || test -d /var/lib/dayline' || die "container $2 doesn't have Hourshelf in it."
  deploy "$2" ""
  exit 0
fi
[ $# = 0 ] || die "unknown option: $1"

first_storage() { pvesm status -content "$1" 2>/dev/null | awk 'NR>1 && $3=="active" {print $1}'; }
disks="$(first_storage rootdir)"
templates="$(first_storage vztmpl)"
[ -n "$disks" ] || die "no storage accepts container disks. Enable 'Container' on one under Datacenter > Storage."
[ -n "$templates" ] || die "no storage accepts container templates. Enable 'Container template' on one under Datacenter > Storage."
default_disk="$(head -n1 <<<"$disks")"
grep -qx local-lvm <<<"$disks" && default_disk=local-lvm
template_store="$(head -n1 <<<"$templates")"
grep -qx local <<<"$templates" && template_store=local

ask CTID "Container number" "$(pvesh get /cluster/nextid | tr -d '"')"
ask NAME "Container name" hourshelf
ask STORAGE "Storage for its disk ($(tr '\n' ' ' <<<"$disks" | sed 's/ $//'))" "$default_disk"
ask BRIDGE "Network bridge" vmbr0
ask IP "IP address: dhcp, or a fixed one such as 192.168.1.50/24" dhcp
if [ "$IP" != dhcp ]; then
  [[ "$IP" == */* ]] || die "add the network size to the address, for example $IP/24."
  ask GATEWAY "Gateway (your router)" "$(ip route show default | awk '{print $3; exit}')"
fi
ask PORT "Web port" 8080

[[ "$CTID" =~ ^[0-9]+$ ]] || die "the container number must be a number."
[[ "$PORT" =~ ^[0-9]+$ ]] || die "the port must be a number."
grep -qx -- "$STORAGE" <<<"$disks" || die "storage '$STORAGE' doesn't accept container disks."
if pct status "$CTID" >/dev/null 2>&1; then die "$CTID is already in use."; fi

echo "Finding the Debian 12 template..."
pveam update >/dev/null || echo "Couldn't refresh the template list. Using the one already here."
template="$(pveam list "$template_store" | awk '{print $1}' | sed 's|.*/||' | grep '^debian-12-standard' | sort -V | tail -n1 || true)"
if [ -z "$template" ]; then
  template="$(pveam available --section system | awk '{print $2}' | grep '^debian-12-standard' | sort -V | tail -n1 || true)"
  [ -n "$template" ] || die "no Debian 12 template is available. Check the host's internet connection."
  pveam download "$template_store" "$template"
fi

net="name=eth0,bridge=$BRIDGE,ip=$IP"
[ "$IP" = dhcp ] || net="$net,gw=$GATEWAY"

echo "Creating container $CTID..."
pct create "$CTID" "$template_store:vztmpl/$template" \
  --hostname "$NAME" --unprivileged 1 --features nesting=1 \
  --cores 1 --memory 512 --swap 256 --rootfs "$STORAGE:4" \
  --net0 "$net" --onboot 1 --description "Hourshelf hour log"
trap 'echo "Setup stopped before it finished. To remove the container and start over: pct stop $CTID; pct destroy $CTID" >&2' ERR
pct start "$CTID"

echo "Waiting for its network..."
ready=
for _ in $(seq 1 40); do
  if pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
if [ -z "$ready" ]; then
  echo "The container can't reach the internet. Check the bridge, IP address and gateway." >&2
  false
fi

deploy "$CTID" "$PORT"
trap - ERR
echo
echo "Container $CTID is ready. Open the address above now and create your password."
