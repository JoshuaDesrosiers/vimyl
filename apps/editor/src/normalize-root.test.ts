import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeRoot } from "../normalize-root";

describe("normalizeRoot", () => {
  it("upper-cases a Windows drive letter, even for a path that does not exist", () => {
    expect(normalizeRoot("c:\\griddle-does-not-exist\\apps\\editor")).toMatch(/^C:/);
    expect(normalizeRoot("c:\\griddle-does-not-exist\\apps\\editor")).toContain("griddle-does-not-exist");
  });

  it("is idempotent and returns the same spelling for any casing of the drive letter", () => {
    const dir = mkdtempSync(join(tmpdir(), "griddle-norm-"));
    try {
      const once = normalizeRoot(dir);
      expect(normalizeRoot(once)).toBe(once);
      expect(normalizeRoot(dir.replace(/^[A-Z]:/, (d) => d.toLowerCase()))).toBe(once);
      expect(normalizeRoot(dir.replace(/^[a-z]:/, (d) => d.toUpperCase()))).toBe(once);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("leaves a path without a drive letter alone", () => {
    expect(normalizeRoot("/griddle-does-not-exist/x")).toBe("/griddle-does-not-exist/x");
  });
});