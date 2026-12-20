export const SECTIONS = [
  "home",
  "models",
  "discover",
  "downloads",
  "server",
  "playground",
  "settings",
] as const;
export type Section = (typeof SECTIONS)[number];

export function isSection(value: unknown): value is Section {
  return SECTIONS.some((section) => section === value);
}

export const SECTION_TITLES: Record<Section, string> = {
  home: "Home",
  models: "Models",
  discover: "Discover",
  downloads: "Downloads",
  server: "Server",
  playground: "Playground",
  settings: "Settings",
};

export const SERVER_TABS = [
  "overview",
  "requests",
  "endpoint",
  "flags",
  "logs",
] as const;
export type ServerTab = (typeof SERVER_TABS)[number];

export const SERVER_TAB_LABELS: Record<ServerTab, string> = {
  overview: "Models and mode",
  requests: "Requests",
  endpoint: "Endpoint",
  flags: "Launch flags",
  logs: "Logs",
};
