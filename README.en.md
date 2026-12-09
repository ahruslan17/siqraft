# Siqraft

[Русский](README.md)

[![CI](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml/badge.svg)](https://github.com/ahruslan17/siqraft/actions/workflows/ci.yml)

A question pack editor for SIGame (`.siq`) with an AI agent in chat. Build a pack
by hand or let the agent handle the routine: “make a five-question theme about
Prague”, “check the answers”, “find duplicates”.

![Main screen: package tree, question editor and an agent turn in chat](docs/screenshot-main.png)

- Tree of rounds, themes and questions, content and media editors.
- Validator for the file format and SIGame limits before saving.
- Connect your own agent: Claude Code, OpenCode, Gemini CLI and other ACP
  clients. Subscription or API key — however your agent is configured.
- CLI and MCP server: an agent can build a pack in a terminal without the UI.
- Browser UI and Linux (Ubuntu) and Windows apps.

Siqraft is an independent project, not affiliated with the authors of SIGame or
SIQuester. Format compatibility is checked with the reference SIPackages library
(MIT).

## Install on Linux (Ubuntu 22.04 / 24.04)

Two packages are built: `.deb` and AppImage. Both install the `Siqraft` app,
icons, the `.siq` association (MIME `application/x-siq`), the `siqraft-desktop`
GUI and the `siqraft` CLI (`siqraft mcp --file package.siq`, `siqraft serve`).

### `.deb`

```sh
sudo apt install ./siqraft_<version>_amd64.deb
```

The package installs the app to `/opt/Siqraft`, the desktop entry to
`/usr/share/applications`, icons to `/usr/share/icons/hicolor`, and the MIME
description to `/usr/share/mime/packages`. The post-install script installs an
AppArmor profile (Ubuntu 24.04) and, when the system lacks unprivileged user
namespaces, enables SUID on `chrome-sandbox`; the GUI runs as
`siqraft-desktop` (or from the application menu), and the CLI is available as
`/usr/bin/siqraft`.

Dependencies: `libgtk-3-0`, `libnss3`, `libxss1`, `libgbm1`, `libasound2t64` (or
`libasound2`).

### AppImage

```sh
chmod +x Siqraft-<version>.AppImage
./Siqraft-<version>.AppImage
```

AppImage needs FUSE: `sudo apt install libfuse2t64` on Ubuntu 24.04,
`libfuse2` on Ubuntu 22.04. Without FUSE, extract and run:

```sh
./Siqraft-<version>.AppImage --appimage-extract-and-run
```

On Ubuntu 24.04 AppArmor restricts unprivileged user namespaces, so the Chromium
sandbox inside the AppImage does not start. The supported fix is an AppArmor
profile: the template ships in `apps/desktop/build/linux/siqraft.apparmor` (and
`resources/siqraft.apparmor` inside the package). Copy it, adjust the AppImage
path and reload the profile:

```sh
sudo install -Dm644 siqraft.apparmor /etc/apparmor.d/siqraft
sudo apparmor_parser -r /etc/apparmor.d/siqraft
```

`--no-sandbox` remains a last resort: the app keeps the sandbox on by default and
AppRun adds the flag only when user namespaces are unavailable.

### Graphics: X11 by default, Wayland on request

On Linux the app starts on X11 (XWayland). With Electron and the proprietary
NVIDIA driver the Wayland path can hang before the window appears, so the
platform is chosen conservatively: when Chromium selected Wayland, the app
restarts itself once with `--ozone-platform=x11`. Wayland can be kept with an
environment variable or an explicit switch:

```sh
SIQRAFT_WAYLAND=1 ./Siqraft-<version>.AppImage
./Siqraft-<version>.AppImage --ozone-platform=wayland
```

If the GPU process dies during startup, the app falls back to software
rendering and remembers it in `<userData>/graphics.json`. The remembered mode is
reset automatically when the app version changes; `--disable-hardware-acceleration`
turns it on (and persists it) and `--enable-hardware-acceleration` turns
hardware rendering back on.

The Windows build follows the first Ubuntu release.

## Agents

Connect an agent from the chat panel or configure your CLI. Siqraft does not
store or read keys and subscriptions: the agent owns its authorization.

- Claude Code — `.mcp.json` in the project root.
- OpenCode — `opencode.json`.
- Codex CLI — `~/.codex/config.toml` or `.codex/config.toml`.
- Gemini CLI — `.gemini/settings.json` or `~/.gemini/settings.json`.

Ready-to-use configs and path requirements: [docs/agents/headless.md](docs/agents/headless.md).

## Headless

The MCP server speaks stdio and keeps the `.siq` in memory until `save`:

```sh
siqraft mcp --file /absolute/path/to/pack.siq
```

`--create` creates an empty pack when the file does not exist. The `op_*`,
`get_tree`, `validate` and `save` tools work with any MCP client; see
[docs/agents/headless.md](docs/agents/headless.md) for a full example prompt.

## SIGame compatibility

Compatibility is checked on three levels:

1. **File.** A pack written by Siqraft is read by the reference SIPackages
   library (C#, MIT) without errors, and its dump matches ours.
2. **Game.** The SIGame engine (`SIEngine` from the same repository) plays the
   pack from the first question to the final without errors.
3. **Live game.** Before a release, the owner opens reference packs in SIGame and
   SIGame Online using the checklist.

Run the oracles with `make oracle` and `make oracle-play-smoke`. The format is
described in [docs/format/](docs/format/), product limits in
[docs/spec.md](docs/spec.md).

## Build from source

Node.js 22 and npm are required. Dependencies are installed from the repository
root.

```sh
npm ci
make check        # lint, tsc -b, depcruise, unit tests
make fmt-check
make licenses     # production dependency licenses
npm run dist:linux
```

`make licenses` writes `apps/desktop/build/THIRD_PARTY_NOTICES.txt` and
`apps/web/public/third-party.txt`. The build fails when a dependency license is
unknown or appears on the copyleft list.

`npm run dist:linux` produces `dist/siqraft_<version>_amd64.deb` and
`dist/Siqraft-<version>.AppImage`. Icons (16–512 px) are generated from
`design/icon.svg`; the app is built from `apps/web/dist` and `packages/*/dist`,
and the version comes from the root `package.json`.

For development: `make install`, `npm run dev -w @siqraft/desktop`. Local browser
mode: `npm run siqraft -- serve`.

## About

The About dialog shows the version, commit, links, third-party licenses, and the
data and agent log paths.

![About dialog](docs/about.png)

## License

Siqraft is released under the MIT license, see [LICENSE](LICENSE). Third-party
licenses are listed in `apps/web/public/third-party.txt` and in the About
dialog.
