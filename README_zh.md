# Session Namer

[English](README.md) | 简体中文

[npm v0.9.2](https://www.npmjs.com/package/@terencel/session-namer/v/0.9.2) · [变更记录](CHANGELOG.md)

面向 Pi、Pi Roam、Codex、OpenCode、DeepSeek Harness（dsh）和 Claude Code 的会话自动命名插件，也为 Antigravity 按轮次生成标题建议。

示例：`🔧 插件开发 | 自动命名会话`

## 功能

- 在指定对话轮次或固定周期自动命名。
- 自定义标题模板，支持语义图标、任务、摘要、分类、进展、项目和日期。
- 设置命名语言及支持 Unicode 的标题长度限制。
- 按项目覆盖配置，并保护已检测到的手动名称。

## 安装

Session Namer 要求 Node.js 22.19.0 或以上，各宿主还需满足自身运行环境要求。为避免重复调用模型，同一会话建议只启用一个自动命名插件。

### Pi

本地源码支持 Pi 1.1.0 至 1.x。要使用扩展的版本支持和独立的 Orca Bot 支线标签，请在源码目录运行 `pi install .`。如需安装已发布的 0.9.2 版，请在 Pi 1.2.0 至 1.x 使用下方 npm 命令。

```sh
pi install npm:@terencel/session-namer
```

已有会话运行 `/reload` 后生效，新会话直接加载插件。

如从旧包 `@terencel/pi-session-namer` 迁移，先运行 `pi remove npm:@terencel/pi-session-namer`。已有配置及命名记录保持兼容。如已通过本地路径安装同一插件，先移除该安装条目，再安装 npm 版本。

### Pi Roam

将 Harness worker 插件安装到要启用它的 Pi，目标 Pi 需要正在运行。支持从 Pi Roam 1.10.0 开始的 v1 worker API，本地安装测试已确认 1.11.0 和 1.12.0 能加载并启用插件。通过 npm 来源安装时，运行目标 Pi 的 Node 发行版需要包含 npm。若缺少 npm，可[下载正式 npm 包并从目录安装](roam/README.md#macos-app)。

```sh
pi-roam --pi default plugin install npm:@terencel/session-namer
```

用 `--pi` 按名称选择实例，或用 `--dir` 按目录选择。插件 ID 为 `terencel.session-namer`，安装后在目标 Pi 中默认启用。当前会话的主代理在第 1、3、6 轮及此后每三轮使用标准模板。worker 检查 Rename 权限，通过 Pi Roam 的原生工具写入标题，并保留手动名称。恢复上一次生成的标题后，后续检查点可继续命名。Pi CLI 配置独立。详见 [Pi Roam 用法、macOS 命令和限制](roam/README.md)。

### DeepSeek Harness（dsh）

本地源码支持从 0.3.0-rc.2 开始的 DeepSeek Harness 0.3.x 和从 0.4.0-rc.1 开始的 0.4.x。写入标题需要 Orca CLI。在源码目录中运行下方命令，将 bundle 安装到 Orca 使用的 `acp` profile。

```sh
dsh plugin --profile acp add "$PWD"
```

已发布的 0.9.2 版要求 `>=0.3.0-rc.4 <0.4.0-0`。如需安装该版本，请运行 `dsh plugin --profile acp add @terencel/session-namer`。

该 bundle 会添加 Host 插件，在用户回合完成后通过 DSH 的 LLM 服务沿用当前会话模型路由，命名本地 Orca Chat 和 Orca Bot 支线会话。DSH ACP 会关闭 DSH 自带的模型标题生成，Session Namer 单独写入 Orca 标签。配置文件位于 `~/.dsh/terencel-session-namer.json`（或 `$DSH_HOME/terencel-session-namer.json`）。已经启动的 DSH 会话需要重新打开或重启后才会加载新组件。

### Codex

要求支持插件和生命周期 Hook 的 Codex 本地客户端。Codex 0.179.0 和 0.180.0 均能识别全部四个 Hook。独立运行时还需支持当前任务原生命名工具。通过自定义 GitHub Marketplace 安装。

```sh
codex plugin marketplace add terencedotl/session-namer --ref main
codex plugin add session-namer@session-namer
```

已有 Git Marketplace 安装可运行 `codex plugin marketplace upgrade session-namer`，随后运行 `codex plugin add session-namer@session-namer` 更新。

刷新或重启 Codex，在 `/hooks` 中审核并信任 `UserPromptSubmit`、`PostToolUse`、`Stop` 和 `Interrupt`。插件在新对话中生效。通过插件配置调整命名规则，无需修改全局 `AGENTS.md`。

如果 Codex 更新插件缓存后 `/hooks` 将 Session Namer 的 Hook 标记为已修改，请重新审核并信任；Codex 不会执行状态为已修改的插件 Hook。

### OpenCode

OpenCode 2.5.0、2.6.6 和 2.6.7 均支持该服务端插件。请将 Session Namer 源码目录的路径加入 `~/.config/opencode/opencode.json` 的 `plugins` 数组。

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/session-namer"]
}
```

插件通过包的 `./server` 导出加载，沿用当前对话模型，`model` 需保持 `"inherit"`。到达配置检查点时，当前模型调用插件提供的 `session_namer_title` 工具；工具负责渲染标题、写入 OpenCode 原生会话标题并读回确认。启用 Session Namer 时会关闭 OpenCode 自带的标题生成，避免两者互相覆盖。子会话不会改名，已有标题及回合中手动设置的标题会得到保护。修改插件路径后需重载或重启 OpenCode。

### Orca 和 Herdr

在宿主实际使用的 Codex 或 Pi 配置中加载 Session Namer。宿主标签沿用相同的模板及轮次设置。如需首轮命名，之后每三轮再命名，在对应的 Session Namer 配置中设置 `{"renameAt":[1],"renameEvery":3}`。

- **Orca：** 本机 Orca CLI 可用时，支持本地 Chat 标签页和 Terminal 标签页或分屏窗格。已使用 Orca 1.4.315 验证。Codex Chat 无需 `set_thread_title` 即可更新标签。
- **Orca Bot：** Orca 能识别当前标签页时，支持本地 Bot 支线命名。保护 Home 和手动标签，要求 `bot chats` 提供每条聊天的标题元数据。
- **Orca 中的 DeepSeek Harness：** dsh bundle 通过 Orca CLI 支持本地 Orca Chat 和 Orca Bot 支线命名。已使用 Orca 1.4.316 和 DSH 0.3.0-rc.4 验证。DSH 子代理以及 side/rewind 子会话不会被改名。
- **Orca 中的 Antigravity：** Antigravity 插件通过 Orca CLI 将确认后的标题写入本地 Orca Chat 和 Orca Bot 支线窗口；独立 Antigravity 继续保留标题建议模式。
- **Herdr：** 支持运行中的 Herdr 桌面版里的本地单终端标签页，要求 `PATH` 中有 `hc` 和 `herdr-app`。已使用 Herdr 0.1.21 和 Core 0.1.23 验证。在 Herdr 内使用 `codex --no-daemon` 启动 Codex。

在 Pi 中运行 `/session-namer status` 可以查看识别到的宿主和待处理的命名轮次。用户或其他扩展已设置的 Pi 名称会保留，Session Namer 可单独命名已确认身份的空白 Bot 支线。默认在第 2、4、10 轮触发。安装后请重新加载扩展，或重启 Bot 实际使用的 Pi 进程。重新打开标签页可能复用正在运行的代理。

Orca Bot 的无标题支线可以在 Codex 运行时加载新版 Hook 后从旧版误判中恢复。

详见[宿主要求和标题保护规则](docs/platform-behavior.md#orca-and-herdr-host-labels)。

### Claude Code

要求支持插件和生命周期 Hook 的 Claude Code。已在 2.1.332 和 2.1.358 中验证提示词 Hook 和 SDK 标题写入。

```sh
claude plugin marketplace add terencedotl/session-namer
claude plugin install session-namer@session-namer
```

也可以在 Claude Code 中运行 `/plugin install session-namer --marketplace terencedotl/session-namer`。首次命名时会在插件数据目录安装固定版本的官方 Claude Agent SDK，用于管理会话标题元数据。按客户端权限规则批准命名命令。

### Antigravity

从 Session Namer 源码目录安装。已使用 Antigravity CLI 1.5.25 和 1.6.4 验证。

```sh
agy plugin validate --strict .
agy plugin install "$PWD"
agy plugin list
```

开启新对话。到达配置轮次时，Session Namer 会要求助手调用本地 MCP 工具 `suggest_title` 生成标题字段：

- 在本机 Orca CLI 可用的 Orca Chat 和 Orca Bot 支线窗口中，工具会自动写入并确认聊天标签，同时保护手动名称。
- 在独立 Antigravity 中，工具返回标题建议，可在交互式 CLI 中使用 `/rename <title>` 应用，或在 Antigravity 桌面版编辑会话标题。

## 快速配置

默认在第 2、4、10 轮生成标题，标题模板为 `{icon} {task} | {summary}`，整行最多 24 个可见字符。

例如，改为每三轮重新命名一次：

```json
{
  "renameAt": [],
  "renameEvery": 3
}
```

### 配置位置

| 平台 | 全局 | 项目 |
| --- | --- | --- |
| Pi | `~/.pi/agent/terencel-session-namer.json`（设置 `PI_CODING_AGENT_DIR` 时使用该目录） | `.pi/terencel-session-namer.json`（仅受信任项目生效） |
| Codex | `PLUGIN_DATA/config.json`（通常为 `~/.codex/plugins/data/session-namer-session-namer/config.json`） | `.codex/terencel-session-namer.json` |
| OpenCode | `~/.config/opencode/terencel-session-namer.json`（或 `$OPENCODE_CONFIG_DIR/terencel-session-namer.json`） | `.opencode/terencel-session-namer.json` |
| Claude Code | `CLAUDE_PLUGIN_DATA/config.json`（通常为 `~/.claude/plugins/data/session-namer-session-namer/config.json`） | `.claude/terencel-session-namer.json` |
| Antigravity | `~/.gemini/config/session-namer/config.json` | `.agents/terencel-session-namer.json` |
| DeepSeek Harness（dsh） | `~/.dsh/terencel-session-namer.json`（或 `$DSH_HOME/terencel-session-namer.json`） | — |

Pi 可运行 `/session-namer config` 或 `/session-namer config project` 编辑配置，运行 `/session-namer` 查看状态，运行 `/session-namer now` 手动命名（允许覆盖手动名称）。OpenCode 和 Antigravity 可直接编辑 JSON 文件。Codex 和 Claude Code 可直接编辑 JSON 文件，或要求 Session Namer 技能配置插件。

项目配置覆盖全局同名字段。设置 `"enabled": false` 可停用自动命名。

完整默认配置、选项范围、模板字段、标题示例、配置文件路径及 Pi 命令见[配置参考](docs/configuration.md)。

## 平台差异与隐私

| 平台 | 轮次计算 | 模型使用 |
| --- | --- | --- |
| Pi | 已完成的用户与助手对话轮次 | 额外命名请求，使用当前模型或指定模型 |
| Codex | 插件观察到的唯一用户提示轮次 | 当前对话模型，无独立模型请求 |
| OpenCode | 插件观察到的唯一用户提示事件 | 当前对话模型，无独立模型请求 |
| DeepSeek Harness（dsh） | DSH 报告的已完成回合 | 通过 DSH 的 LLM 服务发起额外命名请求，使用当前会话路由或指定模型 |
| Claude Code | 插件观察到的用户提示事件 | 当前对话模型，无独立模型请求 |
| Antigravity | 每轮用户对话的首次模型调用 | 当前对话模型，无独立模型请求 |

- **Pi：** 命名请求会携带 Pi 会话 ID，以供 OpenCode Go 等按会话路由的提供商使用。请求会将有限的对话文本发送给所选模型。文本未经自动脱敏，每次请求会额外消耗模型额度。
- **Codex：** 在 Orca 或 Herdr 中更新受支持的宿主标签，在独立客户端中使用原生命名工具。未确认的写入不会阻塞任务结束。部分在客户端界面直接设置的名称无法与默认标签区分。
- **OpenCode：** 到达检查点时，当前模型调用会话级工具，渲染并确认 OpenCode 原生会话标题。启用 Session Namer 时会跳过 OpenCode 自带标题生成，已有或手动修改的标题会保留。本次请求中的命名指令不会写入对话历史。
- **DeepSeek Harness（dsh）：** 通过 Orca CLI 更新本地 Orca Chat 和 Bot 支线标签。命名请求会将选中的对话文本发送给当前路由并额外消耗模型额度；只有宿主确认标签写入后才记录检查点。
- **Claude Code：** 使用本地 SDK 管理标题元数据；终端标题能否即时更新取决于客户端。
- **Antigravity：** 使用当前对话模型和本地 MCP 标题工具。受支持的 Orca Chat 和 Orca Bot 窗口会在确认后自动更新标签；独立 Antigravity 仍需在标题编辑器中应用建议。

详细的轮次计算、手动名称保护、重试策略、数据处理和故障排查见[平台行为、隐私与保护规则](docs/platform-behavior.md)。

## 文档

- [DeepSeek Harness 插件使用指南](docs/DETAIL.zh.md)
- [配置参考](docs/configuration.md)
- [平台行为、隐私与保护规则](docs/platform-behavior.md)
- [开发与测试](docs/development.md)

## 许可证

[MIT](LICENSE)。
