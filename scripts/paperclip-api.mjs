#!/usr/bin/env node

const [, , methodArg, pathArg, bodyArg] = process.argv;

function printUsage() {
  console.error(
    [
      "Usage:",
      "  paperclip-api.mjs GET /api/agents/me",
      "  paperclip-api.mjs POST /api/issues/<issueId>/comments '{\"body\":\"hello\"}'",
      "",
      "Reads PAPERCLIP_API_URL and PAPERCLIP_API_KEY from the environment.",
      "Avoids shell env expansion so Claude Code can call Paperclip APIs safely.",
    ].join("\n"),
  );
}

if (!methodArg || !pathArg) {
  printUsage();
  process.exit(2);
}

const method = methodArg.toUpperCase();
const apiBase = process.env.PAPERCLIP_API_URL;
const apiKey = process.env.PAPERCLIP_API_KEY;
const runId = process.env.PAPERCLIP_RUN_ID;

if (!apiBase) {
  console.error("Missing required env: PAPERCLIP_API_URL");
  process.exit(2);
}

if (!apiKey) {
  console.error("Missing required env: PAPERCLIP_API_KEY");
  process.exit(2);
}

const url = new URL(pathArg, apiBase.endsWith("/") ? apiBase : `${apiBase}/`);

let body = undefined;
if (bodyArg !== undefined) {
  try {
    body = JSON.parse(bodyArg);
  } catch (error) {
    console.error(`Invalid JSON body: ${error.message}`);
    process.exit(2);
  }
}

const headers = {
  Authorization: `Bearer ${apiKey}`,
  Accept: "application/json",
};

if (runId) {
  headers["X-Paperclip-Run-Id"] = runId;
}

if (body !== undefined) {
  headers["Content-Type"] = "application/json";
}

const response = await fetch(url, {
  method,
  headers,
  body: body === undefined ? undefined : JSON.stringify(body),
});

const text = await response.text();

if (text.length === 0) {
  if (!response.ok) {
    console.error(`HTTP ${response.status}`);
    process.exit(1);
  }
  process.exit(0);
}

try {
  const json = JSON.parse(text);
  process.stdout.write(`${JSON.stringify(json, null, 2)}\n`);
} catch {
  process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
}

if (!response.ok) {
  process.exit(1);
}
