#!/usr/bin/env bash
# Downloads the newest release of Dayline, checks it, and runs the right installer.
#
#   get.sh               on Proxmox: make a container and install in it. On Debian or Ubuntu: install or update here.
#   get.sh update 105    on Proxmox: update Dayline in container 105
#   get.sh auto-update   where Dayline is installed: install each new release by itself from now on
#
# To use your own copy of the project, set DAYLINE_REPO=your-name/dayline.
set -euo pipefail

die() { echo "Error: $*" >&2; exit 1; }

main() {
  local repo="${DAYLINE_REPO:-JamezonP123/dayline}"
  local source="${DAYLINE_SOURCE:-https://github.com/$repo/releases/latest/download}"
  [ "$(id -u)" = 0 ] || die "run this as root."
  command -v curl >/dev/null || die "curl is needed. Install it with: apt-get install -y curl"

  local installer=()
  case "${1:-}" in
    "")
      if command -v pct >/dev/null; then installer=(proxmox-install.sh)
      elif command -v apt-get >/dev/null; then installer=(install.sh)
      else die "this installer needs Proxmox, Debian or Ubuntu. On anything else, use Docker: https://github.com/$repo#docker"
      fi ;;
    update)
      command -v pct >/dev/null || die "'update' is for the Proxmox host. Here, run this again without it."
      installer=(proxmox-install.sh update "${2:-}") ;;
    auto-update)
      [ -d /opt/dayline ] || die "Dayline isn't installed here. On Proxmox, go into its container first: pct enter 105"
      installer=(deploy/setup.sh "$repo") ;;
    *) die "unknown option: $1" ;;
  esac

  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  echo "Downloading Dayline..."
  (
    cd "$work"
    curl -fsSLO "$source/dayline.tar.gz" && curl -fsSLO "$source/dayline.tar.gz.sha256"
  ) || die "the download failed. Check the internet connection, then try again."
  (cd "$work" && sha256sum --check --quiet dayline.tar.gz.sha256) || die "the download was damaged. Try again."
  tar -xzf "$work/dayline.tar.gz" -C "$work" --no-same-owner
  bash "$work/dayline/${installer[0]}" "${installer[@]:1}"
}

main "$@" # last, so a download of this script that gets cut off does nothing
