---
title: Claude Local
summary: Claude Code local adapter setup and configuration
---

The `claude_local` adapter runs Anthropic's Claude Code CLI locally. It supports session persistence, skills injection, and structured output parsing.

## Shell Safety Compatibility

`claude_local` has one important runtime-specific difference from other local adapters:

- The normal Paperclip API examples use shell env expansion such as `$PAPERCLIP_API_URL` and `$PAPERCLIP_API_KEY`
- Claude Code's Bash tool may reject those commands with shell-safety errors such as `Contains simple_expansion`
- This affects `claude_local` specifically; the same `curl` examples are usually fine in a normal shell, `codex_local`, or server-side scripts

### What this means

The official Paperclip API pattern is still valid:

```sh
curl -sS "$PAPERCLIP_API_URL/api/agents/me" \
  -H "Authorization: Bearer $PAPERCLIP_API_KEY"
```

However, inside `claude_local`, prefer the file-based helper instead of inline Bash expansion:

```sh
/Users/sung-kyu/paperclip/scripts/paperclip-api.mjs GET /api/agents/me
/Users/sung-kyu/paperclip/scripts/paperclip-api.mjs GET /api/agents/me/inbox-lite
```

The helper reads `PAPERCLIP_API_URL`, `PAPERCLIP_API_KEY`, and `PAPERCLIP_RUN_ID` from the environment internally, so Claude does not need to expand them in the shell command itself.

### Recommended rule

- `claude_local`: prefer `paperclip-api.mjs`
- `codex_local` / normal shell / backend scripts: official `curl` examples are acceptable

### Also avoid

Inside `claude_local`, avoid these patterns when possible:

- `echo $PAPERCLIP_TASK_ID`
- `printenv | grep PAPERCLIP_`
- `python -c '...'` or `node -e '...'` one-liners that inline auth/env logic

When custom logic is required, prefer a file-based script or a non-Bash tool path over long inline shell snippets.

## Prerequisites

- Claude Code CLI installed (`claude` command available)
- `ANTHROPIC_API_KEY` set in the environment or agent config

## Configuration Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `cwd` | string | Yes | Working directory for the agent process (absolute path; created automatically if missing when permissions allow) |
| `model` | string | No | Claude model to use (e.g. `claude-opus-4-6`) |
| `promptTemplate` | string | No | Prompt used for all runs |
| `env` | object | No | Environment variables (supports secret refs) |
| `timeoutSec` | number | No | Process timeout (0 = no timeout) |
| `graceSec` | number | No | Grace period before force-kill |
| `maxTurnsPerRun` | number | No | Max agentic turns per heartbeat (defaults to `300`) |
| `dangerouslySkipPermissions` | boolean | No | Skip permission prompts (default: `true`); required for headless runs where interactive approval is impossible |

## Prompt Templates

Templates support `{{variable}}` substitution:

| Variable | Value |
|----------|-------|
| `{{agentId}}` | Agent's ID |
| `{{companyId}}` | Company ID |
| `{{runId}}` | Current run ID |
| `{{agent.name}}` | Agent's name |
| `{{company.name}}` | Company name |

## Session Persistence

The adapter persists Claude Code session IDs between heartbeats. On the next wake, it resumes the existing conversation so the agent retains full context.

Session resume is cwd-aware: if the agent's working directory changed since the last run, a fresh session starts instead.

If resume fails with an unknown session error, the adapter automatically retries with a fresh session.

## Skills Injection

The adapter creates a temporary directory with symlinks to Paperclip skills and passes it via `--add-dir`. This makes skills discoverable without polluting the agent's working directory.

For manual local CLI usage outside heartbeat runs (for example running as `claudecoder` directly), use:

```sh
pnpm paperclipai agent local-cli claudecoder --company-id <company-id>
```

This installs Paperclip skills in `~/.claude/skills`, creates an agent API key, and prints shell exports to run as that agent.

## Environment Test

Use the "Test Environment" button in the UI to validate the adapter config. It checks:

- Claude CLI is installed and accessible
- Working directory is absolute and available (auto-created if missing and permitted)
- API key/auth mode hints (`ANTHROPIC_API_KEY` vs subscription login)
- A live hello probe (`claude --print - --output-format stream-json --verbose` with prompt `Respond with hello.`) to verify CLI readiness

## Troubleshooting

### `Contains simple_expansion`

If a run log shows a shell safety error like `Contains simple_expansion`, the usual cause is an inline Bash command that contains `$PAPERCLIP_*` expansion.

Preferred fix:

```sh
/Users/sung-kyu/paperclip/scripts/paperclip-api.mjs GET /api/agents/me
```

Do not try to force the same call through:

```sh
curl -sS "$PAPERCLIP_API_URL/api/agents/me" \
  -H "Authorization: Bearer $PAPERCLIP_API_KEY"
```

when the call is being executed by Claude Code's Bash tool.
