# Installing and building Siqraft

[Русский](install.md) · [← README](../README.md#english)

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

## Install on macOS (Apple Silicon and Intel)

Two builds are made for macOS: `arm64` for Apple Silicon and `x64` for Intel. Check the
Apple menu → About This Mac (Apple chip or Intel processor) or run `uname -m` (`arm64` or
`x86_64`).

- **GitHub Releases** — `.dmg`: `Siqraft-<version>-arm64.dmg` or
  `Siqraft-<version>-x64.dmg`. Open the image and drag Siqraft into `Applications`.
- **itch.io** — `.zip` in the `mac` (arm64) and `mac-intel` (x64) channels. Unpack the
  archive and move `Siqraft.app` into `Applications`.

Then launch Siqraft from `Applications`.

The app is **not signed by Apple**: there is no Developer ID and no notarization, only an
ad-hoc signature (without it an arm64 build does not start at all). Gatekeeper therefore
warns on the first launch that the developer cannot be verified, or reports that the app
is damaged. Dismiss the dialog, open “System Settings → Privacy & Security” and click
“Open Anyway”; macOS asks for confirmation once more.

As an alternative, remove the quarantine flag. These steps are the same for both variants
once the app is in `Applications`:

```sh
xattr -dr com.apple.quarantine /Applications/Siqraft.app
open /Applications/Siqraft.app
```

On the first launch (and again after an update, because the ad-hoc signature changes)
macOS asks for keychain access: “Siqraft wants to use your confidential information stored
in ‘Siqraft Safe Storage’”. Enter your login password and click “Always Allow”; the model
key is stored in that keychain item.

Build the package on macOS with `npm run dist:mac` — for the host architecture (arm64 on
Apple Silicon, x64 on Intel).

## Headless

The MCP server speaks stdio and keeps the `.siq` in memory until `save`:

```sh
siqraft mcp --file /absolute/path/to/pack.siq
```

`--create` creates an empty pack when the file does not exist. The MCP tools are
the same commands as the CLI (`siqraft help`, full list in [cli.md](cli.md));
configs for Claude Code, OpenCode, Codex and Gemini CLI are in
[agents/headless.md](agents/headless.md).

## SIGame compatibility

Compatibility is checked on three levels:

1. **File.** A pack written by Siqraft is read by the reference SIPackages
   library (C#, MIT) without errors, and its dump matches ours.
2. **Game.** The SIGame engine (`SIEngine` from the same repository) plays the
   pack from the first question to the final without errors.
3. **Live game.** Before a release, the owner opens reference packs in SIGame and
   SIGame Online using the checklist.

Run the oracles with `make oracle` and `make oracle-play-smoke`. The format is
described in [docs/format/](format/), product limits in
[docs/spec.md](spec.md).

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
