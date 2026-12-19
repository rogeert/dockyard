import { describe, expect, it } from "vitest";
import {
  CHECK_EVERY_MS,
  checkIsDue,
  downloadShare,
  pendingUpdate,
  updateErrorMessage,
} from "./updates";

const update = { version: "0.2.0", notes: "", date: null };

describe("checkIsDue", () => {
  it("checks when never checked, or a day has passed", () => {
    expect(checkIsDue(null, 5)).toBe(true);
    expect(checkIsDue(0, CHECK_EVERY_MS - 1)).toBe(false);
    expect(checkIsDue(0, CHECK_EVERY_MS)).toBe(true);
  });
});

describe("downloadShare", () => {
  it("is a share of the known size, else null", () => {
    expect(
      downloadShare({ state: "downloading", update, received: 5, total: 10 }),
    ).toBe(0.5);
    expect(
      downloadShare({ state: "downloading", update, received: 5, total: null }),
    ).toBeNull();
    expect(downloadShare({ state: "idle" })).toBeNull();
  });
});

describe("pendingUpdate", () => {
  it("keeps the update through download and failure", () => {
    expect(pendingUpdate({ state: "available", update })).toBe(update);
    expect(pendingUpdate({ state: "failed", message: "x", update })).toBe(
      update,
    );
    expect(pendingUpdate({ state: "current", checkedAt: 1 })).toBeNull();
  });
});

describe("updateErrorMessage", () => {
  it("explains signature and network failures", () => {
    expect(
      updateErrorMessage(new Error("signature verification failed")),
    ).toMatch(/signature/);
    expect(updateErrorMessage("error sending request")).toMatch(/GitHub/);
    expect(updateErrorMessage(42)).toBe("The update failed.");
  });
});
