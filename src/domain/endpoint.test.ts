import { describe, expect, it } from "vitest";
import { buildSample, sampleModelName } from "./endpoint";

const url = "http://127.0.0.1:8080/v1";

describe("buildSample", () => {
  it("puts the real address and model in each language", () => {
    for (const language of ["curl", "python", "javascript"] as const) {
      const sample = buildSample(language, url, "Qwen3-8B-Q6_K");
      expect(sample).toContain("http://127.0.0.1:8080/v1");
      expect(sample).toContain("Qwen3-8B-Q6_K");
    }
  });

  it("keeps a quote in a name from breaking the curl command", () => {
    expect(buildSample("curl", url, "it's")).toContain("it'\\''s");
  });
});

describe("sampleModelName", () => {
  it("takes the first name that is there", () => {
    expect(sampleModelName([null, "", "a", "b"])).toBe("a");
    expect(sampleModelName([])).toBe("your-model");
  });
});
