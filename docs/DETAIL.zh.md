# Session Namer

Session Namer 在可配置的回合检查点自动设置或建议会话标题。它使用模板渲染标题，默认沿用当前会话模型，并保护手动设置的标题，不会覆盖插件之外设置的名称。

支持 Pi、Pi Roam、Codex、OpenCode、DeepSeek Harness（dsh）、Claude Code 和 Antigravity。

## 安装

### DeepSeek Harness（dsh）

源码中的 bundle 支持从 0.3.0-rc.2 开始的 DSH 0.3.x 和从 0.4.0-rc.1 开始的 0.4.x。写入本地标签需要 Orca CLI。要安装本地版本，请在构建后的源码目录中运行 `dsh plugin --profile acp add "$PWD"`。npm 上的 0.9.2 版本声明范围为 `>=0.3.0-rc.4 <0.4.0-0`。下方命令用于安装该发布版。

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

### OpenCode

在 Session Namer 的源码目录中，把该目录加入 `~/.config/opencode/opencode.json` 的 `plugins` 数组，然后重载或重启 OpenCode：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/session-namer"]
}
```

Session Namer 在配置的检查点沿用当前对话模型，通过 `session_namer_title` 工具写入并确认 OpenCode 原生会话标题；启用时会跳过 OpenCode 自带的标题生成，忽略子会话并保护手动标题。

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

轮次和哈希后的检查点数据保存在各宿主自己的插件存储中，插件不会保存原始对话文本。Codex、Claude Code、OpenCode 和 Antigravity 沿用当前对话模型命名。Pi 和 DeepSeek Harness 会使用所选模型路由发起额外的命名请求；命名模型会收到选中的对话文本，文本不会自动匿名化，命名材料不会进入主模型上下文。手动标题保护与重试行为在不同宿主上略有差异，详见[平台行为说明](https://github.com/terencedotl/session-namer/blob/main/docs/platform-behavior.md)和[完整 README](https://github.com/terencedotl/session-namer/blob/main/README_zh.md)。
