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

The plugin stores turn counts, hashed session, host and title identifiers, and pending checkpoint metadata in its own data directory. It does not store raw user prompts, conversation contents, or title text. An external rename observed through the native naming tool stops automatic naming for that session. Set `enabled: false` to lock a name when a client does not make a manual rename detectable.

## Orca and Herdr host labels

The plugin detects a supported local host from the identifiers injected into the current agent process. Install or load a build with host support in the Codex or Pi profile used by the host. For Codex, enable and trust the plugin's lifecycle hooks and allow the local naming command if prompted. In Herdr, launch Codex with `codex --no-daemon` so its execution tools inherit the terminal identity. A supported host needs no additional naming configuration.

| Surface | Title written | Requirements |
| --- | --- | --- |
| Orca Chat | The current native Chat tab, including its label in Orca's sidebar | Orca CLI with `agent show` and `chat rename`, verified in Orca 1.4.315 |
| Orca Bot | The current branch chat tab | Orca CLI with caller-scoped `bot chats` title metadata |
| Orca Terminal | The current single-pane tab, or just its pane in a split tab | Orca CLI with terminal metadata, visual layouts, and title commands, verified in Orca 1.4.315 |
| Herdr | The current single-terminal tab | Running Herdr desktop with `herdr-app` and `hc` on `PATH`, verified in Herdr 0.1.21 with core 0.1.23 |

Codex updates managed labels through the host CLI without calling `set_thread_title`. A managed terminal label is separate from Codex's native thread name. Pi sets its session name after the host confirms the label. Both reuse the configured template and checkpoints. Standalone sessions keep their native naming behavior. Remote hosts and Herdr tabs shared by multiple terminals are outside the supported scope. Unverified identifiers and missing host commands leave the label untouched.

For Orca Bot chats, `agent show` verifies the current local chat identity. Orca can report the Bot name there even when the chat has its own title. Session Namer uses only the matched current row's identity and title metadata from `bot chats` and reads it back after a write. It leaves Home and custom titles alone. It does not use or store conversation previews in the listing. If a legacy Codex naming record is marked manual with no successful or native naming receipt, the current branch can recover on a later input only when Orca confirms its title is empty. This recovery does not change any other session's record.

An existing custom label or a subsequent manual label takes precedence over automatic naming, including when Pi's `/session-namer now` targets a managed host. The host CLIs expose display labels, so a custom label identical to the host's default cannot be distinguished from that default. Avoid renaming the same label concurrently; the host CLIs do not offer a conditional rename against the previously observed label. A failed host command leaves the checkpoint available for a later turn.

## Claude Code turn counting and safeguards

Each `UserPromptSubmit` is counted as a turn. At a checkpoint, the current conversation model generates the naming fields. The model invokes the plugin's naming script through Bash. The script verifies a one-time checkpoint identifier, renders the title using the shared template, and uses the official Claude Agent SDK to write and confirm the custom title for the current session. On resume or manual naming, the plugin checks the custom title supplied by the client and stops automatic overwrites when the user has named the session. Failed attempts or insufficient tool permissions allow at most one recovery attempt; unresolved checkpoints can be retried at later prompts.

Plugin data contains only turn counts, schedules, hashed session/title identifiers, and unresolved checkpoints, not conversation contents. The SDK is used solely for local title metadata and does not make additional model requests. Titles written through the SDK are available in session metadata and the resume list; immediate terminal-title display depends on the Claude Code client.

## Antigravity title suggestions

Antigravity counts the first model invocation of each observed user turn. Additional tool invocations and nested conversations do not advance the schedule. The current model uses the conversation to generate title fields, and a local MCP tool validates them and renders the title. The plugin records a checkpoint when rendering succeeds. If it fails or permission is denied, a later turn can retry.

Apply a suggestion with `/rename <title>` in the interactive CLI or with the conversation title editor in the app. In the CLI, print mode can generate suggestions. Its `/rename` command requires the interactive session.

The plugin stores turn counts, hashed conversation identifiers, and checkpoint state under `~/.gemini/config/session-namer/`. It does not read transcripts or modify Antigravity's conversation storage. It uses the current conversation model without a separate model request.

## Troubleshooting

- **Codex naming unavailable:** Check that all four Session Namer hooks are enabled and trusted in `/hooks`. Standalone clients need the native title tool. Orca and Herdr need the local CLI and a verified current host identity.
- **Codex MCP transport error:** If `set_thread_title` reports an HTTP transport failure, the native connection may be unavailable. Session Namer does not repair that connection; the task can finish normally and a later prompt can retry the checkpoint.
- **A manual title is being overwritten:** Disable automatic naming with `enabled: false` in the [configuration](configuration.md). Multiple naming plugins must not be enabled for the same session.
- **Claude Code title not visible in the terminal:** Check the session metadata or resume list. Immediate terminal-title updates depend on the client.
