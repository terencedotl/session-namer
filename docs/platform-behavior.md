# Platform behavior, privacy, and safeguards

[Back to README](../README.md)

The title format is shared, but turn counting, model usage, saved data, and native title updates depend on the host.

## Pi turn counting and safeguards

One user message followed by a complete assistant response counts as one turn. Tool loops, automatic continuations, and commands do not add turns independently. Cancelled or failed responses do not count; a successful retry does. User messages added during a run are counted separately, and naming waits until the entire run has settled.

On resume, reload, or compaction, completed turns and naming records are reconstructed from the current branch. Crossing multiple checkpoints in a single run triggers one rename. Recurring naming catches up only to the most recent interval, rather than replaying every missed turn. Concurrent completion events process each checkpoint only once.

When a manual name is detected or another plugin changes the name, automatic naming stops overwriting it. Clearing the name or running `now` restores it. New input, branch or session switches, reload, and shutdown cancel pending requests; late responses cannot write to a different session. A timed-out request or invalid fields leave the existing name unchanged, and unresolved checkpoints are retried after the next complete reply.

Each naming request sends only the first two and most recent ten user/assistant text messages from the current branch, up to 1,000 characters each. Tool results, images, and reasoning blocks are excluded. The naming model has no tools. Naming material and responses are not added to the main model context; naming records are stored as Pi custom session entries. Session text is not automatically anonymized and is handled within the selected model's service scope.

Naming uses Pi's native authentication and the current model by default. A dedicated model can also be configured. If the specified model is unavailable, the existing name is preserved rather than switching to another model automatically. Each rename consumes additional model usage; the request's usage is recorded, but Pi's main session cost statistics do not automatically include it.

## Codex turn counting, privacy, and safeguards

Codex counts distinct user-prompt turns observed after the plugin starts and triggers fixed or recurring checkpoints. It does not reread earlier session history to count turns. After completing the user's task, the current model generates title fields for the shared renderer. Standalone clients write through the native `set_thread_title` tool. Supported Orca and Herdr sessions apply the title through the host CLI using a single attempt authorized for the current thread, host and turn. There is no separate model request or additional API key. An unconfirmed write never blocks task completion. The Stop hook clears pending attempts so an unconfirmed checkpoint can be retried at a later prompt. The plugin does not write to Codex's internal data files.

Some standalone clients do not provide `set_thread_title`, including certain non-interactive `codex exec` sessions. The hooks can still count turns in those clients. Session Namer is distributed through a custom GitHub marketplace.

The marketplace copies only the `codex/` folder. Codex checks the installed bundle when a hook runs. Reinstalling identical files preserves approval, even when the repository or npm version changes. Review a changed bundle in `/hooks`. A client that still has the previous hooks loaded may need a reload after a review.

At a naming checkpoint the hook saves the four runtime modules and a module type declaration in a private, content-addressed directory under `PLUGIN_DATA`. Identical code shares one copy across sessions. The hook verifies each file before handing its path to the model. A marketplace update can then remove the old installation while the current turn finishes. The title command still checks the current thread, host, directory and pending attempt. After all active turns finish, you can remove the `runtime-*` directories to reclaim space. Keep `config.json` and `state.sqlite3`.

The plugin stores turn counts, hashed session, host and title identifiers, and pending checkpoint metadata in its own data directory. It does not store raw user prompts, conversation contents, or title text. An external rename observed through the native naming tool stops automatic naming for that session. Set `enabled: false` to lock a name when a client does not make a manual rename detectable.

## OpenCode turn counting, privacy, and safeguards

OpenCode counts distinct admitted user-prompt events on root sessions and ignores child sessions. At a fixed or recurring checkpoint, Session Namer appends a request-scoped system instruction to the outgoing model request; the instruction is not stored in session history. The current model generates title fields and calls the `session_namer_title` tool, which validates and renders the shared template, updates the session title through OpenCode's session API, and confirms the stored title. Session Namer also handles OpenCode's title-generation hook and skips its built-in title generator while enabled, so the two title writers do not overwrite each other.

A pre-existing title or a title changed manually during a turn is detected and protected, and automatic naming stops for that session. A failed or unconfirmed title write leaves the checkpoint incomplete; the idle hook clears the pending attempt so a later prompt retries it. The plugin stores hashed session and prompt identifiers, turn counts, schedule state, the last-title hash, and pending checkpoint metadata in OpenCode's plugin storage. It does not store raw prompts, conversation text, or title text. Naming uses the current conversation model with no separate model request or API key. Verified with OpenCode 2.6.7.

