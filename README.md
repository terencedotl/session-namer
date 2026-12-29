# Session Namer

English | [简体中文](README_zh.md)

[v0.10.1 on npm](https://www.npmjs.com/package/@terencel/session-namer/v/0.10.1) · [Changelog](CHANGELOG.md)

Automatic session naming for Pi, Pi Roam, Codex, OpenCode, DeepSeek Harness (dsh), and Claude Code, plus checkpoint-based title suggestions for Antigravity.

Example: `🔧 Dev | Auto-name`

## Features

- Rename at specific conversation checkpoints or recurring intervals.
- Customize title templates with semantic icons, task, summary, category, progress, project, and date.
- Set the naming language and a Unicode-aware title-length limit.
- Override settings per project and protect detected manual titles.

## Installation

Session Namer requires Node.js 22.19.0 or later. Each host also has its own runtime requirements. To avoid duplicate model requests, enable one automatic naming plugin per session.

### Pi

Supports Pi 1.1.0 through 1.x. For an Orca Bot, install the plugin in the Pi profile that the Bot uses.

```sh
pi install npm:@terencel/session-namer
```

Run `/reload` in an existing session. New sessions load the plugin automatically.

If migrating from the previous package `@terencel/pi-session-namer`, first run `pi remove npm:@terencel/pi-session-namer`. Existing settings and naming records remain compatible. Remove a local-path installation of the same plugin before installing the npm version.

### Pi Roam

Install the Harness worker plugin in the running Pi where you want it enabled. Session Namer supports the Pi Roam v1 worker API from 1.10.0. Pi Roam 1.11.0 and 1.12.0 both loaded and enabled the local package. The running Pi's Node distribution needs npm for an npm source. If it lacks npm, use the [published-package folder installation](roam/README.md#macos-app).

```sh
pi-roam --pi default plugin install npm:@terencel/session-namer
```

Use `--pi` to select a named Pi or `--dir` to select a Pi by its directory. The plugin ID is `terencel.session-namer`. It is enabled by default in the selected Pi. The current session's main agent uses the standard title template at the first and every third user message. The worker checks Rename permission, uses Pi Roam's native rename tool, and preserves custom titles. Restoring the last generated title lets later checkpoints resume. Pi CLI configuration is separate. See [Pi Roam usage, macOS command, and limits](roam/README.md).

### DeepSeek Harness (dsh)

Supports DeepSeek Harness 0.3.x from 0.3.0-rc.2 and 0.4.x from 0.4.0-rc.1. Title writes require the Orca CLI. Install the bundle in the `acp` profile used by Orca.

```sh
dsh plugin --profile acp add @terencel/session-namer
```

For local installation, replace the package name with the absolute path to the built plugin directory.

The bundle adds a Host plugin that names Orca Chat and Orca Bot branch chats after completed turns, using the current session's model route from DSH's LLM service. DSH ACP disables model-generated DSH titles; Session Namer writes the Orca label separately. Configuration is read from `~/.dsh/terencel-session-namer.json` (or `$DSH_HOME/terencel-session-namer.json`). Existing warm DSH chats keep their loaded composition until reopened or restarted.

### Codex

Use a local Codex client with plugins and lifecycle hooks. Codex 0.179.0 and 0.180.0 both discover all four hooks. Standalone naming also requires the native current-task naming tool. Install from the custom GitHub marketplace.

```sh
codex plugin marketplace add terencedotl/session-namer --ref main
codex plugin add session-namer@session-namer
```

For an existing Git marketplace installation, run `codex plugin marketplace upgrade session-namer` and then `codex plugin add session-namer@session-namer`.

Reload or restart Codex, open `/hooks`, and review and trust `UserPromptSubmit`, `PostToolUse`, `Stop`, and `Interrupt`. The plugin takes effect in new conversations. Configure it through the plugin, not through global `AGENTS.md`.

The marketplace installs only the independently versioned `codex/` bundle. Review it once when migrating to 0.10.1. Updating npm, documentation outside that folder, or another agent leaves approvals intact when the bundle is unchanged. If Codex marks a changed bundle as `modified`, review it in `/hooks` before use. A running turn keeps its own copy of the naming code across cache updates.

### OpenCode

OpenCode 2.5.0, 2.6.6, and 2.6.7 support the server plugin. Add the Session Namer checkout directory to the `plugins` array in `~/.config/opencode/opencode.json`.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/session-namer"]
}
```

The plugin is exposed as the package's `./server` export. It uses the current conversation model and requires `model: "inherit"`. At configured checkpoints, the current model calls the plugin's `session_namer_title` tool, which renders and confirms the native session title. OpenCode's built-in title generator is suppressed while Session Namer is enabled. Child sessions are ignored, and existing or in-progress manual titles are protected. Reload or restart OpenCode after changing the plugin path.

### Orca and Herdr

Load Session Namer in the Codex or Pi profile used by the host. Host labels use the same template and schedule. For first-turn naming followed by every three turns, use `{"renameAt":[1],"renameEvery":3}` in the agent's Session Namer configuration.

- **Orca:** Supports local Chat tabs and local Terminal tabs or split panes with the Orca CLI available. Verified with Orca 1.4.315. Codex Chat can name its tab without `set_thread_title`.
- **Orca Bot:** Names local branch chats when Orca identifies the current tab. Home and custom labels are protected. This requires `bot chats` to return per-chat title metadata.
- **DeepSeek Harness in Orca:** The dsh bundle supports local Orca Chat and Orca Bot branch chats through the Orca CLI. Verified with Orca 1.4.316 and DSH 0.3.0-rc.4. DSH subagents and side/rewind children are left alone.
- **Antigravity in Orca:** The Antigravity plugin writes confirmed labels to local Orca Chat tabs and Orca Bot branch chats through the Orca CLI. Standalone Antigravity keeps title suggestions.
- **Herdr:** Supports local, single-terminal tabs in the running Herdr desktop with `hc` and `herdr-app` on `PATH`. Verified with Herdr 0.1.21 and core 0.1.23. Launch Codex with `codex --no-daemon` inside Herdr.

In Pi, `/session-namer status` shows the detected host and pending checkpoints. A Pi name set by a person or another extension stays intact while Session Namer names a verified, untitled Bot branch. The default checkpoints are turns 2, 4, and 10. After installation, reload the extension or restart the Pi process used by the Bot. Reopening a tab can reuse a running agent.

An untitled Orca Bot branch can recover from a legacy manual flag after its Codex runtime loads the updated hooks.

See [host requirements and title protection](docs/platform-behavior.md#orca-and-herdr-host-labels).

### Claude Code

Requires a Claude Code client with plugins and lifecycle hooks. The prompt hook and SDK title write work in 2.1.332 and 2.1.358.

```sh
claude plugin marketplace add terencedotl/session-namer
claude plugin install session-namer@session-namer
```

Alternatively, run `/plugin install session-namer --marketplace terencedotl/session-namer` inside Claude Code. The first rename installs a pinned version of the official Claude Agent SDK in the plugin data directory to manage session-title metadata. Approve the naming command according to the client's permissions.

### Antigravity

Install from a checkout of Session Namer. Tested with Antigravity CLI 1.5.25 and 1.6.4.

```sh
agy plugin validate --strict .
agy plugin install "$PWD"
agy plugin list
```

Start a new conversation. At a configured checkpoint, Session Namer asks the agent to generate title fields with its local MCP `suggest_title` tool:

- In local Orca Chat and Orca Bot branch chats where the Orca CLI is available, the tool writes and confirms the chat label automatically. Manual labels are protected.
- In standalone Antigravity, the tool returns a title suggestion. Apply it with `/rename <title>` in the interactive CLI or edit the conversation title in the Antigravity app.

## Quick configuration

By default, title generation runs at turns 2, 4, and 10, using the template `{icon} {task} | {summary}` with a maximum of 24 visible characters.

For example, to rename every three counted turns instead, set:

```json
{
  "renameAt": [],
  "renameEvery": 3
}
```

### Where to configure

| Platform | Global | Project |
| --- | --- | --- |
| Pi | `~/.pi/agent/terencel-session-namer.json` (or the directory specified by `PI_CODING_AGENT_DIR`) | `.pi/terencel-session-namer.json` (trusted projects only) |
| Codex | `PLUGIN_DATA/config.json` (typically `~/.codex/plugins/data/session-namer-session-namer/config.json`) | `.codex/terencel-session-namer.json` |
| OpenCode | `~/.config/opencode/terencel-session-namer.json` (or `$OPENCODE_CONFIG_DIR/terencel-session-namer.json`) | `.opencode/terencel-session-namer.json` |
| Claude Code | `CLAUDE_PLUGIN_DATA/config.json` (typically `~/.claude/plugins/data/session-namer-session-namer/config.json`) | `.claude/terencel-session-namer.json` |
| Antigravity | `~/.gemini/config/session-namer/config.json` | `.agents/terencel-session-namer.json` |
| DeepSeek Harness (dsh) | `~/.dsh/terencel-session-namer.json` (or `$DSH_HOME/terencel-session-namer.json`) | — |

In Pi, use `/session-namer config` or `/session-namer config project` to edit settings, `/session-namer` to view status, and `/session-namer now` to rename manually (may overwrite a manual title). Edit the JSON directly in OpenCode and Antigravity. In Codex and Claude Code, edit the JSON files or ask the Session Namer skill to configure the plugin.

Project settings override matching global fields. To disable automatic naming, set `"enabled": false`.

See the [configuration reference](docs/configuration.md) for the full defaults, valid options, template fields, title examples, configuration paths, and Pi commands.

## Platform differences and privacy

| Platform | Turn counting | Model usage |
| --- | --- | --- |
| Pi | Completed user/assistant exchanges | Additional naming request; the current model or a configured model |
| Codex | Distinct user-prompt turns observed by the plugin | Current conversation model; no separate model request |
| OpenCode | Distinct admitted user-prompt events observed by the plugin | Current conversation model; no separate model request |
| DeepSeek Harness (dsh) | Completed turns reported by DSH | Additional naming request through DSH's LLM service; the current session route or a configured model |
| Claude Code | User-prompt events observed by the plugin | Current conversation model; no separate model request |
| Antigravity | First model invocation for each observed user turn | Current conversation model; no separate model request |

- **Pi:** Naming requests carry the Pi session ID to route-scoped providers such as OpenCode Go. Requests send a limited selection of conversation text to the chosen model. Text is not automatically anonymized; each request incurs additional model usage.
- **Codex:** Uses a supported host label in Orca or Herdr and the native title tool in standalone clients. Unconfirmed writes do not block task completion. Some direct title changes made through client interfaces are indistinguishable from default labels.
- **OpenCode:** At checkpoints, the current model calls a session-scoped tool that renders and confirms OpenCode's native session title. OpenCode's built-in title generator is skipped while Session Namer is enabled, and existing or manually changed titles are preserved. Request-scoped naming instructions are not persisted in conversation history.
- **DeepSeek Harness (dsh):** Uses the Orca CLI for local Orca Chat and Bot branch labels. The naming request sends selected conversation text to the current route and incurs additional model usage; checkpoints are written only after the host confirms the label.
- **Claude Code:** Uses the local SDK for title metadata. Immediate terminal-title display depends on the client.
- **Antigravity:** Uses the current conversation model and a local MCP title tool. Supported Orca Chat and Orca Bot windows are renamed automatically after confirmation; standalone Antigravity requires applying the suggestion in its title editor.

See [platform behavior, privacy, and safeguards](docs/platform-behavior.md) for details, manual-title protection, retry behavior, and troubleshooting.

## Documentation

- [DeepSeek Harness plugin guide](docs/DETAIL.md)
- [Configuration reference](docs/configuration.md)
- [Platform behavior, privacy, and safeguards](docs/platform-behavior.md)
- [Development and testing](docs/development.md)

## License

[MIT](LICENSE).
