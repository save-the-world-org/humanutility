import { describe, expect, it } from "vitest";
import { classifyError } from "./protocol";

describe("classifyError", () => {
  it.each([
    { name: "RangeError", error: new RangeError("Array buffer allocation failed"), want: "memory" },
    { name: "wasm out of memory", error: new Error("Aborted(OOM). out of memory"), want: "memory" },
    { name: "plain string bad_alloc", error: "std::bad_alloc", want: "memory" },
    { name: "other error", error: new Error("no 2d context"), want: "unknown" },
    { name: "non-error value", error: 42, want: "unknown" },
  ])("$name → $want", ({ error, want }) => {
    expect(classifyError(error)).toBe(want);
  });
});
