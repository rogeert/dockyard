import { describe, expect, it } from "vitest";
import {
  CLIENT_APPS,
  clientSetup,
  defaultModelName,
  isClientApp,
  maskKey,
} from "./clients";

const target = {
  baseUrl: "http://192.168.1.24:8080/v1",
  model: "qwen3-14b",
  apiKey: null,
};

describe("clientSetup", () => {
  it("fills in the address and model for every app", () => {
    for (const app of CLIENT_APPS) {
      const { code, steps } = clientSetup(app, target);
      expect(code).toContain("http://192.168.1.24:8080/v1");
      expect(steps.length).toBeGreaterThan(0);
      if (app !== "openwebui") expect(code).toContain("qwen3-14b");
    }
  });

  it("adds the key only when the server needs one", () => {
    const withKey = { ...target, apiKey: "dk-secret" };
    for (const app of CLIENT_APPS) {
      expect(clientSetup(app, withKey).code).toContain("dk-secret");
    }
    expect(clientSetup("curl", target).code).not.toContain("Authorization");
    expect(clientSetup("continue", target).code).not.toContain("apiKey");
  });

  it("keeps a quote in a model name from breaking the curl command", () => {
    const code = clientSetup("curl", { ...target, model: "it's" }).code;
    expect(code).toContain("it'\\''s");
  });
});

describe("isClientApp", () => {
  it("accepts known apps only", () => {
    expect(isClientApp("cursor")).toBe(true);
    expect(isClientApp("emacs")).toBe(false);
  });
});

describe("maskKey", () => {
  it("keeps the prefix and last four characters", () => {
    expect(maskKey("dk-7Qm2v9XcLr4pT8sNw3Fz")).toBe(`dk-${"•".repeat(16)}w3Fz`);
    expect(maskKey("short")).toBe("•••••");
  });
});

describe("defaultModelName", () => {
  it("takes the first usable name", () => {
    expect(defaultModelName([null, " ", "qwen", "llama"])).toBe("qwen");
  });

  it("falls back to a stand-in", () => {
    expect(defaultModelName([undefined, null])).toBe("your-model");
  });
});