## DeepSeek Harness turn counting, privacy, and safeguards

DeepSeek Harness (dsh) counts completed root-session turns reported by DSH's completed `turn/end` records. Subagent sessions and side or rewind children are ignored. Fixed and recurring checkpoints use the shared template and schedule. The current session's logged request route is used by default; `model` may select an explicit `provider/model`. The plugin makes an auxiliary request through DSH's LLM service with purpose `session-title`, DSH session routing, the lowest available reasoning effort, a 2048-token output limit, and a 60-second deadline. The request sends only the first two and most recent ten user/assistant text messages, up to 1,000 characters each, excluding tool results, images, and reasoning blocks.

Checkpoint state is stored per hashed DSH session identifier under `<DSH_HOME>/terencel-session-namer-state/` and contains only renamed checkpoints and hashed host-ownership records. Manual labels are protected through the host CLI before and after the naming request. A failed, cancelled, or unconfirmed request leaves the checkpoint pending for a later completed turn. On a new DSH process, existing completed turns are reconsidered when the session is created or resumed, allowing an untitled chat to recover its label. DSH's ACP bundle disables DSH's own model-generated session titles; Session Namer writes the Orca label through the Orca CLI instead. Session text is not automatically anonymized and is sent to the selected model route; each naming request incurs additional model usage.

## Orca and Herdr host labels

The plugin detects a supported local host from the identifiers injected into the current agent process. Install or load a build with host support in the Codex or Pi profile used by the host, add the dsh bundle to the DSH `acp` profile for DeepSeek Harness Orca chats, or install the Antigravity plugin for Antigravity Orca chats. For Codex, enable and trust the plugin's lifecycle hooks and allow the local naming command if prompted. In Herdr, launch Codex with `codex --no-daemon` so its execution tools inherit the terminal identity. A supported host needs no additional naming configuration.

| Surface | Title written | Requirements |
| --- | --- | --- |
| Orca Chat | The current native Chat tab, including its label in Orca's sidebar | Orca CLI with `agent show` and `chat rename`, verified in Orca 1.4.315; works with Pi, Codex, dsh, and Antigravity agents |
| Orca Bot | The current branch chat tab | Orca CLI with caller-scoped `bot chats` title metadata; works with Pi, Codex, dsh, and Antigravity agents |
| Orca Terminal | The current single-pane tab, or just its pane in a split tab | Orca CLI with terminal metadata, visual layouts, and title commands, verified in Orca 1.4.315; dsh terminal support is unverified |
| Herdr | The current single-terminal tab | Running Herdr desktop with `herdr-app` and `hc` on `PATH`, verified in Herdr 0.1.21 with core 0.1.23 |

Codex updates managed labels through the host CLI without calling `set_thread_title`. A managed terminal label is separate from Codex's native thread name. Pi waits for the host to confirm the label before updating any Pi name it owns. The dsh plugin confirms the Orca label and records its checkpoint. Antigravity applies confirmed labels from its MCP tool. All reuse the configured template and checkpoints. Standalone sessions keep their native naming behavior. Remote hosts and Herdr tabs shared by multiple terminals are outside the supported scope. Unverified identifiers and missing host commands leave the label untouched.

In a Pi Bot branch, `/session-namer status` shows `host.kind` as `bot` after the CLI verifies the branch. A `ready` label can be named, `protected` means a custom label is present, and `unavailable` means the CLI could not verify an eligible target. The `due` list contains pending checkpoints. Checking status makes no model request and writes no label.

An existing Pi name can come from a person or an extension such as `pi-code`. Automatic naming preserves that name and omits it from the naming prompt. A verified Bot branch can still receive its own generated label at a checkpoint. The check runs again before the write. A custom branch label, a Home chat, or an ambiguous match prevents the write.

For Orca Bot chats, `agent show` verifies the current local chat identity. Orca can report the Bot name there even when the chat has its own title. Session Namer uses only the matched current row's identity and title metadata from `bot chats` and reads it back after a write. It leaves Home and custom titles alone. It does not use or store conversation previews in the listing. If a legacy Codex naming record is marked manual with no successful or native naming receipt, the current branch can recover on a later input only when Orca confirms its title is empty. This recovery does not change any other session's record.

