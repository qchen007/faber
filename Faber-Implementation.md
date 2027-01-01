# Faber 功能实现核查

## 会话与项目文件 W1–W5

所有任务共用会话输入框、历史和工作面板。操作与数据保留方式见 [README](./README.md#项目与会话权限)。[原设计](./Faber-Project-Files.md)保留了执行、权限和恢复机制的取舍。

| 范围 | 实现与测试证据 |
| --- | --- |
| W1 目录与任务 | [Main 原生选择](./app/desktop/src/main/ipc/agent.ts)将已选择的真实目录交给运行进程，公开协议拒绝直接指定路径。绑定代次、任务运行、审批决定与加密步骤在 [SQLite](./packages/adapters/storage/sqlite/repositories/workbench.ts) 保存。项目名称和绑定目录跨重启保留。[会话迁移](./packages/adapters/storage/sqlite/migrations/workspace.ts)按原项目恢复缺失的会话。同一会话共享成功问答，工具记录单独保存 |
| W2 只读分析 | [文件边界](./builtin/tools/workspace/tree.ts)检查目录与文件身份、忽略项、链接、文本及大小。[项目工具](./app/desktop/src/runtime/bootstrap/coding.ts)沿用 kernel 的轮次、消息组、工具配对和预算机制。[项目概况](./builtin/tools/workspace/overview.ts)在首轮生成前读取目录与说明，文件证据随任务加密保存。项目消息必须具备可用的目录和工具模型。“仅可查看”只提供列表、搜索和读取。调用模型和查看范围内的文件无需审批 |
| W3 候选版本 | [Candidate](./builtin/tools/workspace/candidate.ts) 在实际工作树的内存快照上生成多文件候选，修改已有文件须读过对应版本且文字唯一，换行与 BOM 保留。每次修订独立保存，旧版本只供查看。[消息审查卡片和工作面板](./app/desktop/src/renderer/features/chat/coding/Review.tsx)按版本展示差异、检查、证据和回执 |
| W4 受限检查 | [检查执行器](./packages/adapters/sandbox/runners/project.ts)用隔离的 QuickJS WASM 执行同步 JS/TS 测试，支持相对模块。Docker 适配器用于依赖完整 Node 环境的 Vitest，要求固定镜像和相符锁文件。检查结论关联快照摘要与候选 id，不能由模型声明 |
| W5 应用与恢复 | [Host 命令](./packages/runtime/src/host/workbench.ts)区分接受、应用、继续、比较和反向差异。[写回实现](./builtin/tools/workspace/write-set.ts)每次预检目标、按会话权限确认并逐文件复核。由旧运行的闭合检查点继续会创建新运行，不重放工具，同一应用请求标识可核对原结果 |

**验证记录**　Windows，Node 26.15.0。类型检查、前端静态检查、生产构建通过。46 个文件的 149 项非桌面测试通过（含在支持链接的环境补跑的两项），16 个文件的 32 项 Electron 测试通过。以下测试均在临时数据或副本上执行。

- [目录与候选](./tests/integration/actions/worktree.test.ts) 覆盖 Windows 硬链接、目录联接、路径别名、目录替换、审批中人工编辑、拒绝第二个文件及撤销冲突。受限环境禁止建立链接时单独跳过链接用例，上述完整回归在允许建立链接的环境执行。
- [宿主与重启](./tests/integration/runtime/workbench.test.ts) 使用本地固定工具响应，在 Faber 查询和测试源码的副本中定位 `searchChats` 和 `client.search`。覆盖会话权限、按需读取、去重、加密记录、换根、重启读取、检查点继续和过期审查。第二个文件派发登记后注入确认丢失，重建 Host 后验证已知与未知回执分开处理。
- [隔离检查](./tests/integration/actions/project-check.test.ts) 真实执行先失败后通过的 TS 用例，覆盖无测试、缺失依赖、不可访问宿主接口、超时与取消。[容器契约](./tests/integration/actions/container.test.ts) 使用模拟子进程核对启动参数、容器清理、无效结果与日志过滤。
- [桌面验收](./tests/e2e/workbench.test.ts) 使用真实 Electron、SQLite 和 WASM，替换原生对话框选择结果与模型服务。测试从目录绑定、发现代码、失败复现、修改与新增两个文件、目标测试通过，到重启、审查、写回和反向恢复。验证模型请求次数、实际落盘内容与窄窗布局。

**当前边界**

1. 尚未使用真实推理模型验证自主定位质量。第 3 节的项目名搜索样例只做了只读定位测试。端到端修复采用独立 TS 样例。Docker 环境未提供，完整容器内 Vitest 执行和进程树清理仍需实机验证。未提供通用终端或无人值守写回。
2. W1 沿用应用级保留模式，增加下次启动生效的设置开关，尚未按项目分库。临时模式不写回。任务规格、输入输出和操作摘要可能包含代码，仍明文保存。源码证据、差异正文、检查与比较内容单独加密。两个模式均在本机保留项目名和绑定目录位置、身份与代次。
3. 首版使用有上限的内存快照，分析时也会本地扫描允许的文本。会话权限控制工具范围，读取和向所选模型发送相关片段无需逐轮确认。目录变化可能使检查点失效，需要创建新任务。当前没有自动 Git 脏文件统计或整仓任意命令执行。
4. 写入采用相同目录临时文件替换或排他创建，多文件操作没有跨文件事务。外部程序仍可能在最终检查和替换之间更改文件，不能保证保留所有文件系统扩展属性。反向差异只针对已有成功回执且当前内容一致的文件。重启故障使用存储故障注入，未验证真实断电。

## Agent 迭代记录

本节跟踪 [Agent 详细实现方案](./Faber-Agent-Implementation-Plan.md) D01–D11 的首版实现，基线为 `d565e0c`。后续章节保留原有聊天版本的核查记录。操作说明见 [README](./README.md#在会话中添加文件)。

| 阶段 | 主要落点 | 阶段结束时运行的检查 |
| --- | --- | --- |
| D01、D02 | [协议](./packages/protocol/src/commands/agent.ts)、[运行控制](./packages/runtime/src/host/runs/run-manager.ts)、[增量建表](./packages/adapters/storage/sqlite/migrations/agent-runs.ts) | TypeScript 通过，82 项测试通过。含旧请求兼容、重复提交、写入与确认故障 |
| D03、D04 | [工具视图](./packages/extensions/src/catalog/contributions/tool.ts)、[策略](./packages/actions/src/policy/evaluate.ts)、[受控派发](./packages/actions/src/execution/dispatch.ts)、[调用与回执](./packages/adapters/storage/sqlite/repositories/action-calls.ts) | TypeScript 通过，86 项测试通过。含审批失效、重复派发、取消竞争 |
| D05、D06 | [指定修订导出](./builtin/tools/artifacts/export.ts)、[上下文选择](./packages/kernel/src/context/assembly/select.ts)、[用量](./packages/kernel/src/context/budget/usage.ts) | 修复 Windows 路径大小写误判后，TypeScript 和 90 项测试通过 |
| D07、D08 | [模型准备与发送](./app/desktop/src/main/models/agent-request.ts)、[分片聚合](./packages/adapters/models/streaming/aggregate.ts)、[受控读取](./builtin/tools/workspace/read-text.ts) | TypeScript 和 93 项测试通过。含重定向、断流、来源替换、续读 |
| D09、D10 | [推理决策](./packages/kernel/src/loop/turns/advance.ts)、[桌面驱动](./app/desktop/src/runtime/bootstrap/agent-driver.ts)、[执行轨迹](./app/desktop/src/renderer/shared/execution/AgentTimeline.tsx)、[引用](./packages/artifacts/src/review/citations.ts) | TypeScript 和 95 项测试通过。修复文件尾换行导致的行号偏差，Electron 25 项通过 |
| D11 | [单处替换](./builtin/tools/workspace/apply-patch.ts)、[授权检查](./builtin/tools/workspace/run-check.ts)、[脚本解析](./packages/adapters/sandbox/runners/check.ts) | 首轮 TypeScript 和 97 项测试通过。随后补测真实桌面进程中的读、写、检查及版本核对 |

**最终回归环境**　Windows，项目自带 Vitest 和 Electron 测试工具。类型检查、前端静态检查、生产构建、39 个文件的 106 项非桌面测试与 14 个文件的 28 项桌面测试通过。上表各行均为当时全量，不可相加。

**测试证据**

- [请求与提交故障](./tests/integration/runtime/commit-failure.test.ts) 在提交前后注入故障。派发登记确认丢失时没有外部动作，其他可确定的提交不重复执行。
- [桌面验收](./tests/e2e/weekly-report/delivery.test.ts) 使用临时配置、固定资料、真实 Electron 与本机 HTTP 模拟服务，替换系统对话框的选择结果。覆盖 A、B 全部获准，只允许 A，必需资料拒绝，伪造引用，及修改后检查脚本。模拟服务端断言实际请求次数和正文，导出检查最终文件内容。
- [旧库迁移](./tests/integration/artifacts/legacy.test.ts)、[未决回执](./tests/integration/actions/receipts.test.ts)、[审批](./tests/integration/actions/approvals.test.ts) 与 [写入冲突](./tests/integration/actions/program.test.ts) 单独验证恢复和权限边界。

**实施差异和待验证项**

1. 先支持 Chat Completions 原生工具协议。模型测试使用模拟服务，尚未用真实推理模型复验工具选择与引用质量。未使用个人凭据，也未向外部模型发送文件。普通聊天继续使用原协议。
2. 运行与阶段状态复用 Host 和 SQLite。`agent_steps` 关联每步清单、预算、回执和检查点，运行内允许暂停恢复。进程退出后只恢复已提交事实，人工核对未知效果。重新执行需新运行和重新选取资料，未提供跨进程从任意模型轮次续跑。
3. 许可限定本次操作或本次运行的同范围片段。审批由原生窗口发起，聊天卡显示状态。没有长期授权管理面板。用户可取消运行，已有外部效果不会随之撤销。导出仅允许排他创建新文件。写入结果不确定时通过人工核对解除保护，不能充当自动成功凭证。
4. 上下文按完整消息组、优先级和来源筛选，使用保守字节估算与结构化摘要。运行中累计限制为 131,072 Token，当前无真实价格表，费用上限接口仅做了单元验证。文档引用核验只保证能定位片段，内容结论仍应人工核对。
5. 单文件补丁只支持已批准片段中的唯一文本替换。使用同一文件句柄复核版本并写入，应用内同目标串行，不承诺能阻止其他程序在检查后同时写入。校验只支持传统 JS 脚本语法，未开放通用命令、任意测试程序或第三方沙箱。

## 原聊天版本核查

**本轮基线**　从 [6243220](https://github.com/qchen007/faber/commit/6243220fadb6cee2eb6d2dbbcda3a27792828c01) 的运行框架出发，以下状态已按聊天、项目与会话、定时任务、插件与技能、设置的桌面重构更新。详见[架构设计](./Faber-Architecture.md)、[目录](./Faber-Directory.md)与[开发计划](./Faber-Development-Plan.md)。

**结论**　用户可在聊天中执行四条本地命令，在项目中组织对话和草稿，也可安排命令在应用运行期间重复执行。草稿能在来源聊天、项目文件和扩展库中查看及修订。可通过已授权的模型连接进行多轮文本对话。一般文件访问、确认导出和第三方扩展安装尚未开放。

## 1. 当前交付与后续边界

| 验收范围 | 已交付 | 剩余工作 |
| --- | --- | --- |
| 桌面产品结构 | 五个功能目录，运行和草稿共享组件。已移除旧的任务、成果一级导航 | 文件、审批和引用组件随真实调用场景接入 |
| 运行可靠性 | 请求去重、超时后的同键核对入口、重连按钮、重试和补读 | 终态写入故障恢复、跨进程重启后的待核对请求恢复 |
| 持久化 | 旧会话自动补建索引，项目、聊天、计划、草稿共用同一数据库 | 大数据分页、保留期限、批量清理 |
| Agent 与扩展 | 静态命令与已授权的多轮文本对话，定时仅触发受限的本地命令 | 通用工具、引用、安装和回滚 |

## 2. 用户现在可以做什么

| 功能入口 | 已接通 | 缺口 |
| --- | --- | --- |
| [新聊天](./app/desktop/src/renderer/features/chat/) | 命令补全、流式 Markdown、会话选模、自动裁剪历史、取消、重试和草稿预览。切换会话时分别保留当前窗口的输入 | 上下文摘要、工具、消息附件、逐步计划与审批 |
| [项目与会话](./app/desktop/src/renderer/features/projects/) | 新建与重命名项目、项目树与详情、标题和消息搜索、置顶、移动、归档、恢复、确认删除。文件列表显示关联草稿 | 项目级指令、文件授权、项目记忆和知识库 |
| [定时任务](./app/desktop/src/renderer/features/schedules/Schedules.tsx) | 创建、编辑、启停、关联项目、立即执行及独立运行记录。支持每天、周一至周五和每周 | 后台常驻、离线补偿、时区选择、节假日历与通知 |
| [插件与技能](./app/desktop/src/renderer/features/extensions/Extensions.tsx) | 分类型创建或找回草稿。与聊天和项目共用[修订编辑器](./app/desktop/src/renderer/shared/artifacts/RevisionDialog.tsx) | 市场、MCP 连接、安装、启用、更新、回滚 |
| [设置](./app/desktop/src/renderer/features/settings/Settings.tsx) | 通用、外观与模型页，支持多连接、模型参数、系统加密凭据和会话选模 | 其他权限撤销、通知和数据清理 |

### 入口、资源与权限

- [启动时注册](./builtin/commands/index.ts#L13)与运行时 `describe` 都只有 `/help`、`/version`、`/skill create`、`/plugin create`。它们均通过 `start` 创建运行。输入 `/` 看候选不创建运行。
- [内置命令目录](./builtin/commands/)另有 12 条未注册声明。会话类为 `/new`、`/clear`、`/compact`，任务类为 `/tasks`、`/cancel`，技能类为 `/skill list|enable|disable`，插件类为 `/plugin list|install|disable|remove`。界面已有新建与取消按钮。目标中的技能安装与移除、插件启用尚未开放。
- [技能创建](./builtin/skills/skill-creator/scripts/create.ts)使用基础模板与元数据校验。[插件创建](./builtin/plugins/plugin-creator/handlers/create.ts)使用最小清单，默认零权限。缺名称返回请求补充的提示，运行可为 `completed` 且没有产物。统计创建成功应检查 `artifactId`。
- 带资源的技能模板、带技能的插件模板、[技能评测样例](./builtin/skills/skill-creator/evals/)、代码审查与数据分析说明、[文件插件清单](./builtin/plugins/filesystem/plugin.json)、[默认 Agent](./builtin/agents/default/agent.yaml) 和 [周报工作流](./builtin/workflows/weekly-report/workflow.yaml) 都没有接入默认执行路径。技能说明中的自动修改、检查触发条件等要求尚待实现。

## 3. 框架逐项核查

下表用原模块名追踪[原有 25 项职责](./Faber-Directory.md#mapping)。新增产物职责单列。跨行的原模块表示其职责发生了拆分。

| 目标模块 | 原职责 | 已核实的实现 | 剩余工作 |
| --- | --- | --- | --- |
| [commands](./packages/commands/src/intent/index.ts) | commands | 局部。命令声明校验、空白分词、最长子命令、前缀补全，区分普通文本、已知命令、未知命令 | 引号与选项语义、参数模式、会话前提、查询和控制类命令。当前参数中的连续空白也会被合并 |
| [runtime](./packages/runtime/src/host/index.ts) | domain、events、runtime、部分 scheduler | 可用。任务与尝试分离，请求去重、同键异参冲突、重试、取消、超时、终态保护、事件游标和启动中断恢复 | 会话和工作区摘要分页、受限并发队列、进度事件、持久化写入故障恢复。当前按微任务启动，未实现队列限流 |
| [extensions](./packages/extensions/src/catalog/snapshots/index.ts) | capabilities、skills、plugins、hooks、部分 tools | 局部。静态来源与版本、同名和能力 ID 冲突检查、按来源停用、插件清单和技能元数据校验。仅信任打包时绑定的处理器 | 技能发现与加载、跨版本目录切换、持久化启停、保留名称规则、依赖、安装与回滚。工具、Agent、Hook 只有定义 |
| [actions](./packages/actions/src/execution/invoke.ts) | security、部分 capabilities、tools、hooks | 局部。[聊天外发](./packages/actions/src/policy/outbound.ts)校验输入与历史问答。按来源核对权限集合，调用前复查绑定对象与取消信号。[桌面配置](./app/desktop/src/runtime/bootstrap/commands.ts#L13)只授予三种来源空权限集 | 文件与网络资源范围、可信审批、凭据引用、一次性决定、调用意图与回执、审计、脱敏。当前策略不足以开放外部写入 |
| [artifacts](./packages/artifacts/src/revisions/index.ts) | 新增，承接部分 storage | 可用。技能与插件两类文本草稿，来源运行、不可变修订、版本冲突检查。差异显示首尾相同行之间的一段变化 | 分页、父修订及恢复来源、校验与确认依据、导出和保留策略。正文只校验非空与长度上限 64,000，编辑后不会自动验证格式 |
| [kernel](./packages/kernel/src/loop/turns/run-turn.ts) | kernel、context、部分 memory | 局部。[上下文组装](./packages/kernel/src/context/index.ts)按 Token 估算、轮数和字节预算保留最近完整问答。运行专属模型代理聚合文本流并检查取消 | 精确分词、摘要、技能选择、工具回填、自主推理终止条件 |
| [sources](./packages/sources/src/index.ts) | memory、knowledge | 定义。只有 `MemoryProvider.recall/write` 类型 | 持久化、授权、纠错、遗忘、资料接入、检索排序、来源及撤权失效 |
| [automation](./packages/automation/src/index.ts) | planner、workflow、multi-agent、scheduler | 局部。日历规则与本机触发接通，同一计划的应触发时刻与排队运行原子写入。工作流仍仅有定义 | 工作流节点、检查点、离线处理、委派、规划及汇总 |
| [protocol](./packages/protocol/src/commands/protocol-command.ts) | protocol、部分 events | 可用。运行命令、设置、模型和临时流式进度分别校验 | 分页、审批和文件导出协议，版本协商 |
| [sdk](./packages/sdk/src/client/index.ts) | sdk、部分 events | 可用。运行、设置和模型客户端、可选订阅、结构化错误、[按运行去重与补读](./packages/sdk/src/stream/index.ts) | 重连自动化、重启后不确定请求的核对、动态目录刷新 |
| [adapters](./packages/adapters/) | storage、models、mcp、sandbox、observability、部分 plugins | 局部。实现 SQLite 和[模型协议适配](./packages/adapters/models/)。运行、事件、可选首版草稿同事务提交。内存和磁盘两种模式，旧库增表兼容，支持项目和会话索引、删除事务及计划时刻去重 | 文件与检索索引、[调用记录](./packages/adapters/storage/sqlite/repositories/tool-calls.ts)、MCP、插件运行进程、隔离与诊断均未实现 |

### 桌面、开发工具和交付

| 区域 | 已接通 | 与设计的差距 |
| --- | --- | --- |
| [Main](./app/desktop/src/main/) 与 [Preload](./app/desktop/src/preload/bridge/agent.ts) | 单实例、窗口隔离、禁用页面 Node、来源与主框架校验、固定请求和事件桥、独立运行进程、10 秒运行命令 IPC 时限、操作确认和加密凭据 | 进程退出可报告不可用，缺少心跳与重连。Electron 渲染器沙箱不能替代第三方插件隔离 |
| [运行进程](./app/desktop/src/runtime/worker.ts) | 启动层注入 SQLite、可信命令、上下文组装和运行专属模型代理，[网关](./app/desktop/src/runtime/gateway/index.ts)校验消息。Host 本身不导入 Electron、模型实现或传输协议 | 网关目前直接将校验后的请求交给同形的 Host 接口。扩展协议时需单测字段转换和版本兼容 |
| [开发者 SDK](./developer/sdk/src/) 与 [CLI](./developer/cli/src/commands/) | SDK 重导出 8 类框架类型，开发命令不进入桌面补全 | `init/validate/test/pack` 都是 TODO，未提供可用 CLI、独立发布包、工程模板和接入指南 |
| [构建](./package.json)与[测试](./tests/) | 类型检查、单元、契约、集成、真实 Electron 端到端和应用构建均可执行 | 没有安装包与签名发行流程。[评测目录](./tests/evaluation/)只有占位，未见自动执行的质量数据集或仓库内 CI 工作流 |

结构上，五个界面功能目录和 11 个框架目录与设计一致。[框架依赖契约](./tests/contract/architecture/boundaries.test.ts)检查框架中的 TypeScript 导入路径。[前端依赖契约](./tests/contract/architecture/renderer.test.ts)检查 TS 和 TSX 的公共入口与功能依赖方向。运行时权限仍由可信进程检查。[旧包别名](./tsconfig.json#L20)仍有 6 个，当前项目源码未见引用，公开兼容性需在删除前另行确认。

## 4. 基线问题的复核与跟踪

以下故障和数据量来自上一轮在内存 SQLite、实际 Host 与 SDK 上的实验。本次对照新实现标记进展，区分代码改动和已验证的结果。

| 计划项 | 发现 | 当前状态 |
| --- | --- | --- |
| A1 | 首次提交已接受但响应丢失，换键重发会生成两份草稿。复用同一键只有一份 | [提交逻辑](./app/desktop/src/renderer/state/use-submission.ts)保留超时操作。[界面故障测试](./tests/e2e/sessions/reconcile.test.ts)核对原请求并保留用户后续输入。尚需验证进程断开及重启后的恢复 |
| 优先修复 A2 | 注入一次只对普通文本结果 `completed` 的 `store.update` 抛错，Host 时限设为 15 毫秒，70 毫秒后查询 | 只读到 `queued/running`，重试得到 `CONFLICT`。用同一存储重建 Host 后才转为 `interrupted`。[RunManager](./packages/runtime/src/host/runs/run-manager.ts#L70)在提交前清除了计时器和活动引用，非草稿提交失败只记录错误 |
| A3 | 首份草稿后再运行 100 次命令，旧侧栏重载时找不到首份草稿 | [工作区查询](./packages/adapters/storage/sqlite/repositories/workspace.ts)已独立返回草稿摘要。自动测试确认旧草稿和会话可查，列表未分页 |
| 随 A3 处理 | 同一草稿连续追加 100 个版本，每次正文为 10,000 个 ASCII 字符加序号 | 第 100 次保存返回 101 份正文，响应 JSON 约 1.02 MB。[Host](./packages/runtime/src/host/index.ts)每次读取并返回完整版本链。这里只测了数据量，没有测量实际 IPC 延迟 |
| 模型外发与材料边界 | [授权](./packages/actions/src/policy/outbound.ts)、[主进程模型服务](./app/desktop/src/main/models/service.ts)与[模型测试](./tests/e2e/models.test.ts) | 当前消息和历史可直接发送给所选模型，按需使用授权范围内的文件片段。保留连接与版本校验 |
| 数据治理 B4 | 检查[初始库](./packages/adapters/storage/sqlite/migrations/initial.ts)和[修订表](./packages/adapters/storage/sqlite/migrations/revisions.ts) | 开启持久化后，输入、运行输出和修订均为明文。首版内容同时见于运行预览与修订。只删修订不会清掉预览，切回临时模式也不会清理旧库 |
| 扩展开放前 D1 | 检查[目录](./packages/extensions/src/catalog/snapshots/index.ts#L23)和[帮助、补全来源](./app/desktop/src/renderer/state/use-runtime.ts) | 唯一键由动作类型和目标组成，来源和版本是绑定属性。静态装配能拒绝重复项，但没有目录世代、别名保留及变更通知。界面在连接或重新连接时读取描述，动态停用后需显式刷新 |
### 核查过的保护措施

- 同一任务重复请求可去重，新键可新建尝试。迟到结果不能覆盖已提交的取消。[重放测试](./tests/integration/runtime/replay.test.ts)和[取消测试](./tests/integration/runtime/cancellation.test.ts)通过。
- 旧版历史可以读取，旧记录不会自动生成可编辑草稿。冲突修订返回 `CONFLICT`，恢复历史版本会创建新版本，原运行输出不变。[旧库测试](./tests/integration/artifacts/legacy.test.ts)与[修订端到端测试](./tests/e2e/creators/revisions.test.ts)通过。
- 未知命令不会转发给模型。实测 `/tasks`、`/clear`、`/plugin install demo` 均为未知命令，未配置默认模型时普通文本显示引导。[approvals.test.ts](./tests/integration/runtime/approvals.test.ts)验证的是命令未开放与终态保护，模型请求与会话历史另由[桌面测试](./tests/e2e/models.test.ts)覆盖。

## 5. 本次验证记录

| 检查 | 结果 | 覆盖范围 |
| --- | --- | --- |
| `npm test` | 28 个文件，79 项通过 | [上下文预算](./tests/unit/kernel/context.test.ts)、[历史、重试与模型切换](./tests/integration/runtime/context.test.ts)、依赖边界、[提交核对](./tests/integration/renderer/submission.test.ts)、[设置存储与恢复](./tests/integration/settings/store.test.ts)、[协议与模型授权](./tests/integration/models/) |
| `npm run test:e2e` | 13 个文件，23 项通过 | Creator、重启、刷新、事件、项目、计划、输入保护、超时核对、冲突、[界面布局](./tests/e2e/layout.test.ts)、[外观偏好](./tests/e2e/appearance.test.ts)与[会话选模、Markdown、授权及重置](./tests/e2e/models.test.ts) |
| `npm run check:frontend` | 通过 | 格式、导入、Hooks 和可访问性规则 |
| 类型与构建 | 通过 | 端到端脚本包含严格类型检查和生产构建 |

本轮在 Windows 使用模拟响应验证四种协议，桌面测试使用本机 HTTP 模拟服务检查实际请求体、流式刷新、授权和重启续聊。未使用云端 API Key，未验证各云端账户权限和实际模型版本。尚未跨平台或长期驻留验证。

此前在独立临时配置中用 TinyLlamas stories260K 权重执行 CPU 推理，走本机 OpenAI Chat Completions 兼容端点。发送 `Once upon a time` 一次，生成 48 个 token，核对模型输出与最终运行正文一致。该测试模型仅用于验收。
