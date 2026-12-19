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

## Release a new version

On GitHub, open **Actions > Release > Run workflow** and choose how much the version goes up. The workflow tests and builds Dockyard for Windows, macOS and Linux, raises the version, and publishes the release. Installed apps then offer the update.

This needs a signing key, once. Create it on your own computer and choose a password:

```sh
bun run tauri signer generate -w ~/.tauri/dockyard.key
```

Then add two secrets under **Settings > Secrets and variables > Actions**: `TAURI_SIGNING_PRIVATE_KEY` with the contents of `dockyard.key`, and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The contents of `dockyard.key.pub` go in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.

Keep a backup of the key and its password. Without them, installed apps cannot be updated any more. Never commit the key.