An existing custom label or a subsequent manual label takes precedence over automatic naming, including when Pi's `/session-namer now` targets a managed host. The host CLIs expose display labels, so a custom label identical to the host's default cannot be distinguished from that default. Avoid renaming the same label concurrently; the host CLIs do not offer a conditional rename against the previously observed label. A failed host command leaves the checkpoint available for a later turn.

## Claude Code turn counting and safeguards

Each `UserPromptSubmit` is counted as a turn. At a checkpoint, the current conversation model generates the naming fields. The model invokes the plugin's naming script through Bash. The script verifies a one-time checkpoint identifier, renders the title using the shared template, and uses the official Claude Agent SDK to write and confirm the custom title for the current session. On resume or manual naming, the plugin checks the custom title supplied by the client and stops automatic overwrites when the user has named the session. Failed attempts or insufficient tool permissions allow at most one recovery attempt; unresolved checkpoints can be retried at later prompts.

Plugin data contains only turn counts, schedules, hashed session/title identifiers, and unresolved checkpoints, not conversation contents. The SDK is used solely for local title metadata and does not make additional model requests. Titles written through the SDK are available in session metadata and the resume list; immediate terminal-title display depends on the Claude Code client.

## Antigravity title suggestions and Orca host writes

Antigravity counts the first model invocation of each observed user turn. Additional tool invocations and nested conversations do not advance the schedule. The current model uses the conversation to generate title fields, and a local MCP tool validates them and renders the title. The plugin records a checkpoint when rendering succeeds. If it fails or permission is denied, a later turn can retry.

When the plugin detects a supported local Orca Chat or Orca Bot chat through the injected Orca environment and CLI, the MCP tool writes the rendered title with `orca chat rename`, reads back the confirmed chat label, and stores the hashed host ownership record. Manual labels are skipped before the naming instruction and protected again at the write. An unconfirmed host write raises a tool error and leaves the checkpoint pending. Otherwise the tool returns the title, and standalone Antigravity users apply it with `/rename <title>` in the interactive CLI or with the conversation title editor in the app. In the CLI, print mode can generate suggestions; its `/rename` command requires the interactive session.

The plugin stores turn counts, hashed conversation identifiers, checkpoint state, and hashed host ownership under `~/.gemini/config/session-namer/`. It does not read transcripts or modify Antigravity's conversation storage. It uses the current conversation model without a separate model request.

## Troubleshooting

- **Pi naming unavailable with OpenCode Go:** The naming request must carry the Pi session ID so OpenCode Go receives `x-opencode-session`. Update to a build with this fix; a warm Pi Chat process loads extensions only at start, so reopen or restart it after updating.
- **DSH naming unavailable:** Check that `dsh --profile acp --dump-config` lists the `terencel-session-namer` row and that the Orca CLI has `agent show`, `bot chats`, and `chat rename` available. DSH loads profile plugins at process start; reopen the chat or restart its DSH provider after installing or updating the bundle. Existing completed turns are reconsidered when the new process creates or resumes the session.
- **Antigravity naming unavailable in Orca:** Check that `agy plugin list` shows `session-namer` enabled with its `titles` MCP server and `session-namer` hooks, that `~/.gemini/config/session-namer/config.json` contains a due checkpoint, and that the Orca CLI is available. Restart or reopen the Antigravity chat after installing or updating the plugin so a new Antigravity process loads it.
- **OpenCode naming unavailable:** Check that the configured plugin directory loads through the `./server` package export in OpenCode's server logs, that `~/.config/opencode/terencel-session-namer.json` (or the project `.opencode/terencel-session-namer.json`) contains a due checkpoint, that the session is not a child session and has no manual title, and that the Session Namer configuration keeps `model` set to `inherit`. Reload or restart OpenCode after installing or updating the plugin.
- **Codex naming unavailable:** Check that all four Session Namer hooks are enabled and trusted in `/hooks`. If `/hooks` marks them as modified after the plugin cache changes, review and trust them again; modified hooks are not executed. Standalone clients need the native title tool. Orca and Herdr need the local CLI and a verified current host identity.
- **Codex MCP transport error:** If `set_thread_title` reports an HTTP transport failure, the native connection may be unavailable. Session Namer does not repair that connection; the task can finish normally and a later prompt can retry the checkpoint.
- **A manual title is being overwritten:** Disable automatic naming with `enabled: false` in the [configuration](configuration.md). Multiple naming plugins must not be enabled for the same session.
- **Claude Code title not visible in the terminal:** Check the session metadata or resume list. Immediate terminal-title updates depend on the client.
