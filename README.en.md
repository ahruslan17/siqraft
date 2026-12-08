# Siqraft

[Русский](README.md)

[![CI](https://github.com/OWNER/siqraft/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/siqraft/actions/workflows/ci.yml)

A question pack editor for SIGame (`.siq`) with an AI agent in chat. Build a pack
by hand or let the agent handle the routine: “make a five-question theme about
Prague”, “check the answers”, “find duplicates”.

![About dialog with the version, licenses and data paths](docs/about.png)

- Tree of rounds, themes and questions, content and media editors.
- Validator for the file format and SIGame limits before saving.
- Agent chat: Claude Code, OpenCode, Codex CLI, Gemini CLI and other ACP clients.
- CLI and MCP server: an agent can build a pack in a terminal without the UI.
- Browser UI and a Linux (Ubuntu) app. Windows comes later.

Siqraft is an independent project, not affiliated with SIGame or SIQuester.

## Install (Ubuntu)

Download the `.deb` or AppImage from the [releases page](https://github.com/OWNER/siqraft/releases).

- The `.deb` installs with the standard package manager and registers the `.siq`
  association.
- AppImage needs no installation. On Ubuntu 24.04 it requires FUSE
  (`libfuse2t64`); without it, run with `--appimage-extract-and-run`.
- Open a pack from “File → Open…”, from the file manager, or by double-clicking
  a `.siq` file.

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

For development: `make install`, `npm run dev -w @siqraft/desktop`. Local browser
mode: `npm run siqraft -- serve`.

## License

Siqraft is released under the MIT license, see [LICENSE](LICENSE). Third-party
licenses are listed in `apps/web/public/third-party.txt` and in the About
dialog.
