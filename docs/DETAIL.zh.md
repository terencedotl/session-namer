# Session Namer

Session Namer 在可配置的回合检查点自动设置或建议会话标题。它使用模板渲染标题，默认沿用当前会话模型，并保护手动设置的标题，不会覆盖插件之外设置的名称。

支持 Pi、Pi Roam、Codex、DeepSeek Harness（dsh）、Claude Code 和 Antigravity。

## 安装

### DeepSeek Harness（dsh）

要求 DeepSeek Harness 0.3.0-rc.4 或兼容的 0.3.x 版本，并通过 Orca CLI 写入本地 Orca 标签。

```sh
dsh plugin --profile acp add @terencel/session-namer
```

安装或更新 bundle 后，请重新打开会话或重启该 DSH provider。已经启动的 DSH 会话会保留已加载的组合，直到重新打开或重启。

### Pi

```sh
pi install npm:@terencel/session-namer
```

已有会话中运行 `/reload`；新会话会自动加载插件。

### Pi Roam

```sh
pi-roam --pi default plugin install npm:@terencel/session-namer
```

用 `--pi` 按名称选择 Pi，或用 `--dir` 按目录选择。

### Codex

```sh
codex plugin marketplace add terencedotl/session-namer --ref main
codex plugin add session-namer@session-namer
```

刷新或重启 Codex，打开 `/hooks`，审核并信任 `UserPromptSubmit`、`PostToolUse`、`Stop` 和 `Interrupt`。

### Claude Code

```sh
claude plugin marketplace add terencedotl/session-namer
claude plugin install session-namer@session-namer
```

### Antigravity

在 Session Namer 的源码目录中运行：

```sh
agy plugin install "$PWD"
```

新建对话。到达配置的检查点后，Session Namer 会在回复后请求生成标题建议。可在交互式 CLI 中用 `/rename <标题>` 应用，或在应用内编辑对话标题。

## 使用方式

默认在第 2、4、10 轮生成标题，使用模板 `{icon} {task} | {summary}`，最多显示 24 个可见字符。默认命名语言跟随对话。

改为每三轮命名一次：

```json
{
  "renameAt": [],
  "renameEvery": 3
}
```

其他字段保持默认值。省略的字段继承默认值。将 `enabled` 设为 `false` 可关闭自动命名。

完整选项、可用模板字段、示例和各宿主配置路径见[配置参考](https://github.com/terencedotl/session-namer/blob/main/docs/configuration.md)。

## 在 DeepSeek Harness 中使用

在 DSH 中，Session Namer 会在完成的根会话回合后命名本地 Orca Chat 标签页和 Orca Bot 支线会话。子代理会话以及 side/rewind 子会话不会被改名。DSH ACP 会关闭 DSH 自带的模型标题生成；Session Namer 通过 Orca CLI 单独写入 Orca 标签。

- 默认使用当前会话的模型路由。如需改用其他 DSH 模型路由，将 `model` 设为明确的 `provider/model`。
- 每次命名请求只发送当前分支的前两条和最近十条用户/助手文本消息，每条最多 1,000 个字符。工具结果、图片和推理块不会发送，命名模型没有工具。
- 请求通过 DSH 的 LLM 服务发起，用途为 `session-title`，使用最低可用推理强度、2,048 token 输出上限和 60 秒超时。每次改名都会产生额外模型用量；文本不会自动匿名化。
- 在命名请求前后都会保护手动设置的 Orca 标签。失败、取消或未确认的请求会保留该检查点，等待之后的已完成回合重试。
- 检查点状态按哈希后的会话标识存放在 `<DSH_HOME>/terencel-session-namer-state/`。只有 Orca 确认标签写入后才会记录检查点。

DSH 的配置文件为 `~/.dsh/terencel-session-namer.json`（或 `$DSH_HOME/terencel-session-namer.json`）：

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

`model: "inherit"` 使用当前会话路由。`language: "auto"` 跟随对话的主要语言，也可以使用 `"en"`、`"zh-CN"` 等语言标签。

排查问题时，运行 `dsh --profile acp --dump-config`，确认其中有 `terencel-session-namer` 行，并确认 Orca CLI 提供 `agent show`、`bot chats` 和 `chat rename`。

## 隐私与限制

命名会发起额外的模型请求；命名材料和模型响应不会进入主模型上下文。会话文本会发送到所选路由，且不会自动匿名化。手动标题保护与重试行为在不同宿主上略有差异，详见[平台行为说明](https://github.com/terencedotl/session-namer/blob/main/docs/platform-behavior.md)和[完整 README](https://github.com/terencedotl/session-namer/blob/main/README_zh.md)。
