# Dockyard build plan

Status: draft for the owner's review, 2026-12-19. Planning only; nothing here is built yet.

This plan turns the scaffold (Tauri 2, React 19, shadcn on Base UI, Zustand, TanStack Query, three empty tabs) into the app described in `CLAUDE.md` and the constitution. Each phase ends in something usable, passes `bun run check`, `cargo clippy --all-targets -- -D warnings` and `cargo test`, and gets one `reviewer` pass before it is called done.

## Order and why

| Phase              | Delivers                                                                             | Depends on | Needs an owner decision        |
| ------------------ | ------------------------------------------------------------------------------------ | ---------- | ------------------------------ |
| 0. Foundations     | Settings, models folder, error type, typed IPC layer, domain types                   | none       | none (defaults proposed below) |
| 1. Local models    | Scan, list, shard grouping, delete with space freed                                  | 0          | none                           |
| 2. Server          | Start and stop `llama-server`, logs, health, flags                                   | 0, 1       | Q4 (which build ships)         |
| 3. Downloads       | Queue, streamed transfer, resume, SHA-256, cancel                                    | 0, 1       | Q3 (cancelled `.part` files)   |
| 4. Browse          | Curated manifest and Hugging Face search feeding downloads                           | 3          | Q1 (manifest), Q2 (HF token)   |
| 2b. Home           | Live CPU, RAM, GPU, GPU memory, disk and temperature; server panel; recent requests  | 2          | GPU vendors to support first   |
| 5. Tray and polish | Tray icon, tray panel (start/stop, model, live usage), shortcuts, long lists, a11y   | 2, 2b      | decided: tray is required      |
| 5b. Router mode    | API clients pick any installed model; loaded on demand, least recently used unloaded | 2, 2b, 5   | decided: build it (2026-12-19) |
| 6. Release         | Per-OS installers with sidecars, CI, version bumps                                   | all        | Q4                             |

Local models come before downloads because they need no network, fix the shape of a "model on disk" that every later phase reuses, and give the server something to load from files the user already has. The server comes before downloads because it is the riskier lifecycle work (process trees, Windows kill semantics) and is worth proving early. Browse comes last among the features because it only feeds the download queue.

## Phase 0: Foundations

Goal: the plumbing every feature uses, with no visible feature yet.

- **Rust**
  - `src-tauri/src/error.rs`: one `AppError` enum serialised as `{ kind, message }` with plain-language messages. Every command returns `Result<T, AppError>`.
  - `src-tauri/src/settings.rs`: load and save settings JSON in the app config dir (models folder, server defaults, port). Validate the models folder exists and is writable.
  - Paths helper: canonicalise the models folder once; expose `resolve_inside_models(path)` that rejects anything outside it. Phase 1 and 3 both use it.
  - Add `tauri-plugin-shell` (sidecar), `tauri-plugin-dialog` (folder picker). Keep `tauri` and `@tauri-apps/*` on the same minor.
- **TypeScript**
  - `src/domain/`: `Model`, `ModelFile`, `Quantisation`, `ByteSize` formatting, shard filename parsing (`-00001-of-00003.gguf`), server flag types. All pure, with Vitest tests.
  - `src/lib/tauri/`: the only module that calls `invoke`. Each wrapper parses the result at the boundary (a small hand-written parser per type, or Zod if it clearly earns its place).
  - `src/queries/keys.ts`: query key factory.
  - `src/features/settings/`: models folder picker and server defaults.
- **Done when:** the app reads and writes settings, the user can pick a models folder, and the domain tests cover shard parsing and size formatting.

## Phase 1: Local models

Goal: see what is on disk and reclaim space.

- **Rust (`src/models/`)**
  - `scan_models()`: walk the models folder (bounded depth), find `.gguf` files, group shards into one model, report sizes and modified times. Read the GGUF header for architecture, parameter count, context length and quantisation where cheap (header only, never the tensors).
  - Show `.part` files as incomplete downloads, not models.
  - `delete_model(id)`: resolve every file through `resolve_inside_models` on canonical paths, delete all shards together, return bytes freed. Refuse if the server is using that model.
  - A filesystem watcher (`notify` crate) that invalidates the scan, debounced.
