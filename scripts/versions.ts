export const PARTS = ["patch", "minor", "major"] as const;
export type Part = (typeof PARTS)[number];

export function bumpVersion(version: string, part: Part): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`"${version}" is not a version like 1.2.3`);
  const [major = 0, minor = 0, patch = 0] = match.slice(1).map(Number);
  switch (part) {
    case "patch":
      return `${major}.${minor}.${patch + 1}`;
    case "minor":
      return `${major}.${minor + 1}.0`;
    case "major":
      return `${major + 1}.0.0`;
  }
}

/**
 * The file each kind of computer updates from, by the end of its name. Only
 * the platforms Dockyard ships a llama-server for.
 */
const PLATFORMS = {
  "windows-x86_64": /_x64-setup\.exe$/,
  "darwin-aarch64": /_(aarch64|arm64)\.app\.tar\.gz$/,
  "linux-x86_64": /_(amd64|x86_64)\.AppImage$/,
};

interface Signature {
  /** Such as "Dockyard_1.2.3_x64-setup.exe.sig". */
  fileName: string;
  content: string;
}

/** Describes a release in the form that Tauri's updater reads. */
export function buildManifest(
  version: string,
  repository: string,
  signatures: readonly Signature[],
  notes: string,
  date: Date,
) {
  const platforms = Object.entries(PLATFORMS).map(([platform, pattern]) => {
    const match = signatures.find(({ fileName }) =>
      pattern.test(fileName.replace(/\.sig$/, "")),
    );
    if (!match) throw new Error(`The release has no signed ${platform} file`);
    const file = match.fileName.replace(/\.sig$/, "");
    return [
      platform,
      {
        signature: match.content.trim(),
        url: `https://github.com/${repository}/releases/download/v${version}/${file}`,
      },
    ];
  });
  return {
    version,
    notes: notes.trim(),
    pub_date: date.toISOString(),
    platforms: Object.fromEntries(platforms),
  };
}
