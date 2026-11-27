# npm 上的 pi-session-namer 功能调查

调查日期：2026-10-14。对象为 Joshua Zeng（`joshua-zyy`）发布的 **0.3.2**，MIT 许可证；本地对照为提交 `61d8a90`。以实际 npm 发布包为准，发布元数据指向 Git 提交 `1d10dfd719438f457a29641ae05973af21e795d4`；该提交的 `src/index.ts` 与发布包 SHA-256 一致。[发布元数据](https://registry.npmjs.org/pi-session-namer/0.3.2)、[package.json][package]

这个包已具备自动命名、任务分类、进度更新和手动名称保护。它更侧重“日期＋分类＋主题＋进度”，不能直接替代本地要求的“语义图标＋任务＋内容、总长 24 个可见字符、第 2/4/10 轮”。

## 已实现的功能

| 功能 | 0.3.2 的实际行为与依据 |
| --- | --- |
| 默认名称 | `{date}｜{type}｜{topic}｜{progress}`。日期是会话创建日期的 `MMDD`，生成后保持稳定；例如 `1014｜修复｜处理 OAuth 回调错误｜待审查`。[默认配置][defaults]、[日期状态][date] |
| 首次与周期触发 | 没有自动名称时，在 `agent_settled` 后尝试命名；成功后每 `checkEveryTurns` 次运行结束重新检查，默认 4。假设首轮成功且没有其他触发，检查发生在第 **1、5、9、13…** 次运行结束。计数的是运行结束事件，并未按成功的用户对话重建轮次。设置 0 只禁用周期检查。[触发与计数][trigger] |
| 压缩后触发 | `session_compact` 只标记待处理，在下一次 `agent_settled` 时命名，压缩事件本身不会立即调用模型。[事件处理][trigger] |
| 自定义模板 | 支持 `{date}`、`{type}`、`{topic}`、`{progress}`；必须同时包含 `{type}` 和 `{topic}`。可去掉日期或进度、改变顺序和分隔符；配置变更需 `/reload`。[配置校验][config]、[渲染][parse] |
| 分类与语言 | 八个默认分类覆盖功能、设计、修复、优化、发布、探索、文档、研究；`types` 可自行修改。`nameLanguage: auto` 跟随对话主要语言，也可配置 `zh` 等。分类选择只受提示词约束，解析器不核对返回值是否属于配置列表。[默认分类][defaults]、[提示词][prompt]、[解析][parse] |
| 模型 | 默认沿用主会话模型；可设 `provider/modelId` 作为专用命名模型。有模型和认证才调用，专用模型不可用时回退主模型。[模型选择][model] |
| 思考等级 | 支持 `inherit/off/minimal/low/medium/high/xhigh/max`。默认读取主会话当前等级，依据模型映射降低不支持的等级；只对已知 Anthropic/OpenAI API 写入对应参数，其他 API 不额外传参。[思考选项与请求][thinking] |
| 时区 | `auto` 使用操作系统时区，也接受 IANA 时区；无效配置回退操作系统时区。用于生成创建日期。[时区与日期][zone] |
| 手动保护 | 用户或其他扩展改变名称时会持久锁定；支持主动锁定和解锁。手动刷新也不会越过锁定，需先解锁。[名称事件][manual]、[命令][commands] |
| 历史与恢复 | 将自动名称、分段、日期、时区、锁定、周期计数、最近 5 条名称变更写入 session custom entry。状态读取扫描所有 `getEntries()`，命名文本则取当前 `getBranch()`。[状态][state]、[保存历史][run] |
| 内容与隐私范围 | 最近最多 12 条用户/助手文本及压缩摘要，总计最多约 5000 个 UTF-16 单元；最新消息最多 2000、较早消息最多 700。可附工具名称，不直接附工具参数、工具结果、图片或 thinking 块。文本及压缩摘要中的敏感内容没有额外脱敏，会发给命名模型。[上下文提取][context] |

可用命令为 `/session-name-refresh`、`/session-name-lock`、`/session-name-unlock`、`/session-name-status`。状态命令显示当前名称、锁定与下一次周期检查；没有内置配置编辑器或历史查看命令。[命令实现][commands]

## 与本地插件的关键差别

| 用户原需求 | npm 包 0.3.2 | 本地插件 |
| --- | --- | --- |
| 第 2/4/10 轮命名 | 只有固定周期 `checkEveryTurns`，没有任意检查点数组。[触发][trigger] | 默认 `renameAt: [2, 4, 10]`，按成功完成的用户对话计数。[配置](../src/config.ts)、[轮次](../src/naming.ts) |
| `图标 任务 \| 任务内容` | 没有 `{icon}`、`{task}`、`{summary}`；可以写固定图标，也可尝试将图标作为分类，但没有语义图标映射和校验。提示词还要求不包含项目名。[配置][config]、[提示词][prompt] | 默认 `{icon} {task} \| {summary}`，从 7 个语义图标选取，任务可保留项目名。[命名](../src/naming.ts) |
| 整行总长度限制 | **没有整行上限，也没有 `maxLength`。** 只有 type 最多 24、topic 最多 60、progress 最多 16 个 UTF-16 单元；模板字面量和重复字段可以继续扩大总长。[解析与渲染][parse] | 默认整行最多 24 个 grapheme（可见字符），可配置 8–200，保留模板并缩短字段。[配置](../src/config.ts)、[渲染](../src/naming.ts) |
| Emoji 完整性 | 使用正则计数和 `slice`，按 UTF-16 单元截取，可能截断代理对或组合 Emoji。[解析][parse] | `Intl.Segmenter` 按 grapheme 计数和截取。[配置](../src/config.ts) |
| 配置范围 | 只读取硬编码的 `~/.pi/agent/session-namer.json`；不读取项目覆盖，也不遵循自定义 agent 目录。[配置路径][config] | 使用 Pi agent 目录，受信任项目 `.pi/session-namer.json` 可覆盖。[配置](../src/config.ts) |

**不建议同时启用两个包。** 两者使用同名全局配置文件且配置字段不兼容：本地配置会被 npm 包忽略其字段并采用默认值；npm 包配置会被本地校验判为未知选项。两者还都使用 `pi-session-namer` 作为 custom entry 类型，但状态结构不同；上游读取时未做结构校验，可能将本地记录误认为上游状态。此外，两边都会修改同一个 session 名称。[上游配置/状态][config]、[上游状态读取][state]、[本地配置](../src/config.ts)、[本地状态](../src/naming.ts)

## README 与实现不一致、以及验证边界

- README 的模型输出列表仍包含 `KEEP` 和两段格式；实际提示词在启用进度时要求三段格式，解析器只将 `SKIP` 识别为特殊结果，`KEEP` 会被视为无效返回值。名称保持不变，但会走无效结果处理，手动刷新会警告。[README][readme]、[提示词][prompt]、[解析][parse]
- README 称“没有变化则什么也不做”；实现确实不改名、不增加历史，但仍追加一条状态记录并重置周期计数。[README][readme]、[更新流程][run]
- 自动无效结果或异常累计 3 次后停止继续自动请求；有效结果和 `SKIP` 会清零该计数。自动异常不提示，手动刷新异常才显示错误。请求代码未设置超时或会话切换取消，未校验请求完成后是否仍为原会话。[请求][thinking]、[更新流程][run]

本次只审查发布源码与本地源码，未安装这个 npm 包、未改写 Pi 配置、未调用真实模型，也未验证其与当前 Pi 版本的实际兼容性。

[package]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/package.json
[defaults]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L7-L28
[config]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L35-L60
[zone]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L62-L72
[date]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L187-L192
[context]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L74-L125
[parse]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L127-L174
[state]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L176-L192
[model]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L194-L204
[prompt]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L206-L221
[thinking]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L223-L253
[run]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L268-L315
[manual]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L317-L338
[trigger]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L330-L348
[commands]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/src/index.ts#L350-L367
[readme]: https://github.com/joshua-zyy/pi-session-namer/blob/1d10dfd719438f457a29641ae05973af21e795d4/README.md#L119-L145
