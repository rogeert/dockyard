export const SAMPLE_LANGUAGES = ["curl", "python", "javascript"] as const;
export type SampleLanguage = (typeof SAMPLE_LANGUAGES)[number];

export const SAMPLE_LABELS: Record<SampleLanguage, string> = {
  curl: "curl",
  python: "Python",
  javascript: "JavaScript",
};

/** A model name to put in examples: the first one known, or a stand-in. */
export function sampleModelName(
  candidates: readonly (string | null | undefined)[],
): string {
  for (const name of candidates) {
    if (name && name.trim() !== "") return name;
  }
  return "your-model";
}

/** A request to the chat completions route, in the chosen language. */
export function buildSample(
  language: SampleLanguage,
  baseUrl: string,
  model: string,
): string {
  const name = JSON.stringify(model);
  switch (language) {
    case "curl":
      return [
        `curl ${baseUrl}/chat/completions \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '${JSON.stringify({ model, messages: [{ role: "user", content: "Hello" }] }).replaceAll("'", "'\\''")}'`,
      ].join("\n");
    case "python":
      return [
        "from openai import OpenAI",
        "",
        `client = OpenAI(base_url=${JSON.stringify(baseUrl)}, api_key="not-needed")`,
        "reply = client.chat.completions.create(",
        `    model=${name},`,
        `    messages=[{"role": "user", "content": "Hello"}],`,
        ")",
        "print(reply.choices[0].message.content)",
      ].join("\n");
    case "javascript":
      return [
        `const response = await fetch(${JSON.stringify(`${baseUrl}/chat/completions`)}, {`,
        `  method: "POST",`,
        `  headers: { "Content-Type": "application/json" },`,
        "  body: JSON.stringify({",
        `    model: ${name},`,
        `    messages: [{ role: "user", content: "Hello" }],`,
        "  }),",
        "});",
        "const data = await response.json();",
        "console.log(data.choices[0].message.content);",
      ].join("\n");
  }
}
