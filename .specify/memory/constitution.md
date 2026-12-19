# Dockyard Constitution

## Core Principles

### I. A utility, not a chat app

Dockyard manages GGUF models and a local `llama-server`. It has no prompt box, conversation view or message history. Features that would need one belong to other tools, reached through the local endpoint.

### II. The user's disk is sacred

Downloads write to a `.part` file and are moved into place only after their size and SHA-256 are verified; a model without a known checksum is shown as unverified. Deletes only ever touch files inside the models folder, checked on canonical paths, and always say how much space they free.

### III. No orphaned processes

The `llama-server` sidecar is started with typed arguments, never a shell string, and is stopped on stop, quit and crash so RAM and VRAM are always released. It listens on `127.0.0.1` unless the user chooses otherwise.

### IV. Local first, every platform

No accounts or telemetry. The network is used only for the manifest, Hugging Face and downloads. Everything works the same on Windows, macOS and Linux, with no reliance on one platform's paths, signals or shortcuts.

### V. Tested logic, thin boundaries

Logic lives in pure TypeScript (`src/domain`) and plain Rust functions, with tests beside them. Tauri commands and React components stay thin. Data from outside is parsed at the boundary.

## Technology constraints

Tauri 2, React 19 with strict TypeScript, shadcn/ui on Base UI, Tailwind 4, Zustand for client state, TanStack Query for server state, Bun as the only package manager. Each plugin and command gets the narrowest capability.

## Development workflow

`bun run check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` pass before work is done. Each finished feature is reviewed by the `reviewer` agent. Commits are small and carry no attribution lines. CLAUDE.md holds the runtime guidance and is updated when a decision changes.

## Governance

This constitution supersedes other practices. Amendments are agreed with the owner, recorded here with a version bump, and reflected in CLAUDE.md.

**Version**: 1.0.0 | **Ratified**: 2026-12-19 | **Last Amended**: 2026-12-19
