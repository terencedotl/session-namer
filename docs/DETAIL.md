# Session Namer

Session Namer sets or suggests session titles at configurable turn checkpoints. It renders titles from a template and, by default, uses the current conversation model. Manual titles are protected, and titles set outside the plugin are not overwritten.

It supports Pi, Pi Roam, Codex, OpenCode, DeepSeek Harness (dsh), Claude Code, and Antigravity.

## Install

### DeepSeek Harness (dsh)

Supports DSH 0.3.x from 0.3.0-rc.2 and 0.4.x from 0.4.0-rc.1. Local title writes require the Orca CLI. To install from a local build, replace the package name below with the absolute path to the built plugin directory.

```sh
dsh plugin --profile acp add @terencel/session-namer
```

Reopen the chat or restart its DSH provider after installing or updating the bundle. Existing warm DSH chats keep their loaded composition until reopened or restarted.

### Pi

```sh
pi install npm:@terencel/session-namer
```

Run `/reload` in an existing session; new sessions load the plugin automatically.

### Pi Roam

```sh
pi-roam --pi default plugin install npm:@terencel/session-namer
```

Use `--pi` to select a named Pi or `--dir` to select a Pi by its directory.

### Codex

```sh
codex plugin marketplace add terencedotl/session-namer --ref main
codex plugin add session-namer@session-namer
```

Reload or restart Codex, open `/hooks`, and review and trust `UserPromptSubmit`, `PostToolUse`, `Stop`, and `Interrupt`.

The Codex bundle has its own version. After the initial review, updates outside `codex/` preserve approvals. Changes to the installed bundle require another review.

### OpenCode

From a checkout of Session Namer, add its directory to `plugins` in `~/.config/opencode/opencode.json`, then reload or restart OpenCode:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/session-namer"]
}
```

Session Namer uses the current conversation model at configured checkpoints, confirms the native session title through `session_namer_title`, suppresses OpenCode's built-in title generator while enabled, skips child sessions, and protects manual titles.

### Claude Code

```sh
claude plugin marketplace add terencedotl/session-namer
claude plugin install session-namer@session-namer
```

### Antigravity

From a checkout of Session Namer:

```sh
agy plugin install "$PWD"
```

Start a new conversation. At a configured checkpoint, Session Namer prompts for a title suggestion after the response. Apply it with `/rename <title>` in the interactive CLI or edit the conversation title in the app.

## How it works

By default, a title is generated at turns 2, 4, and 10, using the template `{icon} {task} | {summary}` with a maximum of 24 visible characters. The default naming language follows the conversation.

Change the schedule to name a session every three counted turns:

```json
{
  "renameAt": [],
  "renameEvery": 3
}
```

Other fields keep their defaults. Fields you omit inherit the defaults. Set `enabled` to `false` to disable automatic naming.

The full options, valid template fields, examples, and per-host configuration paths are documented in the [configuration reference](https://github.com/terencedotl/session-namer/blob/main/docs/configuration.md).

## Using it in DeepSeek Harness

In DSH, Session Namer names local Orca Chat tabs and Orca Bot branch chats after completed root-session turns. Subagent sessions and side or rewind children are left alone. DSH ACP disables DSH's own model-generated titles; Session Namer writes the Orca label separately through the Orca CLI.

- The current session's model route is used by default. Set `model` to an explicit `provider/model` to use another DSH model route.
- Each naming request sends only the first two and most recent ten user/assistant text messages from the current branch, up to 1,000 characters each. Tool results, images, and reasoning blocks are excluded, and the naming model has no tools.
- Requests go through DSH's LLM service with the `session-title` purpose, the lowest available reasoning effort, a 2,048-token output limit, and a 60-second deadline. Each rename incurs additional model usage. Text is not automatically anonymized.
- Manual Orca labels are protected before and after the naming request. A failed, cancelled, or unconfirmed request leaves the checkpoint pending for a later completed turn.
- Checkpoint state is stored per hashed session under `<DSH_HOME>/terencel-session-namer-state/`. Checkpoints are written only after Orca confirms the label.

Configure DSH through `~/.dsh/terencel-session-namer.json` (or `$DSH_HOME/terencel-session-namer.json`):

```json
{
  "enabled": true,
  "template": "{icon} {task} | {summary}",
  "maxLength": 24,
  "renameAt": [2, 4, 10],
  "renameEvery": 0,
  "model": "inherit",
  "language": "auto"
}
```

`model: "inherit"` uses the current session route. `language: "auto"` follows the conversation's primary language, or use a language tag such as `"en"` or `"zh-CN"`.

For troubleshooting, run `dsh --profile acp --dump-config` and check that the `terencel-session-namer` row is listed and that the Orca CLI provides `agent show`, `bot chats`, and `chat rename`.

## Privacy and limits

Turn and hashed checkpoint data stay in each host's plugin storage; raw conversation text is not saved by the plugin. Naming uses the current conversation model in Codex, Claude Code, OpenCode, and Antigravity. Pi and DeepSeek Harness make an additional model request using the selected model route; their naming model receives selected conversation text, which is not automatically anonymized, and naming material does not enter the main model context. Manual title protection and retry behavior vary slightly by host; see the [platform behavior guide](https://github.com/terencedotl/session-namer/blob/main/docs/platform-behavior.md) and the [full README](https://github.com/terencedotl/session-namer#readme) for details.
