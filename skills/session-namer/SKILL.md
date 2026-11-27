---
name: session-namer
description: Configure automatic session naming in Codex or Claude Code, or explicitly rename the current Codex task using Session Namer.
---

For an explicit configuration request, use `.codex/terencel-session-namer.json` in Codex or `.claude/terencel-session-namer.json` in Claude Code, or the installed plugin's writable `config.json` in its plugin-data directory for a user-wide request. Read the package README for supported fields and keep unrelated settings. Use `model: "inherit"`.

For an explicit rename request in Codex, generate concise naming fields from the current conversation, respecting the user's configured template. Use the bundled `src/codex.ts` render command and the `render` input described in the README to render the title. Call the native current-task `set_thread_title` tool with only the title. Confirm the receipt or report that the tool is unavailable. Never access other tasks or write Codex internal storage. In Claude Code, use the client's native `/rename` command for manual names.

Automatic checkpoints already include the current configuration and exact rendering instructions; act only within the current foreground task.
