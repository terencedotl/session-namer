# Changelog

## 0.10.2

- Publish the verified GitHub Release archive to npm through GitHub Actions with OpenID Connect. The Codex marketplace bundle stays at 0.10.1 with unchanged hooks.

## 0.10.1

- Install a dedicated Codex marketplace bundle. After a one-time review, unrelated package releases and marketplace refreshes preserve hook approval when the bundle is unchanged. Codex still requires review when the bundle changes.
- Keep the naming command available when Codex replaces its plugin cache during a turn. Pending Orca and Herdr writes retain the original thread, host and single-use checks.

## 0.10.0

- Support Pi 1.1.0 through 1.x, DSH 0.3.x from 0.3.0-rc.2, and DSH 0.4.x from 0.4.0-rc.1.
- Name verified Orca Bot branches independently of existing Pi names. Show host label status and pending checkpoints in `/session-namer status`.
- Add OpenCode server plugin support through the package's `./server` export. Configurable checkpoints use the current conversation model, a session-scoped tool renders and confirms the native title, OpenCode's built-in title generator is skipped while enabled, child sessions are ignored, and manual titles are protected. Verified with OpenCode 2.5.0, 2.6.6, and 2.6.7.
- Add automatic Orca Chat and Orca Bot branch title writes to the Antigravity plugin when the Orca CLI is available. Confirm the host label, persist hashed ownership, protect manual labels, and keep title suggestions for standalone Antigravity.

## 0.9.2

- Add DeepSeek Harness plugin display metadata in English and Chinese, declare the supported DSH range in `engines.dsh`, and include a user-facing plugin detail guide in the package.

## 0.9.1

- Remove copyable task and summary examples from shared naming prompts so models cannot reuse placeholder names. Require task and summary fields to reflect the current conversation.

## 0.9.0

- Fix Pi naming requests on route-scoped providers such as OpenCode Go by sending the Pi session ID. Raise the naming output budget and treat length-truncated responses as retryable failures.
- Add DeepSeek Harness (dsh) support for local Orca Chat and Orca Bot branch chats. Install the dsh bundle in the `acp` profile with `dsh plugin --profile acp add @terencel/session-namer`; completed DSH turns use the current session route through DSH's LLM service, persist checkpoints, protect manual labels, and recover untitled resumed sessions.

## 0.8.0

- Add Session Namer to Pi Roam 1.10.0. The main agent can name its current session at the first and every third user message using Pi Roam's native rename tool. Custom titles are protected.
- Give Pi Roam time to set its first-message title before offering the first naming checkpoint.
- Install in a running Pi with `pi-roam --pi default plugin install npm:@terencel/session-namer`. See the [Pi Roam guide](roam/README.md) for the bundled macOS command and title eligibility.
