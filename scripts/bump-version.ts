/**
 * Raises Dockyard's version by one patch, minor or major step in every file
 * that carries it (package.json, tauri.conf.json, Cargo.toml, Cargo.lock),
 * then prints the new version. The release workflow runs it; it also works
 * locally.
 *
 *   bun scripts/bump-version.ts patch|minor|major [--dry-run]
 */
import { join, resolve } from "node:path";

type Step = "patch" | "minor" | "major";

export function bump(version: string, step: Step): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Not a plain x.y.z version: ${version}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (step === "major") return `${major + 1}.0.0`;
  if (step === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function isStep(value: string | undefined): value is Step {
  return value === "patch" || value === "minor" || value === "major";
}

if (import.meta.main) {
  const step = process.argv[2];
  const dryRun = process.argv.includes("--dry-run");
  if (!isStep(step)) {
    console.error("Usage: bun scripts/bump-version.ts patch|minor|major");
    process.exit(1);
  }
  const root = resolve(import.meta.dir, "..");
  const pkgPath = join(root, "package.json");
  const pkgText = await Bun.file(pkgPath).text();
  const current = /"version":\s*"([^"]+)"/.exec(pkgText)?.[1];
  if (!current) throw new Error("package.json has no version");
  const next = bump(current, step);

  // Each file keeps its own formatting: only the version string changes.
  const edits: [string, RegExp, string][] = [
    ["package.json", /("version":\s*")[^"]+(")/, `$1${next}$2`],
    ["src-tauri/tauri.conf.json", /("version":\s*")[^"]+(")/, `$1${next}$2`],
    ["src-tauri/Cargo.toml", /^(version = ")[^"]+(")/m, `$1${next}$2`],
    [
      "src-tauri/Cargo.lock",
      /(name = "dockyard"\r?\nversion = ")[^"]+(")/,
      `$1${next}$2`,
    ],
  ];
  for (const [file, pattern, replacement] of edits) {
    const path = join(root, file);
    const text = await Bun.file(path).text();
    if (!pattern.test(text)) throw new Error(`No version found in ${file}`);
    if (!dryRun) await Bun.write(path, text.replace(pattern, replacement));
  }
  console.log(next);
}
