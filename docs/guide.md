# Dayline guide

Commands here use 105 as the Proxmox container number, so swap in yours. If Dayline runs straight on Debian or Ubuntu, leave out `pct exec 105 --`.

## Using it

- **Hours you've already put in:** enter them in Edit activity. They count toward the total and milestones, but have no date, so they aren't part of any week or year.
- **Goals:** an activity can have a total goal, a weekly goal, both or neither. The forecast uses your pace over the past four weeks, and needs at least three sessions spread over a week.
- **Archive** an activity to take it off the main page and keep its hours.
- **Keyboard:** `N` logs time, and the arrow keys move around the calendar.
- **On your phone:** open the same address and add it to your home screen.

## Open without a password

In Settings, under Signing in, you can stop Dayline asking for its password. Anyone on your home network can then see, change or delete everything, so only do this on a network you trust. The password is still needed to turn this back, and for visits through most proxies or from a public address. Don't rely on that alone to protect it on the internet.

## Automatic updates

Dayline can check for a new release every 5 minutes and install it. Before each update it copies the program and your data, and if the new version doesn't start, it puts both back.

This gives whoever controls the repo the ability to run code where Dayline is installed. If you'd rather decide for yourself, update by hand, or use your own fork.

On Proxmox, go into the container first with `pct enter 105`. Then:

```bash
apt-get install -y curl
bash -c "$(curl -fsSL https://raw.githubusercontent.com/JamezonP123/dayline/main/get.sh)" -- auto-update
```

To follow your own fork, put `DAYLINE_REPO=your-name/dayline` in front of `bash`.

- **See what it has done:** `journalctl -u dayline-deploy -n 20`
- **Check right now:** `systemctl start dayline-deploy`
- **Turn it off:** `systemctl disable --now dayline-deploy.timer`

## Back up and restore

Proxmox backups of the container include everything. You can also download the database from Settings. A backup downloaded without signing in, while the password is off, leaves the password out. If you restore one, Dayline asks you to create a new password.

To restore a downloaded file, copy it to the Proxmox host and run these there:

```bash
pct exec 105 -- systemctl stop dayline
pct exec 105 -- sh -c 'rm -f /var/lib/dayline/dayline.db*'
pct push 105 dayline-backup.db /var/lib/dayline/dayline.db
pct exec 105 -- chown dayline:dayline /var/lib/dayline/dayline.db
pct exec 105 -- systemctl start dayline
```

This replaces all current data, and the password goes back to the one in use when the backup was made.

## Forgot your password

- **Proxmox:** `pct enter 105`, then `dayline-reset-password`
- **Debian or Ubuntu:** `dayline-reset-password`, as root
- **Docker:** `docker compose exec dayline python3 /app/server.py reset-password`

Your hours are kept, and every device is signed out.

## Using it away from home

Don't forward Dayline's port to the internet. Use a VPN such as WireGuard or Tailscale, or put it behind a reverse proxy with HTTPS, such as Caddy, Nginx Proxy Manager or Traefik. The proxy must send `X-Forwarded-Proto: https`, which most do by default or with one setting, so that the sign-in cookie is marked secure.

If the container gets its address by DHCP, reserve it in your router so the link keeps working.

## Where things are

| What | Where |
|---|---|
| Program | `/opt/dayline` |
| Data | `/var/lib/dayline/dayline.db` |
| Port | `/etc/default/dayline`, then `systemctl restart dayline` |
| Log | `journalctl -u dayline` |

## Remove it

- **Proxmox:** `pct stop 105 && pct destroy 105`. This deletes the container and all your hours, so download a backup first.
- **Docker:** `docker compose down`. Add `-v` to delete your hours too.
