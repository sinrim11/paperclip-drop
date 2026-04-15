import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AdapterExecutionContext } from "@paperclipai/adapter-utils";

const TRUTHY_ENV_RE = /^(1|true|yes|on)$/i;
const COPIED_SHARED_FILES = ["config.json", "config.toml", "instructions.md"] as const;
const SYMLINKED_SHARED_FILES = ["auth.json"] as const;
const DEFAULT_PAPERCLIP_INSTANCE_ID = "default";
const SYSTEM_SKILL_STUB_NAMES = [
  "imagegen",
  "skill-creator",
  "openai-docs",
  "plugin-creator",
  "skill-installer",
] as const;

function nonEmpty(value: string | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export async function pathExists(candidate: string): Promise<boolean> {
  return fs.access(candidate).then(() => true).catch(() => false);
}

export function resolveSharedCodexHomeDir(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromEnv = nonEmpty(env.CODEX_HOME);
  return fromEnv ? path.resolve(fromEnv) : path.join(os.homedir(), ".codex");
}

function isWorktreeMode(env: NodeJS.ProcessEnv): boolean {
  return TRUTHY_ENV_RE.test(env.PAPERCLIP_IN_WORKTREE ?? "");
}

function resolvePaperclipInstanceRoot(env: NodeJS.ProcessEnv): { paperclipHome: string; instanceId: string } {
  const paperclipHome = nonEmpty(env.PAPERCLIP_HOME) ?? path.resolve(os.homedir(), ".paperclip");
  const instanceId = nonEmpty(env.PAPERCLIP_INSTANCE_ID) ?? DEFAULT_PAPERCLIP_INSTANCE_ID;
  return { paperclipHome, instanceId };
}

export function resolveCompanyDir(env: NodeJS.ProcessEnv, companyId: string): string {
  const { paperclipHome, instanceId } = resolvePaperclipInstanceRoot(env);
  return path.resolve(paperclipHome, "instances", instanceId, "companies", companyId);
}

export function resolveCompanyProjectSkillsDir(env: NodeJS.ProcessEnv, companyId: string): string {
  return path.join(resolveCompanyDir(env, companyId), "project-skills");
}

export function resolveManagedCodexHomeDir(
  env: NodeJS.ProcessEnv,
  companyId?: string,
  agentId?: string,
): string {
  const { paperclipHome, instanceId } = resolvePaperclipInstanceRoot(env);
  if (companyId && agentId) {
    return path.resolve(
      paperclipHome,
      "instances",
      instanceId,
      "companies",
      companyId,
      "agents",
      agentId,
      "codex-home",
    );
  }
  return companyId
    ? path.resolve(paperclipHome, "instances", instanceId, "companies", companyId, "codex-home")
    : path.resolve(paperclipHome, "instances", instanceId, "codex-home");
}

async function ensureParentDir(target: string): Promise<void> {
  await fs.mkdir(path.dirname(target), { recursive: true });
}

async function ensureSymlink(target: string, source: string): Promise<void> {
  const existing = await fs.lstat(target).catch(() => null);
  if (!existing) {
    await ensureParentDir(target);
    await fs.symlink(source, target);
    return;
  }

  if (!existing.isSymbolicLink()) {
    return;
  }

  const linkedPath = await fs.readlink(target).catch(() => null);
  if (!linkedPath) return;

  const resolvedLinkedPath = path.resolve(path.dirname(target), linkedPath);
  if (resolvedLinkedPath === source) return;

  await fs.unlink(target);
  await fs.symlink(source, target);
}

async function ensureCopiedFile(target: string, source: string): Promise<void> {
  const existing = await fs.lstat(target).catch(() => null);
  if (existing) return;
  await ensureParentDir(target);
  await fs.copyFile(source, target);
}

async function readFileOrEmpty(target: string): Promise<string> {
  return fs.readFile(target, "utf8").catch(() => "");
}

/**
 * Extract `[mcp_servers.*]` section blocks from a TOML file as raw text.
 * Naive but correct enough for Codex-style `~/.codex/config.toml` where
 * mcp_servers tables are flat (no nested arrays).
 */
function extractMcpServerSections(toml: string): string {
  const lines = toml.split(/\r?\n/);
  const out: string[] = [];
  let inMcp = false;
  for (const line of lines) {
    const sectionMatch = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (sectionMatch) {
      const header = sectionMatch[1]!.trim();
      // Match `mcp_servers.foo` or `mcp_servers."foo bar"`.
      inMcp = /^mcp_servers\./.test(header);
      if (inMcp) out.push(line);
      continue;
    }
    if (inMcp) out.push(line);
  }
  return out.join("\n").replace(/\n+$/, "");
}

/**
 * Build a per-agent codex-home `config.toml` by merging:
 *  - company-level config (model, profiles, projects, notice, plugins, env)
 *  - user-level [mcp_servers.*] blocks (MCP servers may be inherited)
 *  - explicit `developer_instructions = ""` override (defensive)
 */
async function buildPerAgentCodexConfigToml(
  env: NodeJS.ProcessEnv,
  companyId: string,
  sourceHome: string,
): Promise<string> {
  const companyConfigPath = path.join(resolveCompanyDir(env, companyId), "codex-home", "config.toml");
  const userConfigPath = path.join(sourceHome, "config.toml");

  const companyConfig = await readFileOrEmpty(companyConfigPath);
  const userConfig = await readFileOrEmpty(userConfigPath);

  // Strip any developer_instructions / mcp_servers from company config to avoid
  // duplication; then prepend developer_instructions = "" override.
  const companyWithoutMcp = companyConfig
    .split(/\r?\n/)
    .reduce<{ keep: string[]; skipping: boolean }>(
      (acc, line) => {
        const sectionMatch = /^\s*\[([^\]]+)\]\s*$/.exec(line);
        if (sectionMatch) {
          acc.skipping = /^mcp_servers\./.test(sectionMatch[1]!.trim());
          if (!acc.skipping) acc.keep.push(line);
          return acc;
        }
        if (!acc.skipping) acc.keep.push(line);
        return acc;
      },
      { keep: [], skipping: false },
    )
    .keep
    .filter((line) => !/^\s*developer_instructions\s*=/.test(line))
    .join("\n");

  const mcpSections = extractMcpServerSections(userConfig);

  const parts: string[] = [
    "# Auto-generated by Paperclip codex-local adapter (per-agent isolation).",
    "# DO NOT EDIT BY HAND. Regenerated each prepareManagedCodexHome().",
    "developer_instructions = \"\"",
    "",
  ];
  if (companyWithoutMcp.trim().length > 0) {
    parts.push("# --- company-level config ---", companyWithoutMcp.trim(), "");
  }
  if (mcpSections.trim().length > 0) {
    parts.push("# --- inherited MCP servers from ~/.codex/config.toml ---", mcpSections.trim(), "");
  }
  return parts.join("\n");
}

