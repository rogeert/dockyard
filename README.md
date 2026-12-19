# Dockyard

A desktop utility for managing GGUF models and running a bundled `llama-server` from llama.cpp. No chat window: Dockyard downloads and organises weights, starts and stops the server, and leaves a local OpenAI-compatible endpoint for your other tools.

- **Browse and download** public GGUF models from a curated list or Hugging Face, with progress, cancel and integrity checks.
- **Manage local weights**: see what is in your models folder and how much space it takes, and delete what you no longer use.
- **Start and stop inference** with your chosen model and flags, follow the server's logs, and free RAM and VRAM when you stop.
- **Stay out of the way** with an endpoint on `127.0.0.1` and optional tray controls.

## Develop

Needs [Bun](https://bun.sh), Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
bun install
bun run tauri dev
bun run check
```
