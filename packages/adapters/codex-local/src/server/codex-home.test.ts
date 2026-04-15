import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureSystemSkillStubs } from "./codex-home.js";

const STUB_NAMES = [
  "imagegen",
  "skill-creator",
  "openai-docs",
  "plugin-creator",
  "skill-installer",
] as const;

describe("ensureSystemSkillStubs", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "codex-home-stub-"));
  });

  afterEach(async () => {
    // Best-effort chmod + remove (stubs are 0o444 / 0o555 after the call).
    for (const name of STUB_NAMES) {
      const stubDir = path.join(tmpDir, ".system", name);
      await fs.chmod(stubDir, 0o755).catch(() => undefined);
      const stubPath = path.join(stubDir, "SKILL.md");
      await fs.chmod(stubPath, 0o644).catch(() => undefined);
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("writes stub files that are <=200 bytes", async () => {
    await ensureSystemSkillStubs(tmpDir);
    for (const name of STUB_NAMES) {
      const stubPath = path.join(tmpDir, ".system", name, "SKILL.md");
      const stat = await fs.stat(stubPath);
      expect(stat.size).toBeGreaterThan(0);
      expect(stat.size).toBeLessThanOrEqual(200);
    }
  });

  it("is idempotent across repeated calls", async () => {
    await ensureSystemSkillStubs(tmpDir);
    await ensureSystemSkillStubs(tmpDir);
    for (const name of STUB_NAMES) {
      const stubPath = path.join(tmpDir, ".system", name, "SKILL.md");
      const stat = await fs.stat(stubPath);
      expect(stat.size).toBeLessThanOrEqual(200);
    }
  });

  it("replaces oversized files left over from a previous Codex run", async () => {
    // First establish stubs normally.
    await ensureSystemSkillStubs(tmpDir);

    // Simulate Codex CLI overwriting one stub with full content.
    const victim = path.join(tmpDir, ".system", "imagegen", "SKILL.md");
    const victimDir = path.dirname(victim);
    await fs.chmod(victimDir, 0o755);
    await fs.chmod(victim, 0o644);
    const bigContent = "x".repeat(5000);
    await fs.writeFile(victim, bigContent, "utf8");
    expect((await fs.stat(victim)).size).toBe(5000);

    // Re-run should shrink it back to a stub.
    await ensureSystemSkillStubs(tmpDir);
    const after = await fs.stat(victim);
    expect(after.size).toBeLessThanOrEqual(200);
  });
});
