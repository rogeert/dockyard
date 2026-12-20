/** Apps and languages the Endpoint tab gives setup steps for. */
export const CLIENT_APPS = [
  "openwebui",
  "continue",
  "cursor",
  "python",
  "curl",
  "javascript",
] as const;
export type ClientApp = (typeof CLIENT_APPS)[number];

export const CLIENT_LABELS: Record<ClientApp, string> = {
  openwebui: "Open WebUI",
  continue: "Continue",
  cursor: "Cursor",
  python: "Python",
  curl: "curl",
  javascript: "JavaScript",
};

export type ClientSetup = {
  steps: string[];
  /** What to paste: a config block, a script or the values to type in. */
  code: string;
};

export type ClientTarget = {
  /** The OpenAI-compatible base, ending in /v1. */
  baseUrl: string;
  model: string;
  /** Present when the server requires a key. */
  apiKey: string | null;
};

export function isClientApp(value: unknown): value is ClientApp {
  return CLIENT_APPS.some((app) => app === value);
}

/** Steps and a ready-to-paste snippet for one app, with real values filled in. */
export function clientSetup(app: ClientApp, target: ClientTarget): ClientSetup {
  const { baseUrl, model, apiKey } = target;
  const json = JSON.stringify;
  switch (app) {
    case "openwebui":
      return {
        steps: [
          "In Open WebUI, open Admin settings, then Connections.",
          "Add an OpenAI connection with this URL and key. Your models appear in the model menu.",
        ],
        code: [
          `URL      ${baseUrl}`,
          `API key  ${apiKey ?? "leave empty"}`,
        ].join("\n"),
      };
    case "continue":
      return {
        steps: [
          "Open ~/.continue/config.yaml in your editor.",
          "Add this model under models, then pick it in the Continue panel.",
        ],
        code: [
          "models:",
          `  - name: ${json(`${model} (Dockyard)`)}`,
          "    provider: openai",
          `    model: ${json(model)}`,
          `    apiBase: ${baseUrl}`,
          ...(apiKey ? [`    apiKey: ${json(apiKey)}`] : []),
        ].join("\n"),
      };
    case "cursor":
      return {
        steps: [
          "In Cursor, open Settings, Models, then OpenAI API key.",
          "Turn on Override OpenAI Base URL and add the model name as a custom model.",
          "Cursor calls the address from its own servers, so a local address needs a tunnel to work.",
        ],
        code: [
          `Base URL  ${baseUrl}`,
          `API key   ${apiKey ?? "any text, for example dockyard"}`,
          `Model     ${model}`,
        ].join("\n"),
      };
    case "python":
      return {
        steps: ["pip install openai", "Run this script."],
        code: [
          "from openai import OpenAI",
          "",
          `client = OpenAI(base_url=${json(baseUrl)}, api_key=${json(apiKey ?? "not-needed")})`,
          "reply = client.chat.completions.create(",
          `    model=${json(model)},`,
          `    messages=[{"role": "user", "content": "Hello"}],`,
          ")",
          "print(reply.choices[0].message.content)",
        ].join("\n"),
      };
    case "curl": {
      const body = json({
        model,
        messages: [{ role: "user", content: "Hello" }],
      }).replaceAll("'", "'\\''");
      return {
        steps: ["Paste into a terminal."],
        code: [
          `curl ${baseUrl}/chat/completions \\`,
          `  -H "Content-Type: application/json" \\`,
          ...(apiKey ? [`  -H "Authorization: Bearer ${apiKey}" \\`] : []),
          `  -d '${body}'`,
        ].join("\n"),
      };
    }
    case "javascript": {
      const auth = apiKey ? `, Authorization: ${json(`Bearer ${apiKey}`)}` : "";
      return {
        steps: ["Works in Node 18 or later, Bun and Deno."],
        code: [
          `const response = await fetch(${json(`${baseUrl}/chat/completions`)}, {`,
          `  method: "POST",`,
          `  headers: { "Content-Type": "application/json"${auth} },`,
          "  body: JSON.stringify({",
          `    model: ${json(model)},`,
          `    messages: [{ role: "user", content: "Hello" }],`,
          "  }),",
          "});",
          "const data = await response.json();",
          "console.log(data.choices[0].message.content);",
        ].join("\n"),
      };
    }
  }
}

/** Shows the first and last four characters, for a key on screen. */
export function maskKey(key: string): string {
  if (key.length <= 10) return "•".repeat(key.length);
  return `${key.slice(0, 3)}${"•".repeat(16)}${key.slice(-4)}`;
}

/** A model name for the snippets: the first one known, or a stand-in. */
export function defaultModelName(
  candidates: readonly (string | null | undefined)[],
): string {
  for (const name of candidates) {
    if (name && name.trim() !== "") return name;
  }
  return "your-model";
}
