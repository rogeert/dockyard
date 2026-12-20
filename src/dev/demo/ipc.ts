import type { Settings } from "@/domain/settings";
import { demoChats } from "./chats";
import { demoRecommended, demoRepo, demoSearch } from "./hub";
import {
  DEMO_API_KEY,
  demoModels,
  demoModelUpdates,
  demoSettings,
  MODELS_DIR,
} from "./models";
import {
  demoDownloads,
  demoHistory,
  demoLogs,
  demoRouterModels,
  demoSample,
  demoStatus,
} from "./runtime";

type Callback = (payload: unknown) => void;

type Internals = {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  transformCallback: (callback: Callback, once?: boolean) => number;
  unregisterCallback: (id: number) => void;
  convertFileSrc: (path: string) => string;
  metadata: {
    currentWindow: { label: string };
    currentWebview: { windowLabel: string; label: string };
  };
};

declare global {
  interface Window {
    __TAURI_INTERNALS__?: Internals;
    isTauri?: boolean;
  }
}

/** The id of a `Channel` passed as an argument (it is not serialised here). */
function channelId(value: unknown): number | null {
  if (typeof value === "object" && value !== null && "id" in value) {
    return typeof value.id === "number" ? value.id : null;
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Stands in for Tauri's IPC in a plain browser, so the real screens run on
 * invented data. Development only; `main.tsx` never loads it in a build.
 */
export function installIpc(label: string): void {
  const now = Date.now();
  const callbacks = new Map<number, Callback>();
  const indexes = new Map<number, number>();
  let nextCallback = 1;
  let settings: Settings = demoSettings();
  const models = demoModels(now);
  const { summaries, chats } = demoChats(now);
  let sampleTimer: number | undefined;
  let sampleIndex = 100;

  const send = (id: number | null, message: unknown) => {
    if (id === null) return;
    const index = indexes.get(id) ?? 0;
    indexes.set(id, index + 1);
    callbacks.get(id)?.({ index, message });
  };

  const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
    get_settings: () => settings,
    update_settings: (args) => {
      settings = args.settings as Settings;
      return settings;
    },
    scan_models: () => ({
      root: MODELS_DIR,
      models,
      partials: [],
    }),
    model_updates: () => demoModelUpdates(now),
    get_api_key: () => DEMO_API_KEY,
    regenerate_api_key: () => DEMO_API_KEY,
    recommended_models: () => demoRecommended(),
    search_models: (args) => demoSearch(text(args.query)),
    repo_files: (args) => demoRepo(text(args.repo), now),
    server_connect: () => ({
      status: demoStatus(now),
      logs: demoLogs(now),
      models: demoRouterModels(models),
      binaryAvailable: true,
    }),
    downloads_connect: () => demoDownloads(),
    system_connect: (args) => {
      const id = channelId(args.onEvent);
      for (const sample of demoHistory(now)) send(id, sample);
      window.clearInterval(sampleTimer);
      sampleTimer = window.setInterval(() => {
        sampleIndex += 1;
        send(id, demoSample(sampleIndex, Date.now()));
      }, 1000);
      return null;
    },
    system_disconnect: () => {
      window.clearInterval(sampleTimer);
      return null;
    },
    list_chats: () => summaries,
    get_chat: (args) => chats.get(text(args.id)) ?? null,
    save_chat: (args) => args.chat,
    rename_chat: (args) => ({ id: text(args.id), title: text(args.title) }),
    delete_chat: () => null,
    delete_all_chats: () => summaries.length,
    "plugin:window|is_maximized": () => false,
    "plugin:event|listen": () => nextCallback++,
    "plugin:event|unlisten": () => null,
  };

  window.isTauri = true;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  window.__TAURI_INTERNALS__ = {
    metadata: {
      currentWindow: { label },
      currentWebview: { windowLabel: label, label },
    },
    convertFileSrc: (path) => path,
    transformCallback: (callback) => {
      const id = nextCallback++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback: (id) => {
      callbacks.delete(id);
    },
    invoke: async (command, args = {}) => {
      const handler = handlers[command];
      if (!handler) {
        console.debug(`[demo] ${command} is not mocked`);
        return null;
      }
      return handler(args);
    },
  };
}
