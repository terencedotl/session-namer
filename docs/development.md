# Development and testing

[Back to README](../README.md)

## Setup and tests

```sh
npm install
npm run check
```

Pi SDK tests use simulated model responses to verify fixed and recurring checkpoints, templates, configuration overrides, manual-name protection, cancellation, invalid-response retries, session-id routing, length-truncated retries, and deduplication on reload. Additional tests cover turn counting, Unicode title length, and migration of existing configuration and naming records. Codex tests use actual hook commands with simulated lifecycle events and native naming-tool receipts to check checkpoints, deduplication, non-blocking failures, and configuration overrides. DeepSeek Harness tests exercise the DSH bundle plugin against simulated DSH sessions and the controlled Orca host fixture, including resumed sessions, subagent filtering, session routing, manual-title protection, and retry behavior. Host tests replace the Orca and Herdr executables with controlled fixtures to verify exact targeting, checkpoint confirmation, failure recovery, and protection of custom labels. Claude Code tests cover fixed and recurring checkpoints, shared templates, manual-title protection, invalid requests, and bounded recovery. OpenCode tests exercise plugin hooks and the title tool against a simulated server context, covering request-scoped instruction injection, native title suppression, title confirmation, manual-title protection, idle retry cleanup, child-session filtering, configuration precedence, and the package's `./server` export.

## Local development

Run these commands from the repository root:

- Pi: `pi -e ./src/index.ts`.
- Codex: add the local repository as a marketplace with `codex plugin marketplace add "$PWD"`, then run `codex plugin add session-namer@session-namer`. Trust the lifecycle hooks before testing automatic naming.
- DeepSeek Harness (dsh): run `npm run build:dsh` to compile the bundle entry points into `dsh/`, then link the checkout into the Orca ACP profile with `dsh plugin --profile acp add "$PWD"`. Start a new Orca Chat or reopen a DSH conversation so the profile reloads; `dsh --profile acp --dump-config` should list the `terencel-session-namer` row.
- Claude Code: `claude --plugin-dir .`.
- OpenCode: add the checkout directory to `plugins` in `~/.config/opencode/opencode.json` (or `opencode.jsonc`), reload or restart OpenCode, and edit `~/.config/opencode/terencel-session-namer.json` or `.opencode/terencel-session-namer.json` for configuration.

## Antigravity local smoke test

Run from the repository root. The temporary workspace loads the same files that ship in the npm package.

```sh
test_dir=$(mktemp -d)
archive=$(npm pack --silent --pack-destination "$test_dir")
plugin_dir="$test_dir/.agents/plugins/session-namer"
mkdir -p "$plugin_dir"
tar -xzf "$test_dir/$archive" --strip-components=1 -C "$plugin_dir"
printf '%s\n' '{"renameAt":[1],"renameEvery":0}' > "$test_dir/.agents/terencel-session-namer.json"
agy plugin validate --strict "$plugin_dir"
cd "$test_dir"
agy
```

Ask a short question and request the Session Namer title suggestion. Allow the local title tool if prompted. Confirm that the reply includes a title suggestion. Apply it with `/rename <title>` and verify the title in `/resume`. Send another prompt to confirm that the first checkpoint does not trigger again.

## Shared renderer

To invoke the shared renderer manually, supply only the model fields required by the template. The caller supplies `project` and `date`:

```sh
node src/codex.ts render <<'JSON'
{"config":{"template":"{icon} {project} | {summary}","maxLength":40},"context":{"project":"session-namer","date":"1127"},"fields":{"icon":"🔧","summary":"Fix naming logic"}}
JSON
```
