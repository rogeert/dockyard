import { expect, it } from "vitest";
import { installProgress } from "./updates";

it("reports progress once the size is known", () => {
  expect(installProgress(5, 10)).toBe(0.5);
  expect(installProgress(20, 10)).toBe(1);
  expect(installProgress(5, 0)).toBeNull();
});
