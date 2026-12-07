# Session Namer

[English](README.md) | 简体中文

面向 Pi、Codex 和 Claude Code 的会话自动命名插件，也为 Antigravity 按轮次生成标题建议。

示例：`🔧 插件开发 | 自动命名会话`

## 功能

- 在指定对话轮次或固定周期自动命名。
- 自定义标题模板，支持语义图标、任务、摘要、分类、进展、项目和日期。
- 设置命名语言及支持 Unicode 的标题长度限制。
- 按项目覆盖配置，并保护已检测到的手动名称。

## 安装

要求 Node.js 22.19.0 或以上。同一会话只启用一个自动命名插件。

### Pi

要求 Pi 1.2.0 至 1.x，已使用 SDK 1.2.0 和 1.6.0 验证。

```sh
pi install npm:@terencel/session-namer
```

已有会话运行 `/reload` 后生效，新会话直接加载插件。

如从旧包 `@terencel/pi-session-namer` 迁移，先运行 `pi remove npm:@terencel/pi-session-namer`。已有配置及命名记录保持兼容。如已通过本地路径安装同一插件，先移除该安装条目，再安装 npm 版本。

### Codex

要求支持插件、生命周期 Hook 和当前任务原生命名工具的 Codex 本地客户端。通过自定义 GitHub Marketplace 安装：

```sh
codex plugin marketplace add terencedotl/session-namer --ref main
codex plugin add session-namer@session-namer
```

刷新或重启 Codex，在 `/hooks` 中审核并信任 `UserPromptSubmit`、`PostToolUse`、`Stop` 和 `Interrupt`。插件在新对话中生效。通过插件配置调整命名规则，无需修改全局 `AGENTS.md`。

### Claude Code

要求支持插件和生命周期 Hook 的 Claude Code，已使用 Claude Code 2.1.332 验证。

```sh
claude plugin marketplace add terencedotl/session-namer
claude plugin install session-namer@session-namer
```

也可以在 Claude Code 中运行 `/plugin install session-namer --marketplace terencedotl/session-namer`。首次命名时会在插件数据目录安装固定版本的官方 Claude Agent SDK，用于管理会话标题元数据。按客户端权限规则批准命名命令。

### Antigravity

从 Session Namer 源码目录安装。已在 Antigravity CLI 1.5.25 验证。

```sh
agy plugin validate --strict .
agy plugin install "$PWD"
agy plugin list
```

开启新对话。到达配置轮次时，Session Namer 会提示助手在回复后给出标题建议。如客户端提示授权，请批准本地标题工具。可在交互式 CLI 中使用 `/rename <title>` 应用，或在 Antigravity 桌面版编辑会话标题。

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
| Claude Code | `CLAUDE_PLUGIN_DATA/config.json`（通常为 `~/.claude/plugins/data/session-namer-session-namer/config.json`） | `.claude/terencel-session-namer.json` |
| Antigravity | `~/.gemini/config/session-namer/config.json` | `.agents/terencel-session-namer.json` |

Pi 可运行 `/session-namer config` 或 `/session-namer config project` 编辑配置，运行 `/session-namer` 查看状态，运行 `/session-namer now` 手动命名（允许覆盖手动名称）。Antigravity 可直接编辑 JSON 文件。Codex 和 Claude Code 可直接编辑 JSON 文件，或要求 Session Namer 技能配置插件。

项目配置覆盖全局同名字段。设置 `"enabled": false` 可停用自动命名。

完整默认配置、选项范围、模板字段、标题示例、配置文件路径及 Pi 命令见[配置参考](docs/configuration.md)。

## 平台差异与隐私

| 平台 | 轮次计算 | 模型使用 |
| --- | --- | --- |
| Pi | 已完成的用户与助手对话轮次 | 额外命名请求，使用当前模型或指定模型 |
| Codex | 插件观察到的唯一用户提示轮次 | 当前对话模型，无独立模型请求 |
| Claude Code | 插件观察到的用户提示事件 | 当前对话模型，无独立模型请求 |
| Antigravity | 每轮用户对话的首次模型调用 | 当前对话模型，无独立模型请求 |

- **Pi：** 命名请求会将有限的对话文本发送给所选模型。文本未经自动脱敏，每次请求会额外消耗模型额度。
- **Codex：** 依赖原生命名工具，非交互会话可能不提供该工具。未确认的命名调用不会阻塞任务结束，且无法可靠检测所有客户端界面直接改名的情况。
- **Claude Code：** 使用本地 SDK 管理标题元数据；终端标题能否即时更新取决于客户端。
- **Antigravity：** 需要通过客户端的会话标题编辑功能应用建议。

详细的轮次计算、手动名称保护、重试策略、数据处理和故障排查见[平台行为、隐私与保护规则](docs/platform-behavior.md)。

## 文档

- [配置参考](docs/configuration.md)
- [平台行为、隐私与保护规则](docs/platform-behavior.md)
- [开发与测试](docs/development.md)

## 许可证

[MIT](LICENSE)。
