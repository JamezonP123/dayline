# Dayline

Counts the hours you put into things, the way Steam counts hours per game, except you log them yourself. It is a single Python program with a SQLite database: no packages to install, no outside services, no internet needed once it's running. It is made for one person.

## Install on Proxmox

1. Copy the archive to your Proxmox host. From your computer:

   ```
   scp dayline.tar.gz root@YOUR-PROXMOX-IP:/root/
   ```

2. Open the host's shell (in the web interface: your node, then Shell) and run:

   ```
   cd /root && tar -xzf dayline.tar.gz && cd dayline && bash proxmox-install.sh
   ```

   It asks a few questions, and pressing Enter accepts each default. It then creates a small unprivileged Debian 12 container (1 core, 512 MB of memory, 4 GB of disk) that starts with the host.

3. Open the address it prints and create your password. Do this right away: until a password exists, anyone on your network can create it.

If the container uses DHCP, reserve its address in your router so the link keeps working.

## Other ways to run it

- **An existing Debian or Ubuntu container or VM:** unpack the archive there and run `bash install.sh` as root. Choose another port with `DAYLINE_PORT=9000 bash install.sh`.
- **Docker:** run `docker compose up -d --build` in this folder.
- **Just to try it:** run `python3 app/server.py`, then open http://localhost:8080.

## Using it

- **Activities:** add anything you want to count hours for. If you've already put time in, enter those hours and the count starts from there.
- **Sub-categories:** split an activity into parts, such as reading and listening inside Learning Japanese. They're optional, and you add them from Edit activity.
- **Log time:** press Log on an activity, then enter how long you spent and which day. The activity's own page has one-click buttons for 15 minutes up to 2 hours.
- **Goals:** each activity can have a total goal (100 hours), a weekly goal (3 hours a week), both or neither. With a total goal, the activity's page shows when you'll reach it at your current pace, and you can add a date to finish by. Without one, the bar fills toward the next round number.
- **Milestones:** each activity marks 10, 25, 50, 100 hours and beyond, plus your own goal, with the date you reached each one.
- **Calendar:** a year of days, for everything together and for each activity. The square in each day grows with the time you spent. Select a day to see its sessions.
- **Weekly summary:** each week's total, weekly goals, milestones, days and activities, compared with the week before. The main page tells you when a new one is ready.
- **Year in review:** the year's total, top activities, months, biggest week, longest streak and milestones, with a picture you can save. You choose which activities appear in it.
- **Timer:** if you'd rather not add it up yourself, start a timer from the activity's page. It keeps running with the browser closed.
- **Keyboard:** `N` logs time.
- **On your phone:** open the same address and add it to your home screen.

## Open without a password

In Settings, under Signing in, you can stop Dayline asking for its password. Anyone on your home network can then see, change or delete everything, so only do this on a network you trust. The password is still needed for visits through a proxy or a public address, and to turn this setting back.

A backup downloaded without signing in leaves the password out. If you restore one, Dayline asks you to create a new password.

## Update

Unpack the new version on the Proxmox host and run this with your container's number:

```
bash proxmox-install.sh update 105
```

Your data is kept.

## Back up and restore

Proxmox backups of the container include everything. You can also download the database from Settings.

To restore a downloaded file, copy it to the Proxmox host and run these there, with your container's number and file name:

```
pct exec 105 -- systemctl stop dayline
pct exec 105 -- sh -c 'rm -f /var/lib/dayline/dayline.db*'
pct push 105 dayline-backup.db /var/lib/dayline/dayline.db
pct exec 105 -- chown dayline:dayline /var/lib/dayline/dayline.db
pct exec 105 -- systemctl start dayline
```

This replaces all current data, and the password goes back to the one in use when the backup was made.

## Forgot your password

On the Proxmox host: `pct enter 105`, then `dayline-reset-password`.

## Using it away from home

Dayline speaks plain HTTP, which is fine on a home network. Don't forward its port to the internet. Use a VPN such as WireGuard or Tailscale, or put it behind a reverse proxy with HTTPS (Caddy, Nginx Proxy Manager, Traefik). The proxy must send `X-Forwarded-Proto: https`, which those do by default or with one setting, so that the sign-in cookie is marked secure.

## Where things are, inside the container

| What | Where |
|---|---|
| Program | `/opt/dayline` |
| Data | `/var/lib/dayline/dayline.db` |
| Port setting | `/etc/default/dayline` |
| Log | `journalctl -u dayline` |

The bundled fonts, Familjen Grotesk and Instrument Sans, are under the SIL Open Font License. Their license files are in `app/static/fonts`.

## Automatic updates from your own GitHub repo

`deploy/setup.sh` makes the container install each new release of your GitHub repo by itself, and go back to the old version if the new one fails. Run it once inside the container: `bash deploy/setup.sh YOUR-USERNAME/dayline`. The repo must be public.
