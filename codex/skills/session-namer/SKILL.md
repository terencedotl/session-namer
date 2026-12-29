---
name: session-namer
description: Configure automatic Codex session naming or rename the current Codex task on request.
---

For configuration, use `.codex/terencel-session-namer.json` in the project or `config.json` in the plugin data directory for user-wide settings. Keep unrelated settings. Use `model: "inherit"`. See the [configuration reference](https://github.com/terencedotl/session-namer/blob/main/docs/configuration.md).

For an explicit rename, use only the current foreground conversation. Run the bundled `node src/codex.js render` with a JSON object on stdin containing the effective `config`, `context` with `project` and `date` (MMDD), and `fields` matching the template. Pass the rendered title unchanged to the native `set_thread_title` tool with only `title`. Confirm the receipt or report that the tool is unavailable. Never access other tasks or write Codex internal storage.

Automatic checkpoints supply the current configuration and command. Follow those instructions within the foreground task.
