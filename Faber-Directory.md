# Faber 功能与工程目录

**目标设计 · TypeScript / Electron**　[当前功能和限制](./README.md) · [架构评审、用户流程和分期验收](./Faber-Architecture.md)

本版按职责重组原有的 25 个逻辑模块。产品层按聊天、定时任务、插件与技能、项目与会话、设置划分。框架顶层和桌面功能目录已按本版重组，下面的详细路径同时包含后续规划。当前可运行范围见 [README](./README.md#工程结构)。从 `faber/` 的直接子项开始计层，示例目录不超过 8 层，文件路径不超过 9 层。

## 快速导航

- [顶层总览](#顶层总览) · [25 个原模块逐项映射](#mapping) · [从用户入口定位职责](#entry)
- [01 桌面与接入](#desktop) · [02 任务宿主](#core) · [03 命令与意图](#commands) · [04 推理与资料](#intelligence)
- [05 扩展与授权调用](#extensions) · [06 自动化](#planning) · [07 产物与基础设施](#infra)
- [08 内置资源和 Creator](#builtin) · [09 开发者工具](#developer) · [10 测试与评测](#tests)

## 顶层总览

```text
faber/
├── app/                                            # 产品应用与桌面进程
│   └── desktop/                                    # Electron 桌面客户端
├── packages/                                       # 可复用的框架能力
│   ├── commands/                                   # 识别输入，返回意图
│   ├── runtime/                                    # Session、Task、Run 与事件的唯一提交者
│   ├── extensions/                                 # 能力目录、来源与扩展生命周期
│   ├── actions/                                    # 策略、审批、调用与回执
│   ├── artifacts/                                  # 草稿、修订、差异和保留规则
│   ├── kernel/                                     # Agent 推理、轮次和上下文
│   ├── sources/                                    # 可选，长期记忆与知识来源
│   ├── automation/                                 # 本地定时规则，预留工作流、规划与协作
│   ├── protocol/                                   # 进程通信契约
│   ├── sdk/                                        # 客户端 SDK
│   └── adapters/                                   # 独立的存储、模型、连接、隔离与诊断实现
├── builtin/                                        # 随应用发布的能力
│   ├── commands/                                   # 内置命令声明与处理器
│   ├── skills/                                     # 内置技能资源
│   ├── plugins/                                    # 内置插件资源
│   ├── tools/                                      # 内置工具实现
│   ├── agents/                                     # 可供选择的 Agent 定义
│   └── workflows/                                  # 已发布的流程定义
├── developer/                                      # 仅面向开发者的扩展工具
│   ├── sdk/                                        # 公开扩展契约与类型导出
│   ├── cli/                                        # 面向工程开发的命令行
│   ├── templates/                                  # 开发者源码模板
│   ├── examples/                                   # 可独立阅读的集成示例
│   └── docs/                                       # 开发者文档
└── tests/                                          # 跨模块验证
    ├── unit/                                       # 单元测试
    ├── contract/                                   # 接口契约测试
    ├── integration/                                # 跨组件集成
    ├── e2e/                                        # 桌面端完整用户流程
    └── evaluation/                                 # 质量评测
```

**六个主要职责**为命令、任务宿主、扩展、授权调用、产物和推理。一次本地预览只需要用到其中一部分，也可以不加载模型。资料与自动化按需接入。协议、SDK 和具体适配器是技术支撑。分组不要求额外的进程、数据库或独立发版。

<a id="mapping"></a>

## 25 个原模块逐项映射

表中路径相对 `packages/`，为便于阅读省略模块内部的 `src/`。标有多个去向的行按不同的变更原因拆开，不能在多个位置维护同一份业务事实。

| 原模块 | 调整方式 | 目标归属与边界 |
| --- | --- | --- |
| `domain` | 内聚 | `runtime/domain` 决定任务输入、运行状态与合法转换，其他领域保留自己的值类型 |
| `events` | 拆分 | `runtime/events` 定义运行事件与序号，`protocol/events` 只做传输校验，`sdk/stream` 管客户端游标 |
| `runtime` | 保留 | `runtime/host` 处理请求、调度、恢复、取消和唯一提交，执行方式由接口注入 |
| `capabilities` | 拆分 | `extensions/catalog` 记录来源和版本，`actions/policy` 判断操作是否获准 |
| `protocol` | 保留 | `protocol` 只描述跨进程消息、版本和错误，不含斜杠语法 |
| `sdk` | 保留 | `sdk` 控制运行和补读，面向扩展作者的类型仍在 `developer/sdk` |
| `kernel` | 收窄 | `kernel/loop` 只负责推理。普通本地命令由 Host 选用本地处理器 |
| `commands` | 拆分 | `commands` 负责解析和补全。来源发现归扩展，执行与历史归宿主 |
| `models` | 拆分 | `adapters/models` 对接服务商和流格式，推理预算归内核，外发许可归授权调用 |
| `context` | 合并 | `kernel/context` 负责本轮材料、窗口预算、压缩与保留约束 |
| `memory` | 拆分 | 工作摘要归 `kernel/context`，用户可管理的长期记忆归 `sources/memory` |
| `knowledge` | 延后 | `sources/knowledge` 管接入、检索、出处和失效，索引实现独立 |
| `tools` | 拆分 | 声明归 `extensions/catalog`，校验、调用、取消和回执归 `actions`，实现由适配器或内置资源提供 |
| `mcp` | 适配 | `adapters/mcp` 管连接、发现和数据转换，提交候选描述，不能授予访问权限 |
| `skills` | 合并 | `extensions/skills` 管格式、资源加载与版本，显式选择优先，推理时排序候选 |
| `plugins` | 拆分 | `extensions/plugins` 管清单和贡献，`adapters/plugin-host` 管受限进程与回收 |
| `hooks` | 拆分 | 订阅和优先级归 `extensions/hooks`，受限调用、超时和错误处理归 `actions` |
| `planner` | 延后 | `automation/planner` 生成和修订步骤，交给同一工作流执行器 |
| `workflow` | 延后 | `automation/workflow` 管节点依赖、汇合和检查点，不拥有第二套运行终态 |
| `multi-agent` | 延后 | `automation/delegation` 负责委派、子任务预算和汇总，子任务经 Host 提交 |
| `scheduler` | 拆分 | `automation/triggers` 管触发、离线补偿与触发键，运行排队与并发归 Host |
| `storage` | 拆分 | `adapters/storage` 实现 SQLite、文件和索引，产物语义移至新增的 `artifacts` |
| `security` | 分清裁决与执行 | `actions` 管策略、审批、审计和脱敏，Main 负责可信交互和凭据托管 |
| `sandbox` | 适配 | `adapters/sandbox` 施加文件、网络、进程与资源限制，无法施加必要限制时拒绝执行 |
| `observability` | 适配 | `adapters/observability` 消费脱敏诊断数据，不替代运行事件、授权审计或业务回执 |

<a id="entry"></a>

## 从用户入口定位职责

| 用户操作 | 桌面入口 | 核心实现 |
| --- | --- | --- |
| 新聊天与补全 | [chat](./app/desktop/src/renderer/features/chat/) | `commands` 解析和补全，Host 调度，`shared/execution` 处理取消和重试 |
| 搜索、归档和项目分组 | [projects](./app/desktop/src/renderer/features/projects/) | `workspace`、`conversation` 与 `search` 经 Host 访问 SQLite |
| 设置周期、立即执行、查看记录 | [schedules](./app/desktop/src/renderer/features/schedules/) | 运行进程检查规则，`automation/triggers` 计算应触发时刻，Host 新建运行 |
| 创建技能或插件 | [extensions](./app/desktop/src/renderer/features/extensions/) | `/skill create` 静态绑定元技能，`/plugin create` 仅由内置元插件注册 |
| 从聊天、项目或扩展库编辑草稿 | [shared/artifacts](./app/desktop/src/renderer/shared/artifacts/) | `packages/artifacts` 管理修订与差异，未来导出统一经过 `actions` |
| 发送偏好、外观、模型与存储说明 | [settings](./app/desktop/src/renderer/features/settings/) | 主进程保存应用偏好，聊天历史的持久化模式由启动配置决定 |

执行与草稿是跨页面能力。各入口复用运行记录和修订，只有一套历史。以下目录以已实现路径为基础，未交付的细分能力按计划增补。

<a id="desktop"></a>

## 01　桌面进程、协议与客户端

界面负责输入和显示。Main 负责可信交互和凭据。Runtime 中的 Host 统一写入任务状态和事件。

```text
app/
└── desktop/                                        # Electron 桌面客户端
    └── src/                                        # 进程入口与依赖组装
        ├── renderer/                               # 用户界面
        │   ├── App.tsx                             # 页面组合、会话选择和窗口偏好
        │   ├── theme.ts                            # Ant Design 动态主题配置
        │   ├── theme/                              # 明暗模式、颜色对比度和全局样式变量
        │   ├── style.css                           # 基础样式，局部样式在同目录的 *.module.css
        │   ├── shell/                              # 导航、当前页与全局快捷键
        │   │   ├── Sidebar.tsx                     # 主导航和侧栏容器
        │   │   ├── Header.tsx                      # 面包屑、连接状态与重连
        │   │   └── use-chat-search.ts              # 搜索快捷键与弹窗作用域
        │   ├── features/
        │   │   ├── chat/                           # 以聊天为起点
        │   │   │   ├── use-chat-inputs.ts          # 按会话保留输入，按编辑版本清空
        │   │   │   ├── composer/                   # 输入框、本地命令补全和快捷入口
        │   │   │   └── messages/                   # 用户输入、运行结果和草稿入口
        │   │   ├── schedules/
        │   │   │   ├── Schedules.tsx               # 计划列表和操作反馈
        │   │   │   ├── ScheduleForm.tsx            # 创建和编辑表单
        │   │   │   └── ScheduleCard.tsx            # 启停、立即执行和记录入口
        │   │   ├── extensions/
        │   │   │   └── Extensions.tsx              # 技能和插件分类、创建及草稿
        │   │   ├── projects/
        │   │   │   ├── ProjectTree.tsx             # 侧栏项目分组和最近聊天
        │   │   │   ├── ChatRow.tsx                 # 侧栏、搜索和项目详情共用的会话行
        │   │   │   ├── ProjectView.tsx             # 项目聊天和项目文件
        │   │   │   ├── ChatMenu.tsx                # 重命名、置顶、移动、归档和删除
        │   │   │   └── Search.tsx                  # 搜索和已归档聊天
        │   │   └── settings/
        │   │       ├── Settings.tsx                # 设置导航
        │   │       ├── General.tsx                 # 发送偏好与存储说明
        │   │       ├── appearance/                 # 颜色模式、主题、背景、字体与缩放
        │   │       └── models/                     # 连接、模型目录、默认模型和参数
        │   ├── shared/                             # 仅放多个功能共用的界面能力
        │   │   ├── Brand.tsx                       # 品牌图形
        │   │   ├── commands.ts                     # 创建命令名称参数和计划选项
        │   │   ├── Page.module.css                 # 功能页布局、标题和空状态
        │   │   ├── execution/
        │   │   │   └── RunControls.tsx             # 状态、取消和重试
        │   │   └── artifacts/
        │   │       ├── DraftList.tsx               # 项目与插件、技能的草稿摘要
        │   │       └── RevisionDialog.tsx          # 编辑、历史比较与恢复
        │   └── state/
        │       ├── client.ts                       # 受限 SDK 客户端
        │       ├── use-settings.ts                 # 本机偏好及实时预览
        │       ├── use-models.ts                   # 模型配置和可用性
        │       ├── use-progress.ts                 # 当前运行的临时生成进度
        │       ├── workspace.ts                    # 普通、归档和计划会话分类与项目文件
        │       ├── use-workspace.ts                # 索引刷新与变更操作
        │       ├── use-conversation.ts             # 当前会话加载、事件补读和取消
        │       ├── use-submission.ts               # 提交、重试和超时核对
        │       └── use-runtime.ts                  # 连接状态与上述能力的组合入口
        ├── preload/                                # 受限桌面桥接
        │   └── bridge/                             # 固定方法与参数过滤
        │       └── agent.ts                        # 运行请求、事件订阅、设置、模型与临时进度通道
        ├── main/                                   # 主进程与可信操作
        │   ├── bootstrap/                          # 窗口创建、单实例锁与退出清理
        │   ├── ipc/                                # 请求来源验证与消息转发
        │   ├── settings/                           # 版本化偏好、原子保存及背景图片副本
        │   ├── models/                             # 模型目录、审批与受控外发
        │   ├── approvals/                          # 原生审批对话框与一次性决定
        │   ├── credentials/                        # 系统凭据存取与引用解析
        │   └── processes/                          # 运行进程的启动、心跳与退出处理
        └── runtime/                                # 独立运行进程
            ├── worker.ts                           # 接收消息，每 15 秒检查本地定时规则
            ├── gateway/                            # 协议消息与领域请求的双向转换
            └── bootstrap/                          # 仅在此选择并注入具体实现
                ├── commands.ts                     # 绑定可信实现、内置来源与客户端版本
                ├── execution.ts                    # 本地执行、可选推理和受控调用
                └── storage.ts                      # 打开本地数据库并交给唯一写入者
```

```text
packages/
├── protocol/                                       # 进程间通信契约
│   └── src/                                        # 共享类型与校验
│       ├── commands/                               # 传输层控制指令
│       │   └── protocol-command.ts                 # describe、history、start、retry、read、cancel、events、revisions、revise、workspace、conversation、search
│       ├── events/                                 # 事件体、帧顺序与结束状态
│       └── transport/                              # 请求信封、应答、版本与错误码
└── sdk/                                            # 客户端 SDK
    └── src/                                        # 供桌面端调用的接口
        ├── client/                                 # 新建、读取与取消任务
        └── stream/                                 # 异步事件流、游标、去重与缺帧检测
```

### 依赖方向

- Renderer 使用客户端 SDK。SDK 依赖协议，Preload 和 Main 限制来源与方法。运行进程的 `gateway` 将传输消息转成 Host 请求，领域对象不依赖 Electron 或 IPC。
- Host 组合命令、扩展、授权调用和产物的公开接口。它定义宿主所需的执行、持久化和进度接口，以注入的方式使用具体执行器。内核和自动化不导入 Host，通过受限接口反馈进度或提交子任务。
- 命令只接收描述，授权模块只接收可信绑定的操作与上下文，产物只管理内容和引用，扩展只管理目录与版本。跨模块流程由 Host 组织，任何模块都不能利用界面传来的能力名自行扩大权限。
- 具体适配器实现使用方定义的接口。桌面启动代码负责组装。框架不反向导入 `app/`、`builtin/` 或 `developer/`。适配器之间不通过一个全局注册对象互相查找。

<a id="core"></a>

## 02　任务宿主

通用宿主可在没有 Electron 的环境中启动。任务表达用户交付的目标，运行表达一次尝试，步骤表达尝试内的进度。Host 建立一次运行后，本地命令、推理循环和工作流均在给定的运行上下文中工作。

```text
packages/runtime/src/
├── domain/
│   ├── sessions/                                   # 会话、项目、计划规则与草稿摘要契约
│   ├── tasks/                                      # 输入、来源、父子关系与重试归属
│   ├── runs/                                       # 运行标识、序号与合法状态转换
│   └── errors.ts                                   # 可映射为用户提示的错误
├── host/
│   ├── requests/                                   # 请求标识、参数摘要与幂等结果
│   ├── dispatch/                                   # 区分查询、控制与执行，选择执行器
│   ├── runs/                                       # 排队、并发、时限、取消与终态提交
│   └── recovery/                                   # 标记中断、查找未核对调用
├── events/                                         # 按 runId 分配序号，提交后通知
├── queries/                                        # 历史、详情、命令历史与待处理事项
└── ports/
    ├── executor.ts                                 # 执行输入、剩余预算、取消、进度与结果
    ├── unit-of-work.ts                             # 事务内更新状态、事件和业务引用
    └── run-store.ts                                # 读取任务、运行与游标后的事件
```

写入时区分两类事务。接受新任务时保存去重关系、任务、排队运行和初始事件。执行期间每次提交转换时一起保存状态与相应事件。模型、工具和用户审批都在事务之外等待。历史和任务列表从同一记录查询。

<a id="commands"></a>

## 03　命令与意图

```text
packages/commands/src/
├── spec/                                           # 名称、别名、参数、来源标识与动作描述
├── parser/
│   ├── tokenize.ts                                 # 解析引号、空格与选项
│   └── resolve.ts                                  # 在给定描述中匹配最长路径及子命令
├── validation/                                     # 参数格式、必填项、会话前提与纠错
├── completion/                                     # 在可见描述上按前缀生成候选
└── intent/                                         # 返回查询、控制或执行意图与规范化参数
```

`describe`、`/help` 和补全读取同一份经过策略筛选的目录。提交时由 Host 重新解析并核对来源，不执行客户端提供的处理器。原有 Handler、Skill、Tool、Agent、Workflow 代表不同目标。声明指定目标，宿主选择执行方式，必要时通过授权模块调用。

<a id="intelligence"></a>

## 04　推理与资料

本地处理器不依赖模型。推理执行器接收显式技能或在获准候选中选择技能，组装本轮输入，通过受控接口请求模型和工具。轮次上限、可用预算和取消信号受 Host 的运行约束。

```text
packages/
├── kernel/src/
│   ├── context/
│   │   ├── assembly/                               # 任务、技能、消息、工具结果与引用
│   │   ├── budget/                                 # 预留输出窗口、分配输入与步骤预算
│   │   └── compaction/                             # 工作摘要、来源、待办与未完成调用
│   ├── selection/                                  # 显式技能优先，排序自然语言候选
│   ├── loop/
│   │   ├── turns/                                  # 处理模型输出，回填工具结果
│   │   ├── limits/                                 # 核对剩余轮次、时间与取消信号
│   │   └── finish/                                 # 返回结论和用量，释放本轮资源
│   └── ports/                                      # 受控模型、工具、资料与进度接口
└── sources/src/                                    # 可选，分别维护两个数据生命周期
    ├── memory/
    │   ├── write/                                  # 经允许提取，标注来源、合并与纠错
    │   ├── recall/                                 # 范围过滤、检索与排序
    │   └── forget/                                 # 过期、删除与索引失效
    └── knowledge/
        ├── ingest/                                 # 加载、分块、元数据与索引更新
        ├── retrieval/                              # 访问检查、去重与重排
        └── citations/                              # 原文位置、来源版本与撤权处理
```

一次查询可组合记忆与知识两种来源。前者允许用户纠正和遗忘，后者以原始材料及其授权为准。撤权后先拒绝读取，再异步清理索引。共享检索接口不要求共享写入、删除或保留规则。

<a id="extensions"></a>

## 05　扩展目录与授权调用

`extensions` 回答“有哪些已启用的能力、具体来自哪一版”，`actions` 回答“这个主体此刻能否对这些资源做这件事，以及实际做了什么”。请求的权限只是一份声明。已安装、可见、可调用是三个不同状态。

```text
packages/
├── extensions/src/
│   ├── catalog/
│   │   ├── contributions/                          # 命令、工具、技能、Agent、工作流与 Hook 描述
│   │   ├── conflicts/                              # 保留命令、来源、版本、同名与别名冲突
│   │   └── snapshots/                              # 完整目录版本及可重建的分类索引
│   ├── skills/
│   │   ├── discovery/                              # 内置、用户和受信工作区资源
│   │   ├── validation/                             # 元数据、目录布局与资源引用
│   │   └── loading/                                # 按已解析版本装入获准材料
│   ├── plugins/
│   │   ├── manifest/                               # 版本兼容、权限声明、依赖与打包范围
│   │   └── contributions/                          # 把清单映射为候选描述，不重复注册
│   ├── hooks/                                      # 生命周期订阅、阶段和优先级
│   └── lifecycle/                                  # 安装、启停、更新、回滚和移除
└── actions/src/
    ├── policy/                                     # 主体、来源、操作、资源范围、拒绝和撤销
    ├── approvals/                                  # 参数与目标摘要、有效期、一次性决定
    ├── validation/                                 # 约束实际输入、输出与资源边界
    ├── execution/                                  # 受控分发、超时、取消和清理
    ├── receipts/                                   # 持久化意图、核对外部结果与去重
    ├── redaction/                                  # 外发材料、界面数据和诊断脱敏
    ├── audit/                                      # 决定、原因、对象与结果关联
    └── ports/                                      # 可信审批、凭据引用、执行环境和回执接口
```

目录更新先完整校验候选版本与冲突，再切换活动版本。命令、工具和技能按同一个版本取视图。停用后撤销新调用资格。受限 Hook 可以观察允许的生命周期事件，不能写入运行状态、覆盖拒绝决定或绕过授权直接执行。

授权模块只处理跨信任边界的操作。模型输入如何构造归内核，文件如何生成归具体工具，安装版本如何切换归扩展模块。新增一种工具无需修改授权模块的业务分支。

<a id="planning"></a>

## 06　定时规则与后续自动化

目前已实现本机日历规则。运行进程传入本机时间，Host 和 SQLite 负责提交与去重。后续工作流定义可复用的步骤。规划器生成同一种步骤结构，委派使用子任务，定时器只产生提交请求。四者可以分别交付。

```text
packages/automation/src/
├── workflow/
│   ├── definition/                                 # 节点、边、分支、变量和验收条件
│   ├── engine/                                     # 依赖检查、条件路由与汇合
│   └── checkpoints/                                # 节点进度、输入版本和关联调用
├── planner/
│   ├── decompose/                                  # 分解目标和验收条件
│   ├── graph/                                      # 复用工作流定义检查环路与可用能力
│   └── replan/                                     # 只修订未完成的步骤
├── delegation/
│   ├── supervisor/                                 # 分配职责和子任务预算
│   ├── workers/                                    # 独立上下文，权限不超过父任务
│   └── aggregation/                                # 汇总结果、冲突与未完成项
└── triggers/
    ├── rules/                                      # 本机时间和周期，预留跨时区与事件触发
    └── recovery/                                   # 预留离线补偿，当前仅在匹配分钟执行
```

窗口刷新只读已有运行。用户重试新建一次尝试。检查点续跑还要核对定义版本、未完成操作和当前授权。只有可恢复节点才能从检查点继续。现阶段仍按 [README](./README.md#会话与存储) 的中断处理方式执行。

<a id="infra"></a>

## 07　产物与基础设施

产物是用户能继续处理的结果，例如一版技能草稿。可以从库里删除历史或更换本地存储，产物仍需要明确出处、版本、范围和保留策略。文件读写不能代替这些规则。

```text
packages/
├── artifacts/src/
│   ├── drafts/                                     # 草稿身份、工作区、创建者与来源运行
│   ├── revisions/                                  # 不可变内容、摘要、父修订与差异
│   ├── review/                                     # 校验结果、核对版本和提交用途
│   ├── retention/                                  # 删除、过期、保留与引用检查
│   └── ports/                                      # 读写内容与引用的接口，不直接导出到用户目录
└── adapters/                                       # 每项只实现相应接口，独立装配
    ├── storage/
    │   ├── sqlite/
    │   │   ├── migrations/                         # 结构版本、兼容读取和迁移
    │   │   └── repositories/                       # 运行和修订，workspace.ts 处理项目、会话、计划和搜索
    │   ├── blobs/                                  # 暂存、内容校验与未引用文件回收
    │   └── indexes/                                # 全文及可选向量索引
    ├── models/
    │   ├── gateway/                                # 已配置服务路由、限流与故障处理
    │   ├── providers/                              # 本地与远端服务
    │   ├── streaming/                              # 文本增量与工具参数分片聚合
    │   └── usage/                                  # 标准化用量和费用
    ├── mcp/
    │   ├── servers/                                # 服务端点与凭据引用
    │   ├── sessions/                               # 建连、发现与重连
    │   ├── transports/                             # 本地进程与远端通信
    │   └── adapters/                               # 工具与资源映射、结果过滤和截断
    ├── plugin-host/                                # 受限插件的进程通信、故障隔离与回收
    ├── sandbox/                                    # 资源限制、监控和强制终止受限任务
    └── observability/                              # 追踪、首字延迟、成功率与脱敏日志
```

`adapters/` 按技术实现分组，各适配器通过自身公开入口注入。Host 不依赖一个包含所有适配器的总包。内置工具负责具体操作，`actions` 校验权限，`artifacts` 管理应用内成果，`storage` 保存内容。诊断发生故障不能改变已提交的业务结果。

<a id="builtin"></a>

## 08　内置命令与两个 Creator

当前由斜杠命令生成可修订的预览。后续自然语言入口复用相同创建流程。两种 Creator 只生成候选内容，使用各自格式校验器，共用产物修订、确认与受控安装流程。文件名示例沿用原设计。

```text
builtin/
├── commands/                                       # 内置命令声明与处理器
│   ├── index.ts                                    # 提供内置声明和可信处理器，由启动入口绑定
│   ├── system/                                     # 帮助和版本信息
│   │   ├── help.ts                                 # /help 读取当前可见命令
│   │   └── version.ts                              # /version 显示客户端版本
│   ├── session/                                    # 会话操作
│   │   ├── new.ts                                  # /new 新建会话
│   │   ├── clear.ts                                # /clear 清空当前视图
│   │   └── compact.ts                              # /compact 请求压缩上下文
│   ├── tasks/                                      # 查看与控制运行
│   │   ├── list.ts                                 # /tasks 查看任务
│   │   └── cancel.ts                               # /cancel 请求取消
│   ├── model/                                      # 列出与切换模型
│   ├── skill/                                      # 技能管理
│   │   ├── create.yaml                             # /skill create 绑定 builtin.skill-creator
│   │   ├── list.ts                                 # /skill list 列出已启用版本
│   │   ├── install.ts                              # /skill install 安装已确认的技能版本
│   │   ├── enable.ts                               # /skill enable 启用已安装技能
│   │   ├── disable.ts                              # /skill disable 停用技能
│   │   └── remove.ts                               # /skill remove 卸载指定技能
│   └── plugin/                                     # 插件管理
│       ├── list.ts                                 # /plugin list 查看插件
│       ├── install.ts                              # /plugin install 调用统一安装流程
│       ├── enable.ts                               # /plugin enable 启用已安装插件
│       ├── disable.ts                              # /plugin disable 停用指定插件
│       └── remove.ts                               # /plugin remove 卸载指定插件
├── skills/                                         # 内置技能资源
│   ├── skill-creator/                              # 用户入口一 · 元技能
│   │   ├── SKILL.md                                # 识别创建或修改意图，组织生成、校验和预览
│   │   ├── references/                             # 编写依据
│   │   │   ├── specification.md                    # 元数据、目录约束与资源引用
│   │   │   └── evaluation.md                       # 正反例、触发条件与通过标准
│   │   ├── templates/                              # 新技能初始内容
│   │   │   ├── basic/                              # 最小技能模板
│   │   │   │   └── SKILL.md.tpl                    # 技能正文模板
│   │   │   └── with-resources/                     # 带资源和测试的模板
│   │   │       ├── SKILL.md.tpl                    # 带参考文件的说明
│   │   │       └── cases.yaml.tpl                  # 触发与结果样例
│   │   ├── scripts/                                # 经工具授权后执行的辅助脚本
│   │   │   ├── validate-skill.ts                   # 调用公共技能校验器
│   │   │   └── evaluate-skill.ts                   # 在样例上验证触发与输出
│   │   └── evals/                                  # 元技能自身的回归用例
│   │       ├── creation.yaml                       # 新建、同名冲突与必填项
│   │       └── revision.yaml                       # 修改已有技能时保留用户内容
│   ├── code-review/                                # 普通技能示例
│   │   └── SKILL.md                                # 根据变更生成审查意见
│   └── data-analysis/                              # 普通技能示例
│       └── SKILL.md                                # 解释字段并组织分析步骤
├── plugins/                                        # 内置插件资源
│   ├── plugin-creator/                             # 用户入口二 · 元插件
│   │   ├── plugin.json                             # 声明命令、处理器、版本及权限
│   │   ├── commands/                               # 由本插件注册的子命令
│   │   │   └── create.yaml                         # /plugin create 绑定本插件的创建处理器
│   │   ├── handlers/                               # 插件私有处理器
│   │   │   └── create.ts                           # 收集需求、选择模板并组织预览
│   │   ├── templates/                              # 新插件的文件模板
│   │   │   ├── minimal/                            # 最小插件
│   │   │   │   └── plugin.json.tpl                 # 插件名、版本与入口
│   │   │   └── with-skill/                         # 包含技能的插件
│   │   │       ├── plugin.json.tpl                 # 声明打包的技能
│   │   │       └── skills/                         # 内嵌技能资源
│   │   │           └── SKILL.md.tpl                # 技能内容模板
│   │   ├── tools/                                  # 由经统一授权调用的元插件私有操作
│   │   │   ├── scaffold.ts                         # 在草稿区生成候选目录
│   │   │   ├── validate.ts                         # 检查清单、依赖和权限差异
│   │   │   └── package.ts                          # 打包获准收录的文件
│   │   └── tests/                                  # 元插件自身的回归用例
│   │       ├── manifest.test.ts                    # 清单缺失和能力冲突
│   │       └── packaging.test.ts                   # 只包含预期文件
│   └── filesystem/                                 # 文件能力插件示例
│       ├── plugin.json                             # 声明受限文件操作
│       └── tools/                                  # 在获准目录内读取和写入
├── tools/                                          # 内置工具实现
│   ├── workspace/                                  # 工作区内检索、读取和生成草稿
│   └── artifacts/                                  # 生成预览、差异与导出文件
├── agents/                                         # 可供选择的 Agent 定义
│   └── default/                                    # 默认助手
│       └── agent.yaml                              # 模型偏好、可用技能与工具范围
└── workflows/                                      # 已发布的流程定义
    └── weekly-report/                              # 周报示例
        └── workflow.yaml                           # 收集、去重、生成草稿与核对来源
```

<a id="developer"></a>

## 09　开发者扩展工具

开发者 SDK 复用框架内的公开契约。CLI、模板和示例独立交付，不注册为普通用户的创建命令。

```text
developer/
├── sdk/                                            # 公开扩展契约与类型导出
│   └── src/                                        # 复用框架中的类型定义
│       ├── contributions/                          # 扩展点
│       │   ├── command.ts                          # 注册命令与参数提示
│       │   ├── tool.ts                             # 定义工具输入、输出与执行器
│       │   ├── agent.ts                            # 定义 Agent 及其能力范围
│       │   ├── workflow.ts                         # 定义节点与流程
│       │   └── hook.ts                             # 注册生命周期回调
│       ├── providers/                              # 服务适配接口
│       │   ├── model.ts                            # 对接模型提供商
│       │   ├── memory.ts                           # 对接记忆存储
│       │   └── transport.ts                        # 实现新的通信方式
│       └── mcp/                                    # 对接 MCP 服务的示例封装
├── cli/                                            # 面向工程开发的命令行
│   └── src/                                        # 独立于桌面斜杠命令
│       └── commands/                               # 工程操作
│           ├── init.ts                             # 根据模板初始化工程
│           ├── validate.ts                         # 检查清单与接口兼容性
│           ├── test.ts                             # 运行扩展契约测试
│           └── pack.ts                             # 生成分发包
├── templates/                                      # 开发者源码模板
│   ├── extensions/                                 # 接入框架
│   │   ├── command/                                # 命令处理器
│   │   ├── tool/                                   # 工具适配器
│   │   ├── agent/                                  # Agent 定义
│   │   ├── workflow/                               # 工作流节点
│   │   └── hook/                                   # 生命周期监听
│   ├── providers/                                  # 模型、记忆与通信适配模板
│   └── mcp-server/                                 # MCP 服务工程模板
├── examples/                                       # 可独立阅读的集成示例
│   ├── ticket-reader/                              # 只读工单查询工具
│   └── weekly-report/                              # 演示命令、技能与工作流组合
└── docs/                                           # 开发者文档
    ├── guides/                                     # 开发、调试、测试和打包指南
    ├── reference/                                  # 接口、清单与事件约定
    └── migration/                                  # 版本兼容与迁移说明
```

<a id="tests"></a>

## 10　测试与评测

以下为目标覆盖范围。扩展自测验证自身逻辑，仓库级测试关注跨模块约束和完整用户路径。

```text
tests/
├── unit/                                           # 单元测试
│   ├── commands/                                   # 命令分词、子命令匹配与参数校验
│   └── kernel/                                     # 取消、终止条件与工具回填
├── contract/                                       # 接口契约测试
│   ├── protocol/                                   # 版本、事件序号与错误格式
│   └── extensions/                                 # 插件清单与 SDK 兼容性
├── integration/                                    # 跨组件集成
│   ├── commands/                                   # 命令来源、意图分流与执行一致性
│   │   ├── skill-create.test.ts                    # 指定内置元技能并启动一次运行
│   │   ├── plugin-create.test.ts                   # 元插件启停时正确注册和注销子命令
│   │   └── visibility.test.ts                      # 开发者 CLI 命令不进入用户补全
│   ├── runtime/                                    # 任务恢复
│   │   ├── replay.test.ts                          # 界面重载只续读事件
│   │   └── idempotency.test.ts                     # 重发、同键异参、重试与恢复
│   ├── actions/
│   │   ├── approvals.test.ts                       # 审批过期、撤权与取消竞争
│   │   └── receipts.test.ts                        # 调用结果未知、核对与迟到回执
│   ├── artifacts/                                  # 修订一致性、导出目标、删除与保留
│   └── extensions/                                 # 更新失败回滚与同名冲突
├── e2e/                                            # 桌面端完整用户流程
│   ├── weekly-report/                              # 选定资料、外发决定、来源核对、修订和导出
│   ├── creators/                                   # 从输入到预览、确认和启用
│   │   ├── skill.test.ts                           # 自然语言和命令入口一致
│   │   └── plugin.test.ts                          # 拒绝安装时只保留草稿
│   ├── sessions/                                   # 切换会话、重载与取消
│   ├── workspace.test.ts                           # 项目、搜索、归档和定时任务重启
│   └── storage/                                    # 临时退出、持久化中断与旧库兼容
└── evaluation/                                     # 质量评测
    ├── datasets/                                   # 技能触发、工具选择与结果样本
    ├── runners/                                    # 模拟模型、授权与工具返回
    └── reports/                                    # 触发准确率、执行结果与版本对比
```
