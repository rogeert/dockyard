# Dockyard

Download GGUF models and run them with llama.cpp's `llama-server`, from a small desktop app that lives in your tray. Your other tools, editors and scripts then talk to a local OpenAI-compatible endpoint. No chat window, no account, no telemetry.

![Dockyard's Home screen: the running server, live CPU, memory and GPU readings, and the models loaded now](website/screenshots/home-dark.webp)

- **Find models** from a recommended list or Hugging Face, and download them with resume and checksum checks.
- **Keep your disk tidy**: see what each model takes and delete what you no longer use.
- **Start and stop the server** in one click, and watch its logs and live CPU, memory and GPU use.
- **Serve every model at once**: clients pick a model by name, and Dockyard loads it on demand.

## Install

Get the latest build for Windows, macOS (Apple silicon) or Linux (AppImage) from [Releases](https://github.com/rogeert/dockyard/releases/latest) or the [website](https://rogeert.github.io/dockyard/). Dockyard updates itself after that.

## Use it

Start the server, then point any OpenAI-compatible client at it:

```sh
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model": "Qwen3-8B-Q4_K_M", "messages": [{"role": "user", "content": "Hello"}]}'
```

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
