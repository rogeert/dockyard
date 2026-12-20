/**
 * Takes the website's screenshots: runs the app in a browser with the demo
 * backend (src/dev/demo) and captures each scene with headless Chrome.
 *
 *   bun run screenshots              every scene
 *   bun run screenshots home tray    only these
 *
 * Needs Google Chrome (set CHROME to its path if it is elsewhere) and ffmpeg
 * on PATH. Starts its own Vite server unless DEMO_URL points at one.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type Shot = {
  scene: string;
  /** The browser window; Chrome will not go narrower than about 500. */
  width: number;
  height: number;
  clear?: boolean;
  /** The part of the screenshot to keep, in CSS pixels, from the top left. */
  crop?: { width: number; height: number };
  /** Not for the website: only when named, saved as a PNG in SCREENSHOT_DIR. */
  extra?: boolean;
};

const WINDOW = { width: 1240, height: 780 };
const SHOTS: Shot[] = [
  { scene: "home", ...WINDOW },
  { scene: "models", ...WINDOW },
  { scene: "models-cleanup", ...WINDOW },
  { scene: "discover", ...WINDOW },
  { scene: "downloads", ...WINDOW },
  { scene: "server", ...WINDOW },
  { scene: "server-endpoint", ...WINDOW },
  { scene: "server-flags", ...WINDOW },
  { scene: "settings", ...WINDOW },
  { scene: "playground", ...WINDOW },
  // The tray panel's real size; its corners are transparent.
  {
    scene: "tray",
    width: 600,
    height: 452,
    clear: true,
    crop: { width: 340, height: 452 },
  },
  { scene: "crash", ...WINDOW, extra: true },
];

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "website", "screenshots");
const PORT = 1431;
const BUDGET_MS = 7000;

function chromePath(): string {
  if (process.env.CHROME) return process.env.CHROME;
  if (process.platform === "win32") {
    return "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  }
  if (process.platform === "darwin") {
    return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  }
  return "google-chrome";
}

async function run(command: string[]): Promise<void> {
  const proc = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" });
  const code = await proc.exited;
  if (code !== 0) {
    const error = await new Response(proc.stderr).text();
    throw new Error(`${command[0]} failed (${code}): ${error.slice(0, 500)}`);
  }
}

async function waitForServer(url: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await Bun.sleep(300);
  }
  throw new Error(`Nothing answered at ${url}.`);
}

/** Starts Vite on its own port, or reuses DEMO_URL. Returns the stop function. */
async function startServer(): Promise<{ url: string; stop: () => void }> {
  if (process.env.DEMO_URL) {
    return { url: process.env.DEMO_URL, stop: () => {} };
  }
  const proc = Bun.spawn(
    [
      process.execPath,
      "run",
      "dev",
      "--port",
      String(PORT),
      "--strictPort",
      "--bypass-lock",
    ],
    { cwd: ROOT, stdout: "ignore", stderr: "ignore" },
  );
  const url = `http://localhost:${PORT}`;
  const stop = () => {
    if (process.platform === "win32") {
      // Vite runs as a child of bun; take the whole tree down.
      Bun.spawnSync(["taskkill", "/PID", String(proc.pid), "/T", "/F"]);
    } else {
      proc.kill();
    }
  };
  try {
    await waitForServer(url);
  } catch (error) {
    stop();
    throw error;
  }
  return { url, stop };
}

async function capture(shot: Shot, url: string, temp: string): Promise<string> {
  const png = join(temp, `${shot.scene}.png`);
  const args = [
    chromePath(),
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=2",
    `--window-size=${shot.width},${shot.height}`,
    `--virtual-time-budget=${BUDGET_MS}`,
    `--user-data-dir=${join(temp, `profile-${shot.scene}`)}`,
    ...(shot.clear ? ["--default-background-color=00000000"] : []),
    `--screenshot=${png}`,
    `${url}/?demo=${shot.scene}`,
  ];
  await run(args);
  return png;
}

async function main() {
  const wanted = process.argv.slice(2);
  const shots = wanted.length
    ? SHOTS.filter((s) => wanted.includes(s.scene))
    : SHOTS.filter((s) => !s.extra);
  if (shots.length === 0) throw new Error("No scene matches that name.");
  mkdirSync(OUT, { recursive: true });
  const temp = mkdtempSync(join(tmpdir(), "dockyard-shots-"));
  const server = await startServer();
  try {
    for (const shot of shots) {
      const png = await capture(shot, server.url, temp);
      if (shot.extra) {
        const dir = process.env.SCREENSHOT_DIR ?? process.cwd();
        copyFileSync(png, join(dir, `${shot.scene}-dark.png`));
        console.log(`${shot.scene} -> ${dir}`);
        continue;
      }
      const webp = join(OUT, `${shot.scene}-dark.webp`);
      await run([
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        png,
        ...(shot.crop
          ? ["-vf", `crop=${shot.crop.width * 2}:${shot.crop.height * 2}:0:0`]
          : []),
        "-c:v",
        "libwebp",
        "-quality",
        "90",
        "-compression_level",
        "6",
        webp,
      ]);
      console.log(`${shot.scene} -> ${webp}`);
    }
  } finally {
    server.stop();
    rmSync(temp, { recursive: true, force: true });
  }
}

await main();
