# Session Namer

[English](README.md) | 简体中文

面向 Pi、Codex 和 Claude Code 的会话自动命名插件。在指定对话轮次或每隔若干轮对话后自动生成会话名称。支持语义图标、任务、项目、日期、分类及进展等模板字段，并自动限制标题长度。

默认示例：`🔧 插件开发 | 自动命名会话`。使用各平台原生会话名称。

## 安装

### Pi

要求 Pi 1.2.0 至 1.x、Node.js 22.19.0 或以上。本项目使用 Pi 1.2.0 和 1.6.0 的 SDK 验证。

```sh
pi install npm:@terencel/session-namer
```

已有 Pi 会话运行 `/reload` 后生效，新会话直接加载。开发时可在项目根目录运行 `pi -e ./src/index.ts`。如已通过本地路径安装同一插件，先移除该安装条目，再安装 npm 版本。

从 `@terencel/pi-session-namer` 迁移时，先运行 `pi remove npm:@terencel/pi-session-namer`，再安装新包。已有 Pi 配置和本插件的历史命名记录会自动兼容。

### Codex

要求 Node.js 22.19.0 或以上，以及支持插件、生命周期 Hook 和当前任务原生命名工具的 Codex 本地客户端。通过 GitHub Marketplace 安装：

```sh
codex plugin marketplace add yoonshilee/session-namer --ref main
codex plugin add session-namer@session-namer
```

刷新或重启 Codex，查看 `/hooks` 并审核本插件的 `UserPromptSubmit`、`PostToolUse`、`Stop`、`Interrupt` Hook。信任后，新对话自动生效。同一会话只启用一个自动命名插件。通过插件配置调整模板、语言与频率，无需修改全局 `AGENTS.md`。

本插件通过用户自定义 Marketplace 分发；当前 OpenAI 官方公开插件目录不接纳包含生命周期 Hook 的插件。

### Claude Code

要求 Node.js 22.19.0 或以上，以及支持插件和生命周期 Hook 的 Claude Code。本项目以 Claude Code 2.1.332 验证。

```sh
claude plugin marketplace add yoonshilee/session-namer
claude plugin install session-namer@session-namer
```

也可以在 Claude Code 中运行 `/plugin install session-namer --marketplace yoonshilee/session-namer`。插件复用 Claude Code 当前配置的模型及认证，无需单独设置命名模型；首次实际改名会在插件数据目录安装固定版本的官方 Claude Agent SDK，用于读写当前会话的标题元数据。按客户端权限规则批准该插件的命名命令。开发时可运行 `claude --plugin-dir .`。

## 配置

### 配置位置

| 平台 | 全局 | 项目 |
| --- | --- | --- |
| Pi | `~/.pi/agent/terencel-session-namer.json`（设置 `PI_CODING_AGENT_DIR` 时使用该目录） | `.pi/terencel-session-namer.json`（仅受信任项目生效） |
| Codex | 插件写入目录 `PLUGIN_DATA/config.json`；默认安装渠道通常为 `~/.codex/plugins/data/session-namer-session-namer/config.json` | `.codex/terencel-session-namer.json` |
| Claude Code | 插件写入目录 `CLAUDE_PLUGIN_DATA/config.json`；通过默认 Marketplace 安装时通常为 `~/.claude/plugins/data/session-namer-session-namer/config.json` | `.claude/terencel-session-namer.json` |

Pi 可运行 `/session-namer config` 或 `/session-namer config project` 编辑配置；Codex 和 Claude Code 可直接编辑 JSON，或明确要求 Session Namer 技能配置。项目配置覆盖全局同名字段。

只需填写要修改的字段，其他字段继承全局配置或以下默认值。保存后下一次触发生效，无需重启 Pi。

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

### 配置项与可填的值

| 选项 | 含义 |
| --- | --- |
| `enabled` | `true` 开启自动命名；`false` 关闭自动命名。 |
| `template` | 非空单行字符串，使用下表的模板字段，自由排列并添加分隔符。 |
| `maxLength` | 8–200 的整数；限制整行可见字符数，含图标、空格、日期与分隔符。 |
| `renameAt` | 1–10000 的整数数组，例如 `[1, 3, 10]`；`[]` 禁用固定轮次，重复值自动去重。 |
| `renameEvery` | 0–10000 的整数；`0` 禁用周期命名，`N` 每完成 N 轮重新识别一次。 |
| `model` | `"inherit"` 使用当前模型；Pi 还支持已配置的 `"provider/model"`。Codex 和 Claude Code 只支持 `"inherit"`。 |
| `language` | `"auto"` 跟随对话主要语言，或有效语言标签，如 `"zh-CN"`、`"en"`、`"ja"`。 |

