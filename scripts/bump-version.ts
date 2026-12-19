// Raises the version everywhere it is written, and prints the new one.
// Usage: bun scripts/bump-version.ts <patch|minor|major>
import { readFileSync, writeFileSync } from "node:fs";
import { bumpVersion, PARTS } from "./versions";

const part = PARTS.find((name) => name === process.argv[2]);
if (!part) throw new Error(`Choose one of: ${PARTS.join(", ")}`);

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const next = bumpVersion(version, part);

/** Replaces the version after some text, which has to be there. */
function replaceAfter(file: string, before: string): void {
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const current = `${before}"${version}"`;
  if (!text.includes(current)) {
    throw new Error(`${file} does not have version ${version}`);
  }
  writeFileSync(file, text.replace(current, `${before}"${next}"`));
}

replaceAfter("package.json", '"version": ');
replaceAfter("src-tauri/tauri.conf.json", '"version": ');
replaceAfter("src-tauri/Cargo.toml", 'name = "dockyard"\nversion = ');
replaceAfter("src-tauri/Cargo.lock", 'name = "dockyard"\nversion = ');
console.log(next);