- **Frontend (`features/library`)**
  - Dense table: name, quant, size, shard count, verified state, last used. Sort and filter. Virtualised for hundreds of rows.
  - Delete with a confirmation that states the space freed. Keyboard: Delete key on the focused row, Cmd/Ctrl+Backspace on macOS conventions.
  - Empty state (no folder, empty folder), loading, scan error.
  - "Start server with this model" action (wired in phase 2).
- Carried over from the phase 0 review: open files without following symlinks (or re-check after opening) to close the gap between `resolve` and use; reject `:`, Windows reserved names (`CON`, `NUL`) and trailing dots or spaces in file names from manifests and Hugging Face; delete a symlink itself, never its target; refuse to change the models folder while a download or the server is running.
- **Done when:** a folder with single files, shards and stray `.part` files lists correctly, deletes never leave the folder (tested with symlinks and `..`), and the list stays smooth with 500 fake entries.

## Phase 2: Server

Goal: start and stop `llama-server` cleanly on every OS.

- **Rust (`src/server/`)**
  - One `ServerState` (stopped, starting, running, stopping, crashed) behind a mutex, owned by Rust; the UI reads it as a query and receives changes over a channel.
  - Spawn through the sidecar API with typed arguments only: `-m`, `--host 127.0.0.1`, `--port`, `-c`, `-ngl`, `-t`, `--parallel`, `--flash-attn`, plus a validated "extra flags" list (tokenised, never passed to a shell).
  - Windows: put the child in a Job Object with kill-on-close so it dies with Dockyard, crash included. macOS and Linux: own process group, SIGTERM then SIGKILL after a timeout; on Linux also `PR_SET_PDEATHSIG`.
  - Health: poll `GET /health` until ready, then flip to running. Detect a busy port before spawning and say so.
  - Logs: stdout and stderr lines into a bounded ring buffer in Rust (for example 10 000 lines) and a throttled `Channel` to the webview (batch every 100 ms).
  - Stop on: stop button, app quit (`RunEvent::Exit`) and panic hook. Closing the window does not stop it: Dockyard stays in the tray.
- **Frontend (`features/server`, `state/server.ts`)**
  - Model combobox (from the phase 1 query), flag form with sensible defaults, port, start and stop. Endpoint URL with a copy button.
  - Live log view: virtualised, follows the tail unless the user scrolls up, filter box, copy and save. Built for thousands of lines.
  - Status badge with uptime, model, port and approximate memory if available.
- **Done when:** start, stop, quit and kill-the-app-from-Task-Manager all leave no `llama-server` process on Windows, macOS and Linux, and the log view stays responsive under a chatty server.

## Phase 2b: Home and live system stats

Goal: the Home screen from the chosen prototype (C1 Classic rail).

- **Rust (`src/system/`)**: a sampler that reads CPU load, memory and disk with the `sysinfo` crate once a second, only while a window is listening, and sends batches over a `Channel`. GPU load, GPU memory and temperature need a backend per vendor: NVML for NVIDIA (`nvml-wrapper`), and for AMD, Intel and Apple whatever each platform offers (sysfs on Linux, IOKit on macOS, DXGI or vendor libraries on Windows). Unsupported readings come back as `unavailable`, never as zero.
- Recent requests come from parsing `llama-server` log lines (phase 2), kept in a small ring buffer.
- **Frontend**: live readings go into a Zustand store with a 60-sample history, never into the query cache. Charts are small SVG lines drawn from that history; with reduced motion they still update but do not animate.
- **Done when**: Home shows real figures on Windows with an NVIDIA GPU, marks what is unavailable elsewhere, and costs under 1% CPU while open.

## Phase 3: Downloads

