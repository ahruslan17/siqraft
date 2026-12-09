<p align="center">
  <img src="design/icon.svg" width="88" alt="">
</p>

<h1 align="center">Siqraft</h1>

<p align="center">
  A SIGame pack editor with an AI agent.<br>
  Say what theme you need — the agent writes the questions, answers and sources straight into the pack.
</p>

<p align="center">
  <a href="https://github.com/ahruslan17/siqraft/releases/latest"><b>Download</b></a> ·
  <a href="https://ruslan-akhmetzyanov.itch.io/siqraft">itch.io</a> ·
  <a href="docs/install.en.md">Install</a> ·
  <a href="README.md">Русский</a>
</p>

<p align="center">
  <img src="docs/media/demo.gif" width="860" alt="The agent adds a five-question theme about the Prague metro to a pack">
</p>

- **Agent inside.** Themes, fact checks, duplicate search, import from text — the agent edits
  the pack with the same commands you use, and any of its turns is undone with one click.
- **Your model.** Any OpenAI-compatible API — DeepSeek, OpenAI, OpenRouter, a local model —
  or an OpenCode subscription. The key lives in the system keychain.
- **SIGame-compatible.** The format is checked against SIGame's reference library and played
  through its engine; the validator catches mistakes before you save.
- **Linux and Windows.** Plus a CLI and an MCP server when your agent lives in a terminal.

## Get started

1. Download the `.deb`, AppImage or Windows installer from the
   [releases page](https://github.com/ahruslan17/siqraft/releases/latest).
2. Open a `.siq` or create a pack, then ⚙ → “Model connection”: API URL, key, model.
3. Ask the agent: “Make a five-question theme about the Prague metro”.

---

<sub>Siqraft is an independent project, not affiliated with the authors of SIGame or SIQuester.
[MIT](LICENSE) licensed.</sub>
