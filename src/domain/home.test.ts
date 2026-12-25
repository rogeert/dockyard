import { describe, expect, it } from "vitest";
import { hardwareLine } from "./home";
import type { SystemSample } from "./system";

const sample: SystemSample = {
  atMs: 0,
  cpuName: "AMD Ryzen 7",
  cpu: 5,
  memoryUsed: 1e9,
  memoryTotal: 32e9,
  diskFree: null,
  diskTotal: null,
  gpu: {
    name: "RTX 4070 Ti",
    load: 0,
    memoryUsed: 0,
    memoryTotal: 12 * 1024 ** 3,
    temperature: null,
  },
  serverMemory: null,
};

describe("hardwareLine", () => {
  it("names the processor, the GPU and the memory", () => {
    expect(hardwareLine(sample)).toBe(
      "AMD Ryzen 7, RTX 4070 Ti 12 GB, 32 GB RAM",
    );
  });
  it("leaves out what is unknown", () => {
    expect(hardwareLine({ ...sample, gpu: null, cpuName: "" })).toBe(
      "32 GB RAM",
    );
  });
});