Goal: multi-GB downloads that never corrupt the models folder.

- **Rust (`src/downloads/`)**
  - `reqwest` with streaming bodies (rustls), one task per download, a small concurrency limit (2 by default).
  - Write to `<name>.part`, hashing with SHA-256 as bytes arrive. Resume with `Range` from the `.part` length when the server supports it; rehash the existing prefix on resume.
  - Verify size and SHA-256, then `rename` into place. If no checksum is known, finish but mark the model unverified (kept in a small sidecar metadata file or settings index).
  - Check free disk space before starting and fail early with the shortfall.
  - States: queued, running, paused, verifying, done, failed (with reason). Progress over a per-download `Channel`, throttled to a few updates per second, with bytes, speed (moving average) and ETA.
  - Shards: a model's shards are one queue item; it is done only when every shard is verified.
  - Cancel: stop the task, then apply the Q3 rule to the `.part` file.
- **Frontend (`state/downloads.ts`, a downloads panel reachable from every tab)**
  - Live progress lives in Zustand, never in the query cache. On completion, invalidate the local models query.
  - Row actions: pause, resume, cancel, retry, reveal in folder.
- **Done when:** pulling the network mid-download and resuming produces a verified file, a corrupted byte is caught at verify, and cancel leaves the folder in the agreed state.

## Phase 4: Browse

Goal: find a model and queue it in one step.

- **Curated manifest** (format per Q1): JSON with a `schemaVersion`, and per model: id, display name, description, licence, Hugging Face repo, and per quant the file list with size and SHA-256. Parsed at the boundary; a bad entry is skipped and reported, not fatal.
- **Hugging Face search**: `GET https://huggingface.co/api/models?search=…&filter=gguf`, then the repo tree with `expand=true` for each file's `lfs.size` and `lfs.sha256` (never the ETag). Group shards. Mark gated repos.
- **UI (`features/browse`)**: two sources in one list (curated first), quant picker as a combobox with sizes, "fits in your RAM/VRAM" hint from a pure domain function, already-downloaded and in-progress markers, one-step download.
- Update `security.csp` `connect-src` only if the webview fetches anything; prefer doing all network calls in Rust so the CSP stays tight. Test in a built app, not only `tauri dev`.
- **Done when:** a curated model and an arbitrary Hugging Face GGUF repo can each be downloaded and verified, and search handles rate limits and offline mode with clear messages.

## Phase 5: Tray and polish

