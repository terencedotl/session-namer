# Development and testing

[Back to README](../README.md)

## Setup and tests

```sh
npm install
npm run check
```

Pi SDK tests use simulated model responses to verify fixed and recurring checkpoints, templates, configuration overrides, manual-name protection, cancellation, invalid-response retries, and deduplication on reload. Additional tests cover turn counting, Unicode title length, and migration of existing configuration and naming records. Codex tests use actual hook commands with simulated lifecycle events and native naming-tool receipts to check checkpoints, deduplication, non-blocking failures, and configuration overrides. Claude Code tests cover fixed and recurring checkpoints, shared templates, manual-title protection, invalid requests, and bounded recovery.

## Local development

Run these commands from the repository root:

- Pi: `pi -e ./src/index.ts`.
- Codex: add the local repository as a marketplace with `codex plugin marketplace add "$PWD"`, then run `codex plugin add session-namer@session-namer`. Trust the lifecycle hooks before testing automatic naming.
- Claude Code: `claude --plugin-dir .`.

## Shared renderer

To invoke the shared renderer manually, supply only the model fields required by the template. The caller supplies `project` and `date`:

```sh
node src/codex.ts render <<'JSON'
{"config":{"template":"{icon} {project} | {summary}","maxLength":40},"context":{"project":"session-namer","date":"1127"},"fields":{"icon":"🔧","summary":"Fix naming logic"}}
JSON
```
