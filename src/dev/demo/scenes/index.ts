import { crash } from "./crash";
import { discover } from "./discover";
import { downloads } from "./downloads";
import { home } from "./home";
import { models } from "./models";
import { modelsCleanup } from "./models-cleanup";
import { playground } from "./playground";
import { server } from "./server";
import { serverEndpoint } from "./server-endpoint";
import { serverFlags } from "./server-flags";
import { settings } from "./settings";
import { tray } from "./tray";
import type { Scene } from "./util";

export const SCENES: Record<string, Scene> = {
  home,
  models,
  "models-cleanup": modelsCleanup,
  discover,
  downloads,
  server,
  "server-endpoint": serverEndpoint,
  "server-flags": serverFlags,
  settings,
  playground,
  tray,
  crash,
};
