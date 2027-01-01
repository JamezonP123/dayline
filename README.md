# Hourshelf

[![CI](https://github.com/JamezonP123/hourshelf/actions/workflows/ci.yml/badge.svg)](https://github.com/JamezonP123/hourshelf/actions/workflows/ci.yml)

**A shelf for your hours: see how many you've put into the things you care about.** Steam counts your hours in every game. Hourshelf does the same for learning a language, practicing guitar, going to the gym, or anything else you want to get better at. You log the time, and it keeps count on your own server.

![The main page, with a tile and running total for each activity, and a calendar of the past year](docs/images/main.png)

- **Yours:** everything stays on your server. No account, no tracking, and no internet needed once it's installed.
- **Small:** one Python program and one database file, with no other packages to install or update.
- **For one person:** there's a single password, and you can turn it off at home.

## What it does

- **Counts hours** for each activity, starting from what you've already put in. Log time with one click, or run a timer. If you forget to stop it, Hourshelf asks and lets you fix the time.
- **Splits them up**, such as reading, listening and flashcards inside Learning Japanese.
- **Tracks goals:** a total, a weekly amount, or both. The main page shows what each weekly goal still needs. It works out when you'll get there at your current pace.
- **Counts your streak:** days in a row with something logged, for everything together and for each activity.
- **Marks milestones** at 10, 25, 50, 100 hours and beyond, with the date you reached each one.
- **Looks back** with a calendar of the year, a summary each week, and a year in review you can save as a picture. Both open with a few cheerful sentences about how it went, written by Hourshelf itself from your hours and notes. No AI service is involved.
- **Lets you leave:** download everything as a CSV file or a full backup.

It works on phones, and has a light and a dark look.

| An activity | A week | A year, as a picture |
|---|---|---|
| ![An activity's page, with its forecast, weekly hours and sub-categories](docs/images/activity.png) | ![A weekly summary, with goals and hours for each day](docs/images/week.png) | ![A year in review picture](docs/images/year.png) |

## Install

Whichever way you choose, **open the address right away and create your password.** Until you do, anyone on your network could create it.

### Proxmox

In your node's **Shell**:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/JamezonP123/hourshelf/main/get.sh)"
```

It asks a few questions, and Enter accepts each default. Then it makes a small unprivileged Debian 12 container (1 core, 512 MB of memory, 4 GB of disk), installs Hourshelf in it and prints the address.

### Debian or Ubuntu

The same command, as root. It installs Hourshelf as a service on port 8080. For another port, put `HOURSHELF_PORT=9000` in front.

### Docker

```bash
git clone https://github.com/JamezonP123/hourshelf.git
cd hourshelf
docker compose up -d --build
```

Then open http://localhost:8080, or your server's address on the same port.

### Just to try it

With Python 3.9 or newer, clone the repo and run `python3 app/server.py`.

It's sensible to read a script from the internet before running it as root. [`get.sh`](get.sh) is short: it downloads the newest release, checks that it arrived intact, and starts [`proxmox-install.sh`](proxmox-install.sh) or [`install.sh`](install.sh).

## Update

Your data is kept each time.

- **Proxmox:** in the node's Shell, with your container's number:
  ```bash
  bash -c "$(curl -fsSL https://raw.githubusercontent.com/JamezonP123/hourshelf/main/get.sh)" -- update 105
  ```
- **Debian or Ubuntu:** run the install command again.
- **Docker:** `git pull`, then `docker compose up -d --build`.

Hourshelf can also [update itself](docs/guide.md#automatic-updates), and go back to the old version if a new one doesn't start.

## Keeping it safe

Hourshelf is made for a home network and uses plain HTTP, so **don't open its port to the internet.** To reach it from elsewhere, use a VPN such as Tailscale or WireGuard, or an HTTPS reverse proxy. The [guide](docs/guide.md) covers that, along with backups, restoring and a forgotten password.

## Built with AI

Most of Hourshelf was written by Claude, Anthropic's AI model: the code, the tests, the documentation and this page. I chose what it should do, set up the server and the release process, try each version on my own server, and decide what gets merged.

You should know that before you run it. To keep it dependable, every change has to pass automated tests before it can be merged, and each release is tested again before it's published. If you find a mistake, please [open an issue](https://github.com/JamezonP123/hourshelf/issues).

## How changes reach a server

I also use Hourshelf to learn CI/CD, so the whole path from a change to a running server is automatic:

```mermaid
flowchart LR
  A[Pull request] --> B{Tests pass?}
  B -- no --> A
  B -- yes --> C[Merge]
  C --> D[Release is tested<br>and published]
  D --> E[Server installs it]
  E --> F{Does it start?}
  F -- yes --> G[Running]
  F -- no --> H[Old version and<br>data are put back]
```

[GitHub Actions](.github/workflows) runs the tests, installs Hourshelf from scratch on Linux and in Docker, and publishes a release when the version number changes. The Proxmox installer is tested against stand-ins for Proxmox's commands. My server [checks for new releases](deploy/hourshelf-deploy.sh) and pulls them in, so nothing at home has to be open to the internet.

## Working on it

There's nothing to build. Run `python3 app/server.py`, change something and refresh the page.

| Where | What |
|---|---|
| `app/server.py` | The server and its API: Python's standard library and SQLite |
| `app/static/` | The pages, in plain JavaScript and CSS. Calculations are in their own files so they can be tested |
| `tests/` | `python3 -m unittest discover -s tests` and `node --test tests/*.test.js` |

Ideas and pull requests are welcome. For anything big, please open an issue first.

## License

[MIT](LICENSE). You can use, change and share it, as long as the license stays with it. The bundled fonts, Familjen Grotesk and Instrument Sans, have their own license, the SIL Open Font License, in [`app/static/fonts`](app/static/fonts).

Hourshelf isn't affiliated with Valve, Steam or Anthropic. It was called Dayline up to version 2.7.0.
