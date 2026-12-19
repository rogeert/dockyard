import { expect, it } from "vitest";
import { buildManifest, bumpVersion } from "./versions";

it.each([
  ["patch", "1.4.10"],
  ["minor", "1.5.0"],
  ["major", "2.0.0"],
] as const)("raises the %s part to %s", (part, expected) => {
  expect(bumpVersion("1.4.9", part)).toBe(expected);
});

it("refuses what is not a version", () => {
  expect(() => bumpVersion("1.4", "patch")).toThrow();
});

const FILES = [
  "Dockyard_1.2.3_amd64.AppImage.sig",
  "Dockyard_1.2.3_aarch64.app.tar.gz.sig",
  "Dockyard_1.2.3_x64-setup.exe.sig",
];
const build = (files: readonly string[]) =>
  buildManifest(
    "1.2.3",
    "rogeert/dockyard",
    files.map((fileName) => ({ fileName, content: `signed ${fileName}\n` })),
    "- Notes\n",
    new Date("2026-12-19T00:00:00Z"),
  );

it("points every platform at its own file", () => {
  const { platforms, ...rest } = build(FILES);
  expect(rest).toEqual({
    version: "1.2.3",
    notes: "- Notes",
    pub_date: "2026-12-19T00:00:00.000Z",
  });
  expect(Object.keys(platforms)).toHaveLength(3);
  expect(platforms["windows-x86_64"]).toEqual({
    signature: "signed Dockyard_1.2.3_x64-setup.exe.sig",
    url: "https://github.com/rogeert/dockyard/releases/download/v1.2.3/Dockyard_1.2.3_x64-setup.exe",
  });
});

it("refuses a release with a platform missing", () => {
  expect(() => build(FILES.slice(1))).toThrow(/linux/);
});