### 标题模板

| 字段 | 内容 | 示例 |
| --- | --- | --- |
| `{icon}` | 语义图标，按工作类型选择 | 🔧 |
| `{task}` | 核心任务或项目 | Pi 插件 |
| `{topic}` | 与 `{task}` 相同 | Pi 插件 |
| `{summary}` | 当前具体动作与对象 | 修复命名逻辑 |
| `{type}` | 工作类别，跟随配置语言 | 修复 / fix |
| `{progress}` | 根据对话识别的当前进展 | 待测试 / Testing |
| `{project}` | 当前工作目录的名称，不使用完整路径作为标题字段 | session-namer |
| `{date}` | Pi 会话创建日期 / Codex 和 Claude Code 首次观察日期，系统本地时区，`MMDD` 格式 | 1126 |

模板至少包含一个模型生成字段（`icon`、`task`、`topic`、`summary`、`type`、`progress`）。可以省略、重复或调整字段顺序。图标可选分析 🔎、实现/修复 🔧、测试 🧪、交付 📦、审查 👀、文档 📝、环境/工具 ⚙️；任务、类别、内容和进展由模型生成，并保留技术标识原文。超出长度时缩短可变文本字段，保留图标、日期和模板分隔符，不切断 Emoji 或组合字符。

| 模板 | 示例结果 |
| --- | --- |
| `{icon} {task}｜{summary}` | 🔧 Pi 插件｜修复命名逻辑 |
| `[{project}] {summary}` | [session-namer] 修复命名逻辑 |
| `{date}｜{type}｜{topic}｜{progress}` | 1126｜修复｜Pi 插件｜待测试 |
| `{type}({project}): {summary}` | fix(session-namer): repair naming |

含项目路径名或较多字段时，可提高 `maxLength`。例如：

```json
{
  "template": "{date} [{project}] {type} | {summary} | {progress}",
  "maxLength": 48,
  "language": "zh-CN"
}
```

### 命名频率

固定轮次与周期轮次可以独立启用或组合；相同轮次只命名一次。

| `renameAt` | `renameEvery` | 实际触发轮次 |
| --- | --- | --- |
| `[2, 4, 10]` | `0` | 第 2、4、10 轮（默认） |
| `[]` | `3` | 第 3、6、9、12…轮 |
| `[1]` | `5` | 第 1、5、10、15…轮 |
| `[2, 4, 10]` | `4` | 第 2、4、8、10、12、16…轮 |
| `[]` | `0` | 不自动触发，仍可手动命名 |

例如只想每完成三轮对话重新识别一次：

```json
{
  "renameAt": [],
  "renameEvery": 3
}
```

配置和命名记录使用独立标识。Pi 新配置文件缺失时，兼容本插件的 `terencel-pi-session-namer.json`、0.1.0 配置字段及已有命名记录。第三方同名 npm 插件的配置及命名记录仍保持独立。多个自动命名插件仍会操作同一个会话名称，因此同一会话只启用一个。

## Pi 命令

| 命令 | 行为 |
| --- | --- |
| `/session-namer` 或 `/session-namer status` | 查看有效配置、已完成轮次、命名记录及手动名称保护状态 |
| `/session-namer now` | 完成至少一轮对话后立即命名；允许覆盖手动名称 |
| `/session-namer on` | 本次打开的会话启用自动命名 |
| `/session-namer off` | 本次打开的会话停用自动命名 |
| `/session-namer config` | 编辑全局配置 |
| `/session-namer config project` | 编辑项目配置 |

`on`/`off` 是临时覆盖，重载、恢复或切换会话时清除；长期停用请在配置中设置 `enabled: false`。

## Pi 轮次与保护规则

一条用户消息收到助手的完整回复算一轮；工具循环、自动续写和命令不单独增加轮次。中止或失败的回复不计入，重试成功后计入。用户在运行中追加的消息分别计数，命名等到本次运行完全结束后执行。

