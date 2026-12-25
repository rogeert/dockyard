# Dockyard

A local desktop utility for managing GGUF models and controlling a bundled `llama-server` (llama.cpp) sidecar. It is not a chat app: the only conversation view is the Playground, a test bench for a model, whose chats are saved on this computer.

**Status:** following `docs/build-plan.md`. Built: phase 0, the C1 Classic rail shell with a custom title bar, phase 1 (local models), phase 2 (llama-server), phases 3 and 4 (Hugging Face downloads and Discover), and phase 2b (live usage on Home; GPU readings from NVML, NVIDIA only so far), and the tray (icon, menu, quick panel; closing the window hides to the tray). phase 5b (router mode), and the hold redesign (unslop pass, 2026-12-25). Next: polish (shortcuts audit, long lists, accessibility) and phase 6 (release). Update this line when a phase ships.

## Product

- **Browse and download.** List public GGUF models from a curated manifest or from Hugging Face. Stream multi-GB downloads to local storage with progress, speed, cancel and integrity checks.
- **Manage local weights.** Scan the models folder, show each model's files and sizes, and delete unused models to free disk space.
- **Start and stop inference.** Spawn `llama-server` on a local port with the chosen model and flags, stream its logs, and stop it cleanly so RAM and VRAM are released.
- **Stay out of the way.** The running server is a local HTTP endpoint (llama.cpp's OpenAI-compatible API) for other tools, editors and scripts. Dockyard lives in the system tray (the hidden icons on Windows). Clicking the tray icon opens a small tray panel with the essentials: Start/Stop, the current model and live usage; it also opens the main window.
- **Local first.** No accounts or telemetry. The network is used only to fetch the manifest, search Hugging Face, download models and check GitHub Releases for an app update when Dockyard starts (can be turned off in Settings, About; nothing installs without the person).
- **Not a chat app.** The Playground (owner, 2026-12-20) is the only conversation view: a test bench to try a model right after downloading it, using that model's launch settings. Its chats are saved as files in the app data folder (owner, 2026-12-20) and can be read with the server stopped; keep it a test bench (no accounts, sync, sharing, attachments or plugins). Anything that needs a real chat app goes to another tool through the endpoint.
- **Windows, macOS and Linux.** Never rely on one platform's paths, shortcuts, process signals or tray behaviour.

### Decisions still to settle with the owner

Use the question form (`AskUserQuestion`) before building the feature that needs each one:

- The recommended list ships inside the app (`src-tauri/catalog/recommended.json`, repositories only); sizes and SHA-256 always come live from Hugging Face's LFS metadata. Fetching an updated list from the repository can come later.
- A Hugging Face token for gated models is not supported yet; gated repositories show a notice. If added, it lives in the system keychain.
- A paused, cancelled or failed download keeps its `.part` file and a `.part.json` note, so it can resume (also from Models after a restart) or be discarded there. A file that fails its checksum is deleted.
- Which `llama-server` build ships per platform (CPU, CUDA, Vulkan, Metal) and how it is updated.
- Which llama-server build ships: decided 2026-12-19, Vulkan on Windows and Linux, Metal on macOS, pinned in `scripts/llama-server.lock.json`; CUDA may come later as an optional download.
- The tray is required (owner, 2026-12-19): closing the main window keeps Dockyard running in the tray; Quit is in the tray menu.
- Automatic updates (owner, 2026-12-19), the same way as karta: a quiet check at start, an Update button in the title bar, Settings, About with Check now, What's new and Install and restart (the server stops first, as the Windows installer ends the app). `.github/workflows/release.yml` builds and signs every platform into a draft, then writes `latest.json` from the `.sig` files (`scripts/write-manifest.ts`), commits and tags the version and publishes the release as latest. It needs the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets and the public key in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. The updater reads the latest release, so the repository stays public. Never read, print or commit the private key; losing it means installed copies can no longer update.
- Several models (owner, 2026-12-19): API clients choose the model from all installed ones, loaded on demand by llama-server's router mode with least-recently-used unloading; single-model mode stays as an option. Plan: phase 5b.

### Design bar

- A quiet, dense utility in the spirit of a good system monitor: sizes, progress, speeds, ports and states readable at a glance.
- Dropdowns follow shadcn's combobox. Use shadcn components on Base UI (`base-nova`) before writing our own.
- Common actions take one step: download, cancel, delete (with confirmation and the space it frees), start, stop.
- Every action has a keyboard path, and shortcuts show in menus and tooltips (Cmd on macOS, Ctrl elsewhere).
- Light and dark themes together, using the tokens in `src/index.css`. No hard-coded colours in components.
- **Chosen direction: the hold design** (owner, 2026-12-25; prototype: https://claude.ai/artifact/DZSrVsDmC1fTDWPSyod9J9), a refinement of the dark-sidebar design. Dark is the default; light mode is light everywhere, sidebar included. A 44 px title bar and a 232 px sidebar hold the pages (Home, Models, Discover, Downloads, Server, Playground), GPU memory in miniature, downloads in progress and the server (state, address, Start/Stop), with Settings and the mode toggle at the foot. Under 900 px (the `narrow:` variant) the sidebar shrinks to icons and the Server page's log panel hides. Pages float as rounded 14 px panels; Models, Discover, Playground and Settings are list-and-detail split views. Server has tabs Models and mode, Requests, Endpoint, Launch flags and Logs, with a log panel beside the other tabs.
- **The signature is the hold:** memory drawn as a ship's hold, each loaded model a ribbed container at its true share, in a colour the model keeps everywhere (`domain/hold.ts`, `components/hold.tsx`, `--hull-1..6`). Colour belongs to the containers; the chrome stays neutral, with the accent only on the main action, the current page and what is in progress. Stop and other secondary buttons are filled neutrals.
- **Details:** a 4 px grid, weights 400 to 600, sentence case, 1.5 px icon strokes, 6 px controls, 10 px cards, hairline borders, no shadows except menus and dialogs, no looping motion except loading. Short strings end without a period, and facts are joined with commas. Inter for UI, JetBrains Mono for code, flags and endpoints. Themes Harbor (default), Graphite and Slate, accents Ember (default), Cobalt, Moss and Signal, set on `<html>` as the `dark` class, `data-palette` and `data-accent`.
- **Home** shows the computer in one line, the server card (mode, endpoint, speed, requests, uptime, Start/Stop), the hold with Unload on each container, live CPU, memory, GPU, GPU memory, models drive space and GPU temperature with one chart of the chosen reading, and recent requests.
- Design the empty, loading, error and very long (hundreds of models, thousands of log lines) states, not only the ideal one.
- WCAG AA contrast, visible focus, and respect for reduced motion.

## Stack

| Concern      | Choice                                                       |
| ------------ | ------------------------------------------------------------ |
| Shell        | Tauri 2 (Rust in `src-tauri/`)                               |
| UI           | React 19, TypeScript strict, Vite                            |
| Components   | shadcn/ui on Base UI (`base-nova`), Tailwind 4, lucide icons |
| Client state | Zustand                                                      |
| Server state | TanStack Query                                               |
| Inference    | `llama-server` from llama.cpp, as a Tauri sidecar            |
| Quality      | Biome, Vitest, `cargo clippy`, `cargo test`                  |

Package manager is **Bun**. Do not use npm, pnpm or yarn, and do not commit their lockfiles.

## Commands

```sh
bun run tauri dev     # desktop app
bun run dev           # frontend only, http://localhost:1421
bun run check         # typecheck + lint + tests; must pass before work is done
bun run format        # apply Biome fixes
bun run build         # frontend production build
bun run tauri build   # installer for the current OS only
bun x shadcn@latest add <component>
cargo clippy --all-targets -- -D warnings   # in src-tauri/
cargo test                                  # in src-tauri/
```

## Architecture (planned)

```
src/
  components/        shared UI; components/ui/ holds generated shadcn parts (compose, avoid editing)
  domain/            pure TypeScript: model and file types, manifest parsing, quantisation, sizes, server flags
  lib/tauri/         typed wrappers around invoke, channels and events; the only place that calls invoke
  queries/           TanStack Query hooks and query keys
  state/             Zustand stores: layout, downloads (live progress), server (live status and logs), settings
  features/<name>/   browse, library, server, settings, tray
src-tauri/
  src/downloads/     streamed downloads, resume, checksums, cancel
  src/models/        scanning and deleting inside the models folder
  src/server/        the llama-server sidecar: spawn, logs, health, stop
  src/tray.rs        tray menu and status
  binaries/          fetched llama-server builds, not committed
```

Rules:

- **Dependencies point inwards.** `domain` imports no React, Zustand, TanStack Query or Tauri. Features do not import each other.
- **TanStack Query owns server state, Zustand owns client state.** Anything read from Rust or the network (manifest, Hugging Face search, local models, server status) is a query; changes are mutations that invalidate what they touch. Live streams (download progress, logs) go into Zustand stores, never into query caches.
- **Rust does what the webview cannot**: network transfers, the file system and child processes. Commands are thin and return typed results with plain-language errors. Progress and logs travel over a `tauri::ipc::Channel` per operation, throttled.
- **Downloads are safe**: write to `<name>.part`, resume with `Range`, verify size and SHA-256, then rename into place. A file without a known checksum is marked unverified, never silently trusted.
- **Deletes stay inside the models folder**, checked on canonical paths in Rust.
- **The server never outlives Dockyard.** Rust starts `llama-server` with `std::process` from one long-lived spawner thread, with typed arguments (never a shell string), bound to `127.0.0.1` unless the user chooses otherwise. Not `tauri-plugin-shell`: it cannot join a Windows job object or set Linux's parent-death signal, and spawning from Rust gives the webview no shell capability at all. It stops on Stop, quit and panic; a leftover from a crash is cleared at the next launch.
- **Grant the narrowest capability** in `src-tauri/capabilities/` for each plugin and command.

### Things that are easy to get wrong

- llama-server is fetched with `bun run fetch:llama` into `src-tauri/binaries/llama-server/<target triple>/` (git-ignored) together with its shared libraries, which must stay beside the binary. Installers will carry that folder as `resources/llama-server/` (phase 6: add `bundle.resources`, and sign the binaries on macOS since resources are not signed automatically).
- Windows has no SIGTERM: stopping a child there is a kill, so make sure nothing is left half-written. Use a job object or equivalent so the server dies with Dockyard.
- Hugging Face file sizes and SHA-256 come from the API's LFS metadata (`lfs.sha256`), not the ETag of a redirect.
- A large GGUF may be split into shards (`-00001-of-00003.gguf`); treat the set as one model.
- Keep the `tauri` crate and the `@tauri-apps/*` packages on the same minor version, or `tauri dev` reports a mismatch.
- `security.csp` in `tauri.conf.json` only applies to built apps, not to `tauri dev`. Try anything that loads data in a built app too.

## Code standards

- **Use the compound component pattern** for any component with several cooperating parts: a root that owns state through context, and named parts the caller arranges. Prefer it to boolean props and `renderX` props. Simple leaf components stay simple.
- Function components and named exports only. One component family per file.
- No `any`, no non-null `!`, no unchecked `as`. Parse data from outside (manifest, Hugging Face, Rust) at the boundary.
- Model variants as discriminated unions and handle every case (a download is queued, running, paused, verifying, done or failed; the server is stopped, starting, running, stopping or crashed).
- Derive values during render. Use an effect only to synchronise with something outside React.
- Keep logic out of components: pure functions in `domain` with tests beside them.
- Comments explain why, not what.
- Add a dependency only when it clearly beats a small amount of our own code.

## Working with agents

You, the main agent, own the task: understand it, split it, delegate, integrate, and report. Subagents do not see this conversation, so each brief states the goal, the files, the constraints and what done looks like.

| Agent       | Model  | Use for                                                                                                                                                                  |
| ----------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `architect` | opus   | Decisions that are expensive to undo: the download pipeline, the sidecar lifecycle, command and event contracts, the manifest format. Returns a plan and writes no code. |
| `frontend`  | sonnet | React, shadcn, TanStack Query hooks, Zustand stores, styling, interaction                                                                                                |
| `rust`      | sonnet | Tauri commands, downloads, file system, the sidecar, the tray, capabilities                                                                                              |
| `reviewer`  | opus   | Checking a finished change. Reports findings and edits nothing.                                                                                                          |

**Spend usage where it matters:**

- Do small work yourself. A one-file fix, a rename or a question costs more to delegate than to do.
- Use `architect` only when a choice spans the webview and Rust or is hard to reverse. Skip it when this file already answers the question.
- Use the built-in `Explore` agent for broad searches, with `model: haiku`.
- Run `reviewer` once per finished feature, not after every edit. It runs on Opus with high effort, so make that one run count.

**Usual flow for a feature:**

1. Settle open product questions with the owner, using the question form, not a list in prose.
2. `architect`, if the criteria above are met.
3. `rust` and `frontend`. Run them in parallel only when the command and event contracts are already agreed.
4. Run `bun run check`, and in `src-tauri/` `cargo clippy` and `cargo test`.
5. `reviewer`, then fix what it confirms.
6. Work on a branch named after what it does, in a few plain words with hyphens, such as `add-download-queue`: never a generated name, an ID or a session's name.
7. Commit in small, focused steps as you go. Push only when the owner asks.

**Project skills** (`.claude/skills/`, pinned in `skills-lock.json`): `frontend-design` for new UI, `grill-me` and `grilling` to stress-test a plan, `handoff` to pass work to a new session, `mcp-builder` and `skill-creator` when building those, `caveman` for terse replies when the owner asks, and the `speckit-*` skills for spec-driven work (`.specify/`). `tauri-v2` (github.com/nodnarbnitram/claude-code-extensions, MIT) is a community summary for work in `src-tauri/`, and Tauri's documentation wins over it. Known mistakes in it: only a command's argument names are converted between camelCase and snake_case, so fields of your own structs need `#[serde(rename_all = "camelCase")]`; the updater has no `active` or `dialog` setting, needs `bundle.createUpdaterArtifacts`, and downloads the `.app.tar.gz` on macOS, not the `.dmg`; the asset protocol is set with `app.security.assetProtocol`, not `assetScope`. Never copy its "Full Desktop App" capability or its sample commands that read any path or fetch any URL.