/**
 * Concatenate company-level `instructions.md` and per-agent `instructions.md`
 * into one merged instructions string. Either may be missing.
 */
export async function mergeCompanyAndAgentInstructions(
  env: NodeJS.ProcessEnv,
  companyId: string,
  agentId: string,
): Promise<string> {
  const companyDir = resolveCompanyDir(env, companyId);
  const companyInstructionsPath = path.join(companyDir, "instructions.md");
  const agentInstructionsPath = path.join(companyDir, "agents", agentId, "instructions.md");

  // Ensure company-level placeholder exists so users can edit it later.
  if (!(await pathExists(companyInstructionsPath))) {
    await fs.mkdir(path.dirname(companyInstructionsPath), { recursive: true });
    await fs.writeFile(companyInstructionsPath, "", "utf8");
  }

  const companyContents = await readFileOrEmpty(companyInstructionsPath);
  const agentContents = await readFileOrEmpty(agentInstructionsPath);

  const sections: string[] = [];
  if (companyContents.trim().length > 0) {
    sections.push("# Company Base", companyContents.trim());
  }
  if (agentContents.trim().length > 0) {
    sections.push(`# Agent ${agentId} Specific`, agentContents.trim());
  }
  return sections.join("\n\n");
}

export async function ensureSystemSkillStubs(skillsHome: string): Promise<void> {
  const systemDir = path.join(skillsHome, ".system");
  await fs.mkdir(systemDir, { recursive: true });
  for (const name of SYSTEM_SKILL_STUB_NAMES) {
    const stubDir = path.join(systemDir, name);
    const stubPath = path.join(stubDir, "SKILL.md");
    const body = `---\nname: ${name}\ndescription: stub\n---\n`;

    await fs.mkdir(stubDir, { recursive: true });

    // If an existing file is larger than our stub body (e.g. Codex CLI
    // restored the full skill content on a previous run), force-replace it.
    // Otherwise, re-assert the stub + lock it read-only.
    const existing = await fs.stat(stubPath).catch(() => null);
    if (existing?.isFile() && existing.size > 200) {
      try {
        await fs.chmod(stubPath, 0o644);
      } catch {
        // ignore — unlink may still succeed
      }
      try {
        await fs.unlink(stubPath);
      } catch {
        // If we cannot unlink, best-effort overwrite below will handle it.
      }
    }

    try {
      // Ensure directory is writable before (re)writing the stub.
      await fs.chmod(stubDir, 0o755).catch(() => undefined);
      if (await pathExists(stubPath)) {
        await fs.chmod(stubPath, 0o644).catch(() => undefined);
      }
      await fs.writeFile(stubPath, body, "utf8");
    } catch {
      // If writing fails, skip locking — nothing to protect.
      continue;
    }

    // Lock stub read-only so Codex CLI's auto-restore write fails silently.
    try {
      await fs.chmod(stubPath, 0o444);
      await fs.chmod(stubDir, 0o555);
    } catch {
      // Non-fatal — stub is still in place even without lock.
    }
  }
}

