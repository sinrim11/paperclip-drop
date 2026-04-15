import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AdapterExecutionContext } from "@paperclipai/adapter-utils";

const DEFAULT_PAPERCLIP_INSTANCE_ID = "default";
const SYMLINKED_SHARED_FILES = [".credentials.json"] as const;

function nonEmpty(value: string | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export async function pathExists(candidate: string): Promise<boolean> {
  return fs.access(candidate).then(() => true).catch(() => false);
}

export function resolveSharedClaudeConfigDir(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromEnv = nonEmpty(env.CLAUDE_CONFIG_DIR);
  return fromEnv ? path.resolve(fromEnv) : path.join(os.homedir(), ".claude");
}

function resolvePaperclipInstanceRoot(env: NodeJS.ProcessEnv): { paperclipHome: string; instanceId: string } {
  const paperclipHome = nonEmpty(env.PAPERCLIP_HOME) ?? path.resolve(os.homedir(), ".paperclip");
  const instanceId = nonEmpty(env.PAPERCLIP_INSTANCE_ID) ?? DEFAULT_PAPERCLIP_INSTANCE_ID;
  return { paperclipHome, instanceId };
}

export function resolveManagedClaudeConfigDir(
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
      "claude-config",
    );
  }
  return companyId
    ? path.resolve(paperclipHome, "instances", instanceId, "companies", companyId, "claude-config")
    : path.resolve(paperclipHome, "instances", instanceId, "claude-config");
}

async function ensureSymlink(target: string, source: string): Promise<void> {
  const existing = await fs.lstat(target).catch(() => null);
  if (!existing) {
    await fs.mkdir(path.dirname(target), { recursive: true });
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

/**
 * Prepare a per-agent isolated Claude config directory. This gives each agent its own
 * CLAUDE_CONFIG_DIR so that auth tokens, settings, and runtime state do not bleed
 * between agents while still inheriting shared auth credentials via symlink.
 *
 * Returns the effective CLAUDE_CONFIG_DIR path to set in the agent environment.
 */
export async function prepareManagedClaudeConfigDir(
  env: NodeJS.ProcessEnv,
  onLog: AdapterExecutionContext["onLog"],
  companyId?: string,
  agentId?: string,
): Promise<string> {
  const targetDir = resolveManagedClaudeConfigDir(env, companyId, agentId);
  const sourceDir = resolveSharedClaudeConfigDir(env);

  if (path.resolve(sourceDir) === path.resolve(targetDir)) return targetDir;

  await fs.mkdir(targetDir, { recursive: true });

  // Symlink shared credential files so login state is shared.
  for (const name of SYMLINKED_SHARED_FILES) {
    const source = path.join(sourceDir, name);
    if (!(await pathExists(source))) continue;
    await ensureSymlink(path.join(targetDir, name), source);
  }

  const label = companyId && agentId
    ? `per-agent isolated Claude config dir "${targetDir}" (companyId=${companyId}, agentId=${agentId})`
    : `Paperclip-managed Claude config dir "${targetDir}"`;

  await onLog("stdout", `[paperclip] Using ${label}.\n`);
  return targetDir;
}