- Tray (`src/tray.rs`), required by the owner: Dockyard always has a tray icon (in Windows' hidden icons area), and closing the main window hides it to the tray instead of quitting. The icon shows the server state.
- Left-clicking the icon opens a **tray panel**: a small frameless, always-on-top window (about 320×420) placed next to the tray, closing when it loses focus. It shows the current model with a picker, one Start/Stop button, live CPU, memory, GPU and GPU memory from phase 2b, the endpoint with Copy, and "Open Dockyard". It is a second webview window with its own capability (only the commands it needs) and reuses the same Zustand stores and server channel.
- Right-click menu: Open Dockyard, Start/Stop, Copy endpoint, Quit. Quit stops the server first.
- Test tray quirks on each OS: Linux needs an appindicator library and has no reliable click events, so the panel opens from the menu there; macOS shows the menu on click by default.
- Keyboard: a shortcut map in `domain`, shown in menus and tooltips with Cmd on macOS and Ctrl elsewhere. Tab switching, start/stop, focus search.
- Accessibility pass: contrast in both themes, focus rings, reduced motion, screen reader labels on progress and status.
- Long-state review: 500 models, 20 downloads, 50 000 log lines.

## Phase 5b: Router mode (many models, picked by the API client)

Decided by the owner on 2026-12-19: API clients choose the model, from every installed model, without anyone loading it first in Dockyard. The pinned build (b13494) supports this as llama-server's router mode; checked in its README.

- **Two modes, chosen in Settings and on the server panel:** _Single model_ (today's behaviour, one model picked in Dockyard) and _All models_ (router). The choice is remembered. Router is the suggested default once it ships.
- **Starting the router:** llama-server with no model, `--models-dir <models folder>`, `--models-max N` (Settings, default 2), `--models-autoload`, the same host and port, and the launch options as defaults that each model instance inherits. A **memory cap** setting (owner asked, 2026-12-19): the user sets the most GPU memory Dockyard's models may use, and Dockyard passes `--models-memory-margin` = device total minus cap. Check whether the margin also covers system RAM for CPU-offloaded layers; if not, Dockyard enforces a RAM cap itself by unloading the least recently used model when the summed RSS goes over. The cap is soft: a busy model is never unloaded, and a single model larger than the cap still loads, with a warning. Unloading is least recently used first; a model serving a request is never unloaded.
- **Model names:** the router names models by file. Check what id it gives a sharded set and a file in a subfolder, and whether it matches our `modelTitle`; if not, generate a `--models-preset` INI from our scan (one section per model, with an alias) so `/v1/models` shows clean names and shards count as one model.
- **Status:** the server state machine stays (stopped, starting, running, stopping, crashed) for the router process. A new _loaded models_ list comes from polling the router's `GET /models` (state per model: unloaded, loading, loaded) every 2 s while a window listens, and from its log lines. Shown on Home, in the dock and in the tray panel and tooltip ("2 models loaded").
- **Actions per model:** Load and Unload buttons (`POST /models/load`, `POST /models/unload?wait=1`) in Models and on Home, so a user can warm a model before a client asks for it. Deleting a loaded model unloads it first.
- **Folder changes:** the models watcher already rescans; in router mode, also regenerate the preset and let the router reload it (or restart the router when it is idle).
- **Memory figures:** per-model RSS comes from the child processes the router spawns. Find them through the job object (Windows) or as children of the router's pid, so "server memory" on Home sums them.
- **Recent requests:** timing lines are logged by each model instance; check that the router forwards them with the model name, so the list can show which model answered.
- **Tray:** the panel replaces the single model picker with the loaded models (each with Unload) and a Start/Stop for the router; the menu shows the mode.
- **Risks:** first request to an unloaded model waits for the load (seconds to a minute); clients may time out, so the panel and Home show "loading" clearly. Each model is a separate process. Windows is covered (the job object holds the router's children; checked 2026-12-19: Stop leaves nothing behind). On Linux and macOS the parent-death signal and leftover cleanup target the router only: test that its children exit when it is killed, and if not, kill them by parent pid. The memory cap is computed from NVIDIA's first GPU but llama-server applies the margin per device; revisit for several GPUs and for AMD, Intel and Apple.

## Phase 6: Release

- A script (`scripts/fetch-llama-server.ts`, run with Bun) that downloads a pinned llama.cpp release per target, checks its SHA-256, and places `llama-server-<target triple>` plus its shared libraries in `src-tauri/binaries/`. The pinned build number lives in one file; bumping it is a deliberate commit.
- `bundle.externalBin` and `bundle.resources` for the libraries.
- GitHub Actions matrix (windows-latest, macos-latest arm64, ubuntu) running checks and `tauri build`. Code signing and notarisation when the owner wants public builds.
- Optional later: Tauri updater for Dockyard itself.

## Command and event contract (first draft)

Agree these before running `rust` and `frontend` in parallel; the `architect` agent should firm them up at the start of phases 2 and 3.

| Command                                                | Returns           | Stream                                     |
| ------------------------------------------------------ | ----------------- | ------------------------------------------ |
| `get_settings`, `set_settings`                         | `Settings`        |                                            |
| `scan_models`                                          | `LocalModel[]`    |                                            |
| `delete_model(id)`                                     | `{ bytesFreed }`  |                                            |
| `server_status`                                        | `ServerStatus`    |                                            |
| `start_server(config, onEvent)`                        | `ServerStatus`    | `Channel<ServerEvent>` (status, log batch) |
| `stop_server`                                          | `ServerStatus`    |                                            |
| `server_logs(since)`                                   | `LogLine[]`       | for catching up after a reload             |
| `start_download(request, onEvent)`                     | `DownloadId`      | `Channel<DownloadEvent>`                   |
| `pause_download`, `resume_download`, `cancel_download` | `DownloadState`   |                                            |
| `list_downloads`                                       | `DownloadState[]` |                                            |
| `fetch_manifest`                                       | `Manifest`        |                                            |
| `search_hf(query)`, `hf_repo_files(repo)`              | parsed results    |                                            |

## How the agents are used

- `architect` (opus): once before phase 2 (sidecar lifecycle) and once before phase 3 (download pipeline and the contract above). Skipped for phases 0, 1, 4 and 5 unless something surprises us.
- `rust` and `frontend` (sonnet): in parallel within a phase only after its contract is written down.
- `reviewer`: once per phase, with `model: opus` for phases 1, 2 and 3 (deletes, process control, downloads).
- Spec Kit: each phase can become a `/speckit-specify` feature if the owner wants specs and task lists; otherwise this file is the plan.

## Open questions, with recommendations

These are the decisions `CLAUDE.md` leaves to the owner. Each is needed before the phase shown.

**Q1. Where the curated manifest lives and its format (before phase 4).**
Recommendation: both. Bundle a snapshot in the app so Browse works offline and on first launch, and fetch the latest from a raw URL in this repository at startup (cached, with ETag). JSON with `schemaVersion`; the app ignores versions it does not understand and falls back to the bundled copy. Every file entry carries size and SHA-256 so curated downloads are always verified.

**Q2. Optional Hugging Face token for gated models (before phase 4).**
Recommendation: yes, optional, stored in the OS keychain with the `keyring` crate, read only in Rust, and sent only to `huggingface.co`. Without a token, gated repos show as gated with a link to accept the licence. Cheap to add and avoids a dead end for popular gated models.

**Q3. What happens to a cancelled download's `.part` file (before phase 3).**
Recommendation: keep it so the download can resume, and show it in Local models as an incomplete download with Resume and Discard (Discard states the space freed). Offer a one-click "discard all partial downloads". Multi-GB restarts are the worse failure.

**Q4. Which `llama-server` build ships per platform, and how it updates (before phase 2).**
Recommendation: bundle Metal on macOS arm64 and Vulkan on Windows x64 and Linux x64; Vulkan runs on NVIDIA, AMD and Intel GPUs and falls back to CPU, which keeps one installer per OS at a sane size. Treat CUDA (large runtime libraries) as a later, optional backend that Dockyard downloads into its data folder on request. Pin the llama.cpp build number in the repository and bump it deliberately; no silent auto-update of the server. Asset names on the llama.cpp releases page change from time to time, so the fetch script should match on a pinned pattern and fail loudly.

**Q5. Tray (decided 2026-12-19).** Dockyard always lives in the tray, with a small tray panel for Start/Stop, the current model and live usage. Closing the main window hides it to the tray.

**Q4. llama-server build (decided 2026-12-19).** Vulkan on Windows and Linux, Metal on macOS, pinned in `scripts/llama-server.lock.json`.

**Smaller defaults I will use unless told otherwise:** models folder defaults to `<Documents or home>/Dockyard/models` (changeable in settings); default port 8080 with a clear message if it is taken; two concurrent downloads; all network calls made from Rust.

## Risks to watch

- Killing a process tree reliably on Windows (job objects) and Linux (orphaned children if Dockyard is SIGKILLed). Prove it in phase 2 before building more on it.
- llama.cpp flags and release asset names change often; keep flag building in one tested domain module and the release pin in one file.
- Hugging Face API shape and rate limits; parse defensively and cache.
- Sidecar shared libraries on macOS (rpath, signing) and Linux (Vulkan loader present on the user's system).