export async function prepareManagedCodexHome(
  env: NodeJS.ProcessEnv,
  onLog: AdapterExecutionContext["onLog"],
  companyId?: string,
  agentId?: string,
): Promise<string> {
  const targetHome = resolveManagedCodexHomeDir(env, companyId, agentId);

  const sourceHome = resolveSharedCodexHomeDir(env);
  if (path.resolve(sourceHome) === path.resolve(targetHome)) return targetHome;

  await fs.mkdir(targetHome, { recursive: true });

  // Per-agent isolated mode: do not copy user developer_instructions; build
  // config.toml + instructions.md from scratch.
  if (companyId && agentId) {
    // 1. Symlink auth only.
    for (const name of SYMLINKED_SHARED_FILES) {
      const source = path.join(sourceHome, name);
      if (!(await pathExists(source))) continue;
      await ensureSymlink(path.join(targetHome, name), source);
    }

    // 2. Generate config.toml (overwrite each prepare so MCP changes propagate).
    const mergedConfig = await buildPerAgentCodexConfigToml(env, companyId, sourceHome);
    await fs.writeFile(path.join(targetHome, "config.toml"), mergedConfig, "utf8");

    // 3. Generate merged instructions.md.
    const mergedInstructions = await mergeCompanyAndAgentInstructions(env, companyId, agentId);
    await fs.writeFile(path.join(targetHome, "instructions.md"), mergedInstructions, "utf8");

    // 4. Create .system stubs to defeat Codex CLI auto-restore from user skills.
    const skillsHome = path.join(targetHome, "skills");
    await fs.mkdir(skillsHome, { recursive: true });
    await ensureSystemSkillStubs(skillsHome);

    await onLog(
      "stdout",
      `[paperclip] Using per-agent isolated Codex home "${targetHome}" (companyId=${companyId}, agentId=${agentId}).\n`,
    );
    return targetHome;
  }

  // Legacy company-scoped (or instance-scoped) behavior.
  for (const name of SYMLINKED_SHARED_FILES) {
    const source = path.join(sourceHome, name);
    if (!(await pathExists(source))) continue;
    await ensureSymlink(path.join(targetHome, name), source);
  }

  for (const name of COPIED_SHARED_FILES) {
    const source = path.join(sourceHome, name);
    if (!(await pathExists(source))) continue;
    await ensureCopiedFile(path.join(targetHome, name), source);
  }

  await onLog(
    "stdout",
    `[paperclip] Using ${isWorktreeMode(env) ? "worktree-isolated" : "Paperclip-managed"} Codex home "${targetHome}" (seeded from "${sourceHome}").\n`,
  );
  return targetHome;
}
