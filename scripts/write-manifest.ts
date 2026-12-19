// Prints latest.json, which installed apps read to find an update.
// Usage: bun scripts/write-manifest.ts <version> <owner/repo> <folder of .sig files> <notes file>
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildManifest } from "./versions";

const [version, repository, folder, notesFile] = process.argv.slice(2);
if (!version || !repository || !folder || !notesFile) {
  throw new Error("A version, repository, folder and notes file are needed");
}

const signatures = readdirSync(folder).map((fileName) => ({
  fileName,
  content: readFileSync(join(folder, fileName), "utf8"),
}));
const notes = readFileSync(notesFile, "utf8");
const manifest = buildManifest(
  version,
  repository,
  signatures,
  notes,
  new Date(),
);
console.log(JSON.stringify(manifest, null, 2));
