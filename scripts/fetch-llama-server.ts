/**
 * Downloads the pinned llama-server build for this machine, checks its size
 * and SHA-256 against scripts/llama-server.lock.json, and unpacks it to
 * src-tauri/binaries/llama-server/<target triple>/ with its shared libraries.
 *
 *   bun run fetch:llama            this machine's target
 *   bun run fetch:llama <triple>   another target, for packaging
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type Asset = { name: string; size: number; sha256: string };
type Lock = { build: string; assets: Record<string, Asset> };

const root = resolve(import.meta.dir, "..");
const lock: Lock = await Bun.file(
  join(root, "scripts/llama-server.lock.json"),
).json();

function hostTriple(): string {
  const arch =
    process.arch === "arm64"
      ? "aarch64"
      : process.arch === "x64"
        ? "x86_64"
        : process.arch;
  if (process.platform === "win32") return `${arch}-pc-windows-msvc`;
  if (process.platform === "darwin") return `${arch}-apple-darwin`;
  return `${arch}-unknown-linux-gnu`;
}

const triple = process.argv[2] ?? hostTriple();
const asset = lock.assets[triple];
if (!asset) {
  console.error(`No llama-server build is pinned for ${triple}.`);
  console.error(`Pinned targets: ${Object.keys(lock.assets).join(", ")}`);
  process.exit(1);
}

const exe = triple.includes("windows") ? "llama-server.exe" : "llama-server";
const dest = join(root, "src-tauri/binaries/llama-server", triple);
const url = `https://github.com/ggml-org/llama.cpp/releases/download/${lock.build}/${asset.name}`;

const work = await mkdtemp(join(tmpdir(), "dockyard-llama-"));
try {
  const archive = join(work, asset.name);
  console.log(
    `Downloading ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB)`,
  );
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== asset.size) {
    throw new Error(
      `Size mismatch: expected ${asset.size}, got ${bytes.byteLength}`,
    );
  }
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== asset.sha256) {
    throw new Error(`SHA-256 mismatch: expected ${asset.sha256}, got ${sha}`);
  }
  await Bun.write(archive, bytes);
  console.log("Checksum verified");

  const unpacked = join(work, "unpacked");
  await mkdir(unpacked);
  // Windows ships bsdtar, which reads zip files as well as tarballs.
  const tar =
    process.platform === "win32"
      ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  const result = Bun.spawnSync([tar, "-xf", archive, "-C", unpacked]);
  if (result.exitCode !== 0) {
    throw new Error(`Unpacking failed: ${result.stderr.toString()}`);
  }

  // Archives differ in layout; use the folder that holds the server binary.
  const found = await findDir(unpacked, exe);
  if (!found) throw new Error(`${exe} is not in ${asset.name}`);

  await rm(dest, { recursive: true, force: true });
  await mkdir(join(dest, ".."), { recursive: true });
  // The macOS and Linux archives link libraries by name through symlinks
  // (libggml.1.dylib -> libggml.1.2.3.dylib). Node rewrites relative links to
  // absolute ones into the temporary folder, which is deleted below, so copy
  // the files themselves.
  await cp(found, dest, { recursive: true, dereference: true });
  const info = await stat(join(dest, exe));
  console.log(
    `Installed ${exe} (${lock.build}, ${(info.size / 1e6).toFixed(1)} MB) in ${dest}`,
  );
} finally {
  await rm(work, { recursive: true, force: true });
}

async function findDir(dir: string, file: string): Promise<string | null> {
  if (existsSync(join(dir, file))) return dir;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const found = await findDir(join(dir, entry.name), file);
      if (found) return found;
    }
  }
  return null;
}