恢复、重载和压缩后，从当前分支重建已完成轮次和命名记录。一次跨过多个触发点时合并为一次命名；周期触发只补做最近的周期倍数，不逐轮追补。并发运行结束事件只处理同一触发点一次。

检测到手动名称，或其他插件修改了名称后，自动命名会停止覆盖。清空名称或运行 `now` 可恢复。输入新消息、切换分支或会话、重载、关闭时取消未完成的请求；晚到结果不会写入新会话。请求超时或返回无效字段时保留原名称，未完成节点在下次完整回复时重试。

每次请求只保留并发送当前分支开头两条和最近十条用户/助手文本，每条最多 1000 个字符，不发送工具结果、图片或思考块。模型没有工具可调用。命名资料与结果不进入主会话的模型上下文，命名记录通过 Pi 的 custom entry 保存在 session 中。会话文本未经自动脱敏，按所选模型的服务范围处理。

命名请求使用 Pi 原生认证，默认复用当前模型，也可指定专用模型。指定模型不可用时保留原名称，避免自动切换到其他模型。每次命名会额外消耗模型额度，记录包含该请求的 usage，但 Pi 的主会话费用统计不会自动汇总这些额外请求。

## Codex 轮次、隐私与保护规则

Codex 根据插件开始观察后的唯一用户提示轮次触发固定与周期检查点；不会重新读取已有会话历史来统计轮次。当前模型在完成用户任务之后生成命名字段，调用共享渲染器并通过原生 `set_thread_title` 写入当前任务。没有独立模型请求或额外 API 密钥。原生命名工具调用失败、不可用或缺少成功确认时，不阻塞用户任务的结束。Stop Hook 清除待确认的命名尝试，不将检查点标记为已完成，后续提示仍可重试。插件不会写入 Codex 内部数据文件。

例如，非交互 `codex exec` 在某些客户端中不提供 `set_thread_title`：此时 Hook 仍可计数，但无法写入标题。支持该原生工具的客户端正常自动命名。

插件只在自身数据目录保存轮次、哈希标识与检查点确认状态，不保存用户提示、对话正文或标题明文。通过原生命名工具观察到的非自动改名会停止该会话的自动命名。当前无法可靠检测所有客户端界面直接改名的情况；如需锁定名称，请在配置中设置 `enabled: false`。Pi 的手动名称保护规则保持不变。

手动使用共享渲染器的输入格式如下，`fields` 仅需提供模板使用的模型字段，`project`、`date` 由调用方提供：

```sh
node src/codex.ts render <<'JSON'
{"config":{"template":"{icon} {project} | {summary}","maxLength":40},"context":{"project":"session-namer","date":"1127"},"fields":{"icon":"🔧","summary":"修复命名逻辑"}}
JSON
```

## Claude Code 轮次与保护规则

每次 `UserPromptSubmit` 计为一轮，满足检查点时由当前对话模型生成命名字段。通过 Bash 调用插件的命名脚本，脚本为该检查点验证一次性标识、以共享模板渲染标题，并通过官方 Claude Agent SDK 写入和确认当前会话的自定义标题。从已有会话恢复或手动命名时会检查客户端提供的自定义标题，发现用户已手动命名则停止自动覆盖。失败或工具权限不足时最多补做一次，未完成检查点可在后续提示重试。

插件数据仅记录轮次、计划、哈希化会话与标题标识及未完成检查点，不保存对话正文。SDK 仅用于本地标题元数据，不发起额外模型请求。通过 SDK 写入的标题可在会话元数据及恢复列表读取；运行中终端标题的即时显示取决于 Claude Code 客户端。

## 开发验证

```sh
npm install
npm run check
```

使用 Pi SDK 的模拟 provider 验证固定及周期触发、模板、配置覆盖、手动名称保护、取消、无效结果重试和重载去重；另有轮次计数、Unicode 长度、旧配置与命名记录迁移测试。Codex 使用真实 Hook 命令及模拟生命周期/原生命名工具回执验证固定及周期检查点、去重、失败时不阻塞任务和配置覆盖。Claude Code 验证固定与周期检查点、共享模板、手动标题保护、无效请求与有界恢复。

## 许可证

MIT，详见 LICENSE。
