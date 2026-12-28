# Configuration reference

[Back to README](../README.md)

Session Namer supports the same title templates and trigger settings across Pi, Codex, OpenCode, Claude Code, DeepSeek Harness, and Antigravity. This reference covers configuration files, all options, examples, and Pi commands.

## Configuration locations

| Platform | Global | Project |
| --- | --- | --- |
| Pi | `~/.pi/agent/terencel-session-namer.json` (or the directory specified by `PI_CODING_AGENT_DIR`) | `.pi/terencel-session-namer.json` (trusted projects only) |
| Codex | `PLUGIN_DATA/config.json` in the plugin's writable directory; typically `~/.codex/plugins/data/session-namer-session-namer/config.json` with the default marketplace installation | `.codex/terencel-session-namer.json` |
| OpenCode | `~/.config/opencode/terencel-session-namer.json` (or `$OPENCODE_CONFIG_DIR/terencel-session-namer.json`; `$XDG_CONFIG_HOME/opencode` is also supported) | `.opencode/terencel-session-namer.json` |
| Claude Code | `CLAUDE_PLUGIN_DATA/config.json` in the plugin's writable directory; typically `~/.claude/plugins/data/session-namer-session-namer/config.json` with the default marketplace installation | `.claude/terencel-session-namer.json` |
| Antigravity | `~/.gemini/config/session-namer/config.json` | `.agents/terencel-session-namer.json` |
| DeepSeek Harness (dsh) | `~/.dsh/terencel-session-namer.json` (or `$DSH_HOME/terencel-session-namer.json`) | — |

In Pi, run `/session-namer config` or `/session-namer config project` to edit the configuration. In Codex, Claude Code, and DeepSeek Harness, edit the JSON files directly or explicitly ask the Session Namer skill to configure the plugin. In OpenCode and Antigravity, edit the JSON files directly. Project settings override matching global fields; DSH currently reads the global file only.

Specify only the fields you want to change. Other fields inherit the global configuration or the following defaults. Changes take effect at the next naming trigger without restarting Pi.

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

## Configuration options

| Option | Description |
| --- | --- |
| `enabled` | `true` enables automatic naming; `false` disables it. |
| `template` | A non-empty, single-line string. Arrange the template fields below and add custom separators. |
| `maxLength` | Integer from 8 to 200; limits the visible characters in the entire title, including icons, spaces, dates, and separators. |
| `renameAt` | An array of integers from 1 to 10,000, e.g. `[1, 3, 10]`; `[]` disables fixed checkpoints. Duplicate values are removed automatically. |
| `renameEvery` | Integer from 0 to 10,000; `0` disables recurring naming, while `N` generates a title every N counted turns. See [platform behavior](platform-behavior.md) for differences between hosts. |
| `model` | `"inherit"` uses the current model. Pi also accepts the full identifier of a configured model (`"provider/model"`). Codex, OpenCode, Claude Code, and Antigravity support only `"inherit"`. |
| `language` | `"auto"` follows the conversation's primary language, or use a valid language tag such as `"en"`, `"zh-CN"`, or `"ja"`. |

## Title templates

| Field | Content | Example |
| --- | --- | --- |
| `{icon}` | Semantic icon selected according to the type of work | 🔧 |
| `{task}` | Main task or project | Pi plugin |
| `{topic}` | Alias for `{task}` | Pi plugin |
| `{summary}` | Current concrete action and object | Fix naming |
| `{type}` | Work category, in the configured language | fix |
| `{progress}` | Current progress inferred from the conversation | Testing |
| `{project}` | Name of the current working directory, not its full path | session-namer |
| `{date}` | Pi session creation date, or first-observed date in Codex, OpenCode, Claude Code, and Antigravity, in local time with `MMDD` format | 1126 |

A template must contain at least one model-generated field (`icon`, `task`, `topic`, `summary`, `type`, or `progress`). Fields may be omitted, repeated, or rearranged. Semantic icons include analysis 🔎, implementation/fix 🔧, testing 🧪, delivery 📦, review 👀, documentation 📝, and environment/tooling ⚙️. The model generates the task, category, summary, and progress while preserving technical identifiers. When a title exceeds its length limit, variable text fields are shortened while retaining icons, dates, and separators without cutting emoji or combined characters.

The examples below assume a sufficiently large `maxLength`.

| Template | Example result |
| --- | --- |
| `{icon} {task}｜{summary}` | 🔧 Pi plugin｜Fix naming |
| `[{project}] {summary}` | [session-namer] Fix naming |
| `{date}｜{type}｜{topic}｜{progress}` | 1126｜fix｜Pi plugin｜Testing |
| `{type}({project}): {summary}` | fix(session-namer): repair naming |

Increase `maxLength` for templates containing project names or additional fields. The limit must be large enough for the template separators and all fields. For example:

```json
{
  "template": "{date} [{project}] {type} | {summary} | {progress}",
  "maxLength": 48,
  "language": "en"
}
```

## Naming frequency

Fixed checkpoints and recurring intervals can be enabled independently or combined. The same turn triggers title generation at most once. How turns are counted depends on the [host platform](platform-behavior.md).

| `renameAt` | `renameEvery` | Trigger turns |
| --- | --- | --- |
| `[2, 4, 10]` | `0` | 2, 4, 10 (default) |
| `[]` | `3` | 3, 6, 9, 12, ... |
| `[1]` | `5` | 1, 5, 10, 15, ... |
| `[2, 4, 10]` | `4` | 2, 4, 8, 10, 12, 16, ... |
| `[]` | `0` | No automatic triggers; manual naming remains available |

For example, to reconsider the name every three counted turns:

```json
{
  "renameAt": [],
  "renameEvery": 3
}
```

## Pi configuration migration

If the package was installed as `@terencel/pi-session-namer`, remove that installation before installing the current package. Configuration and naming records use separate identifiers. If the new Pi configuration file is absent, the plugin supports its own `terencel-pi-session-namer.json`, configuration fields from version 0.1.0, and existing naming records. Configuration and naming records from unrelated npm plugins remain separate. Multiple automatic naming plugins still operate on the same session name, so enable only one per session.

## Pi commands

| Command | Behavior |
| --- | --- |
| `/session-namer` or `/session-namer status` | View effective configuration, completed turns, pending checkpoints, Pi name protection, and host label status |
| `/session-namer now` | Rename immediately after at least one completed turn; may overwrite a manual name |
| `/session-namer on` | Enable automatic naming for the currently opened session |
| `/session-namer off` | Disable automatic naming for the currently opened session |
| `/session-namer config` | Edit global configuration |
| `/session-namer config project` | Edit project configuration |

`on` and `off` are temporary overrides cleared on reload, resume, or session switch. To disable automatic naming persistently, set `enabled: false` in the configuration.
