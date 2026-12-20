/**
 * The entry point. In development, `?demo=<scene>` first installs a pretend
 * backend (src/dev/demo) before anything reads Tauri. The branch is removed
 * from production builds, demo data included.
 */
async function start() {
  let afterStart: (() => Promise<void> | void) | null = null;
  if (import.meta.env.DEV) {
    const { installDemo } = await import("./dev/demo");
    afterStart = installDemo();
  }
  await import("./start");
  await afterStart?.();
}

void start();
