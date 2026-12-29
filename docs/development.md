# Development and testing

[Back to README](../README.md)

## Setup and tests

```sh
npm install
npm run check
```

Pi SDK tests use simulated model responses to verify fixed and recurring checkpoints, templates, configuration overrides, manual-name protection, cancellation, invalid-response retries, session-id routing, length-truncated retries, and deduplication on reload. Additional tests cover turn counting, Unicode title length, and migration of existing configuration and naming records. Codex tests use actual hook commands with simulated lifecycle events and native naming-tool receipts to check checkpoints, deduplication, non-blocking failures, and configuration overrides. DeepSeek Harness tests exercise the DSH bundle plugin against simulated DSH sessions and the controlled Orca host fixture, including resumed sessions, subagent filtering, session routing, manual-title protection, and retry behavior. Host tests replace the Orca and Herdr executables with controlled fixtures to verify exact targeting, checkpoint confirmation, failure recovery, and protection of custom labels. Claude Code tests cover fixed and recurring checkpoints, shared templates, manual-title protection, invalid requests, and bounded recovery. OpenCode tests exercise plugin hooks and the title tool against a simulated server context, covering request-scoped instruction injection, native title suppression, title confirmation, manual-title protection, idle retry cleanup, child-session filtering, configuration precedence, and the package's `./server` export.

## Host compatibility checks

Use a separate profile for each client. The model responses in these checks come from local fixtures. Orca label tests use a controlled CLI that returns branch metadata and confirms writes.

| Host | Verified behavior |
| --- | --- |
| Pi 1.1.0 through 1.12.0 | The SDK suite covers each minor line. CLI checks load the local package, send prompts, and read the pending and confirmed checkpoints. Pi 1.1.0 exposes the cancellation flag on settled runs. |
| Pi Roam 1.11.0 and 1.12.0 | Both local servers load the worker, enable it by default and resolve the three required plugins. |
| DSH 0.3.0-rc.2, 0.3.0-rc.4, 0.3.0-rc.5 and 0.4.0-rc.1 | Install the bundle without an exemption. Six ACP turns with first-turn and recurring naming produce two confirmed writes and preserve a manual branch label at turn six. |
| Codex 0.179.0 and 0.180.0 | A local marketplace install exposes all four lifecycle hooks through the app server. Native title writes depend on the current client's naming tool. |
| Claude Code 2.1.332 and 2.1.358 | The client runs the prompt hook. The naming script writes a temporary session title through the pinned Agent SDK and confirms the metadata. |
| OpenCode 2.5.0, 2.6.6 and 2.6.7 | The local server loads the plugin. A scripted model invokes the title tool through Code Mode and the session list returns the expected title. |
| Antigravity CLI 1.5.25 and 1.6.4 | Strict validation succeeds. Both clients install and enable the hooks, skill and MCP server. |

To reproduce the Pi title conflict, load a title extension that sets the Pi name on turn one, then complete a second prompt in an untitled local Orca Bot branch. With the default schedule, the Pi name must stay unchanged and the branch must receive its own label. Set a custom label before the fourth turn. The next status check must report a protected host and a pending fourth checkpoint.

## Local development

### Codex marketplace bundle

Edit the TypeScript sources in `src/`, run `npm run build:codex`, and commit the generated `codex/src/` files. Git marketplace installs do not run a build. `npm run check` compares the committed files with a clean build and, when Codex is installed, tests native hook approval across reinstalls in a temporary `CODEX_HOME`.

Version `codex/.codex-plugin/plugin.json` independently. Bump it only when shipping a change to the Codex bundle. Keep the package version, other agents, release notes and repository metadata outside `codex/`. A change to any file inside that directory can require hook review. The root `.codex-plugin/` manifest remains available for direct package installs.

### Local clients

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
