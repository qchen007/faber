# Faber 功能与工程目录

**目标设计 · TypeScript / Electron**　从 `faber/` 的直接子项开始计层，目录最深 8 层，含示例文件最深 9 层。

按实现职责展开，列出关键入口和代表性文件。目录对应逻辑边界，可以先作为同一工程中的子目录，按需要再拆包。本文不代表现有仓库的实现清单。

已实现的运行流程、存储选项和限制见 [README](./README.md)。框架模块使用 `packages/<模块>/src/index.ts` 作为公共入口，模块间通过 `@faber/<模块>` 引用。

## 快速导航

1. [桌面端与任务宿主](#desktop)
2. [协议、客户端与执行内核](#core)
3. [用户命令系统](#commands)
4. [模型、上下文、记忆与知识库](#intelligence)
5. [工具、MCP、技能、插件与钩子](#extensions)
6. [规划、工作流、协作与调度](#planning)
7. [持久化、安全、隔离与诊断](#infra)
8. [内置命令与两个 Creator](#builtin)
9. [开发者扩展工具](#developer)
10. [测试与评测](#tests)

## 顶层总览

```text
faber/
├── app/                                            # 产品应用与桌面进程
│   └── desktop/                                    # Electron 桌面客户端
├── packages/                                       # 可复用的框架能力
│   ├── domain/                                     # 任务、运行及合法状态转换
│   ├── events/                                     # 有序运行事件与游标
│   ├── runtime/                                    # 通用任务宿主和存储接口
│   ├── capabilities/                               # 能力索引、来源及授权检查
│   ├── protocol/                                   # 进程间通信契约
│   ├── sdk/                                        # 客户端 SDK
│   ├── kernel/                                     # Agent 核心引擎
│   ├── commands/                                   # 用户命令系统
│   ├── models/                                     # 模型接入与路由
│   ├── context/                                    # 每轮模型输入
│   ├── memory/                                     # 跨轮次与跨任务记忆
│   ├── knowledge/                                  # 外部资料与知识检索
│   ├── tools/                                      # 工具执行框架
│   ├── mcp/                                        # 外部服务连接
│   ├── skills/                                     # 通用技能框架
│   ├── plugins/                                    # 通用插件框架
│   ├── hooks/                                      # 生命周期扩展
│   ├── planner/                                    # 动态任务规划
│   ├── workflow/                                   # 预定义工作流
│   ├── multi-agent/                                # 多 Agent 协作
│   ├── scheduler/                                  # 定时与事件触发
│   ├── storage/                                    # 存储实现
│   ├── security/                                   # 身份、权限与审计
│   ├── sandbox/                                    # 隔离执行
│   └── observability/                              # 运行诊断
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

## 从用户入口定位实现

| 需求 | 入口 | 主要处理位置 |
|---|---|---|
| 输入斜杠时看候选命令 | 对话输入框 | `app/desktop/src/renderer/features/chat/composer/commands/` 与 `packages/commands/src/completion/` |
| 创建技能 | `/skill create` | `builtin/commands/skill/create.yaml` 绑定 `builtin/skills/skill-creator/SKILL.md` |
| 创建插件 | `/plugin create` | `builtin/plugins/plugin-creator/plugin.json` 注册包内 `commands/create.yaml`，分发到 `handlers/create.ts` |
| 取消运行 | 取消按钮 | `packages/sdk/src/client/` 发出控制请求，由 `packages/runtime/src/host/runs/` 提交取消状态 |
| 添加新工具实现 | 开发者 CLI | 从 `developer/templates/extensions/tool/` 起步，经 `developer/sdk/src/contributions/tool.ts` 对接工具框架 |

**注册边界**　`/plugin create` 仅由内置元插件注册一次。应用内置的插件管理命令处理安装、列表和停用等操作。普通插件不能覆盖系统命令。

**路径边界**　`packages/commands/` 负责用户命令，`packages/protocol/` 负责进程通信，`developer/cli/` 提供工程开发命令。用户仍然可以使用开发者发布的 Agent、工具和工作流。

<a id="desktop"></a>

## 01　桌面端与任务宿主

界面负责输入和显示。Main 负责可信交互和凭据。Runtime 中的 Host 统一写入任务状态和事件。

```text
app/
└── desktop/                                        # Electron 桌面客户端
    └── src/                                        # 进程入口与依赖组装
        ├── renderer/                               # 用户界面
        │   ├── features/                           # 按用户操作划分页面
        │   │   ├── chat/                           # 对话
        │   │   │   ├── threads/                    # 会话列表、切换与归档
        │   │   │   ├── messages/                   # 文本增量、引用与工具结果
        │   │   │   └── composer/                   # 消息编辑、附件与发送
        │   │   │       └── commands/               # 斜杠命令交互
        │   │   │           ├── suggest.ts          # 按输入前缀提示可见命令
        │   │   │           └── arguments.ts        # 展示参数提示与校验错误
        │   │   ├── workspace/                      # 工作空间
        │   │   │   ├── files/                      # 文件选择与授权范围
        │   │   │   └── artifacts/                  # 产物预览、比较与导出
        │   │   ├── tasks/                          # 任务中心
        │   │   │   ├── timeline/                   # 步骤进度与事件回放
        │   │   │   ├── controls/                   # 取消任务与恢复查看
        │   │   │   └── approvals/                  # 展示待审批项与处理结果
        │   │   ├── library/                        # 用户可管理的扩展
        │   │   │   ├── skills/                     # 技能列表、创建、版本与启停
        │   │   │   └── plugins/                    # 插件安装、创建、更新与移除
        │   │   └── settings/                       # 偏好设置
        │   │       ├── models/                     # 模型与服务商选择
        │   │       ├── permissions/                # 查看及撤销已授予的权限
        │   │       └── memory/                     # 查看、更正与删除记忆
        │   └── state/                              # 界面视图状态与事件游标
        │       └── use-runtime.ts                  # 恢复历史、提交任务和刷新运行结果
        ├── preload/                                # 受限桌面桥接
        │   └── bridge/                             # 固定方法与参数过滤
        │       └── agent.ts                        # 向页面暴露 agent.request
        ├── main/                                   # 主进程与可信操作
        │   ├── bootstrap/                          # 窗口创建、单实例锁与退出清理
        │   ├── ipc/                                # 请求来源验证与消息转发
        │   ├── approvals/                          # 原生审批对话框与一次性决定
        │   ├── credentials/                        # 系统凭据存取与引用解析
        │   └── processes/                          # 运行进程的启动、心跳与退出处理
        └── runtime/                                # 独立运行进程
            ├── worker.ts                           # 接收主进程消息
            ├── adapters/                           # 连接具体实现
            │   ├── models/                         # 绑定已配置的模型服务
            │   ├── tools/                          # 绑定获准使用的工具
            │   └── storage/                        # 打开本地数据库并交给 Host
            └── bootstrap/                          # 组装各模块
                └── commands.ts                     # 注入客户端版本和来源授权策略
```

通用宿主可以在没有 Electron 的环境中启动。桌面进程负责组装具体存储和命令实现，宿主通过接口接收它们。

```text
packages/
├── domain/
│   └── src/
│       ├── tasks/
│       │   └── task.ts                             # 会话归属与不可变的任务输入
│       ├── runs/
│       │   └── run.ts                              # 状态机和运行序号
│       └── errors.ts                               # 可向用户展示的异常
├── events/
│   └── src/
│       └── index.ts                                # 按运行标识与序号读取状态事件
├── runtime/
│   └── src/
│       ├── host/
│       │   ├── index.ts                            # 请求去重、任务创建、重试和查询
│       │   ├── runs/
│       │   │   └── run-manager.ts                  # 调度、超时、取消与终态提交
│       │   └── recovery/
│       │       └── index.ts                        # 标记未完成的历史运行
│       └── ports/
│           └── run-store.ts                        # 运行存储接口
└── capabilities/
    └── src/
        └── registry/
            └── index.ts                            # 按来源和所需权限判断可用性
```

<a id="core"></a>

## 02　协议、客户端与执行内核

客户端通过协议控制运行。内核通过端口调用模型和工具，具体实现由桌面运行时注入。

```text
packages/
├── protocol/                                       # 进程间通信契约
│   └── src/                                        # 共享类型与校验
│       ├── commands/                               # 传输层控制指令
│       │   └── protocol-command.ts                 # describe、history、start、retry、read、cancel、events
│       ├── events/                                 # 事件体、帧顺序与结束状态
│       └── transport/                              # 请求信封、应答、版本与错误码
├── sdk/                                            # 客户端 SDK
│   └── src/                                        # 供桌面端调用的接口
│       ├── client/                                 # 新建、读取与取消任务
│       └── stream/                                 # 异步事件流、游标、去重与缺帧检测
└── kernel/                                         # Agent 核心引擎
    └── src/                                        # 决策与执行
        ├── loop/                                   # 单次任务的循环
        │   ├── turns/                              # 每轮推理与工具结果回填
        │   │   └── run-turn.ts                     # 处理模型输出并决定下一步
        │   ├── limits/                             # 轮次、时长与取消信号
        │   └── finish/                             # 终止条件与资源清理
        ├── ports/                                  # 由宿主注入的模型、工具与事件接口
        └── lifecycle/                              # 任务、轮次、工具调用的生命周期
```

<a id="commands"></a>

## 03　用户命令系统

将输入解析成命令与参数，按来源和权限匹配动作。命令可以立即返回，也可以发起一次 Agent 任务。

```text
packages/
└── commands/                                       # 用户命令系统
    └── src/                                        # 命令解析与执行
        ├── spec/                                   # 命令定义
        │   ├── command-spec.ts                     # 名称、别名、参数、来源与动作
        │   └── action.ts                           # 支持 Handler、Skill、Tool、Agent、Workflow
        ├── discovery/                              # 按来源读取命令
        │   ├── builtin/                            # 加载随应用发布的声明
        │   └── plugins/                            # 读取已启用插件声明的命令
        ├── registry/                               # 注册表
        │   ├── index.ts                            # 建立命令、别名与来源索引
        │   └── conflicts.ts                        # 拒绝覆盖保留命令与同名冲突
        ├── parser/                                 # 输入解析
        │   ├── tokenize.ts                         # 解析引号、空格与选项
        │   └── resolve.ts                          # 匹配最长命令路径及子命令
        ├── validation/                             # 校验参数和当前会话条件
        ├── dispatch/                               # 统一分发
        │   ├── dispatcher.ts                       # 检查可用范围与权限后选择动作
        │   └── actions/                            # 动作适配
        │       ├── handler.ts                      # 调用已注册处理器
        │       ├── skill.ts                        # 指定技能版本并启动 Agent 任务
        │       ├── tool.ts                         # 经授权的工具执行器调用
        │       ├── agent.ts                        # 选择已有 Agent 定义
        │       └── workflow.ts                     # 启动已注册工作流
        ├── completion/                             # 生成当前可用的补全候选
        ├── history/                                # 脱敏记录与历史查询
        └── result/                                 # 返回即时结果或运行标识
```

<a id="intelligence"></a>

## 04　模型、上下文、记忆与知识库

上下文决定这一轮模型能看到的材料。记忆保存获准复用的信息。知识检索保留可核对的原始出处。

```text
packages/
├── models/                                         # 模型接入与路由
│   └── src/                                        # 模型服务
│       ├── gateway/                                # 选择模型、限流与失败处理
│       ├── providers/                              # 服务商适配
│       │   ├── local/                              # 本机推理服务
│       │   └── remote/                             # 云端服务
│       ├── streaming/                              # 文本增量与工具参数分片聚合
│       └── usage/                                  # Token 用量与费用汇总
├── context/                                        # 每轮模型输入
│   └── src/                                        # 上下文构建
│       ├── assembly/                               # 汇集任务、技能、消息和工具结果
│       ├── budget/                                 # 分配输入窗口并预留输出
│       └── compaction/                             # 压缩历史与冗长结果
│           ├── summaries/                          # 生成可追溯的阶段摘要
│           └── retention/                          # 保留约束、待办与未完成调用
├── memory/                                         # 跨轮次与跨任务记忆
│   └── src/                                        # 记忆管理
│       ├── working/                                # 当前任务的工作摘要
│       └── long-term/                              # 长期记忆
│           ├── write/                              # 提取、标注来源、合并与纠错
│           ├── recall/                             # 按范围过滤、检索与排序
│           └── forget/                             # 处理过期、删除与索引失效
└── knowledge/                                      # 外部资料与知识检索
    └── src/                                        # 检索增强生成
        ├── ingest/                                 # 文档接入
        │   ├── loaders/                            # 文件解析与元数据提取
        │   ├── chunking/                           # 按标题、段落和页码切分
        │   └── indexing/                           # 全文或向量索引
        └── retrieval/                              # 知识召回
            ├── search/                             # 按访问范围检索
            ├── rerank/                             # 候选去重与重排
            └── citations/                          # 关联原文片段与出处
```

<a id="extensions"></a>

## 05　工具、MCP、技能、插件与钩子

公共框架负责校验、加载和受控执行。两个 Creator 的说明、模板和私有实现随各自资源包交付。

```text
packages/
├── tools/                                          # 工具执行框架
│   └── src/                                        # 工具生命周期
│       ├── registry/                               # 工具名称、版本与输入输出定义
│       ├── validation/                             # 校验参数、结果与资源边界
│       └── execution/                              # 受控执行
│           ├── invoke.ts                           # 检查授权、执行并返回结果
│           ├── receipts.ts                         # 记录回执并核对不确定结果
│           └── cancellation.ts                     # 超时、取消与清理
├── mcp/                                            # 外部服务连接
│   └── src/                                        # MCP 客户端
│       ├── servers/                                # 服务配置、端点与凭据引用
│       ├── sessions/                               # 建连、能力发现与重连
│       ├── transports/                             # 本地进程与远端通信适配
│       └── adapters/                               # 将外部能力映射为内部接口
│           ├── tools/                              # 规范化工具名与参数
│           ├── resources/                          # 读取获准的资源
│           └── results/                            # 过滤、截断与脱敏
├── skills/                                         # 通用技能框架
│   └── src/                                        # 发现与加载技能
│       ├── discovery/                              # 定位技能与版本
│       │   ├── sources/                            # 内置、用户与受信工作空间
│       │   └── metadata/                           # 解析 SKILL.md 的名称与描述
│       ├── matching/                               # 选择技能
│       │   ├── explicit.ts                         # 处理用户点名或命令指定的技能
│       │   └── ranking.ts                          # 对自然语言请求的候选技能排序
│       ├── loading/                                # 按需装入指令与参考资料
│       ├── validation/                             # 文件布局、资源引用与声明校验
│       └── versions/                               # 安装、启停、版本切换与回滚
├── plugins/                                        # 通用插件框架
│   └── src/                                        # 安装和运行插件
│       ├── manifest/                               # 校验清单、版本和能力声明
│       ├── lifecycle/                              # 生命周期
│       │   ├── install/                            # 检查来源、预览权限与安装
│       │   ├── activate/                           # 按需启动与依赖绑定
│       │   ├── upgrade/                            # 版本迁移与回滚
│       │   └── remove/                             # 禁用、注销贡献项与清理
│       ├── contributions/                          # 接入各类扩展点
│       │   ├── commands.ts                         # 将插件命令提交给统一注册表
│       │   ├── resources.ts                        # 登记技能、Agent 和工作流
│       │   └── executables.ts                      # 登记工具与受限 Hook
│       └── host/                                   # 插件通信、故障隔离与资源回收
└── hooks/                                          # 生命周期扩展
    └── src/                                        # 注册与触发
        ├── registry/                               # 按事件和优先级登记
        ├── stages/                                 # 推理前、工具前后与运行结束
        └── policies/                               # 超时、错误处理与观察者隔离
```

<a id="planning"></a>

## 06　规划、工作流、协作与调度

规划器为当前目标拆分步骤。预定义工作流按已有节点运行。定时触发和多 Agent 委派都复用任务宿主。

```text
packages/
├── planner/                                        # 动态任务规划
│   └── src/                                        # 从目标生成步骤
│       ├── decompose/                              # 分解目标与定义验收条件
│       ├── graph/                                  # 核验依赖、环路与可用工具
│       └── replan/                                 # 根据验证结果修订未完成步骤
├── workflow/                                       # 预定义工作流
│   └── src/                                        # 流程执行
│       ├── definition/                             # 节点、边、分支与变量
│       ├── engine/                                 # 依赖调度、条件路由与汇合
│       └── checkpoints/                            # 保存步骤状态与恢复位置
├── multi-agent/                                    # 多 Agent 协作
│   └── src/                                        # 协作控制
│       ├── supervisor/                             # 拆分职责与委派子任务
│       ├── workers/                                # 独立上下文和工具范围
│       └── aggregation/                            # 汇总子任务结果与冲突
└── scheduler/                                      # 定时与事件触发
    └── src/                                        # 调度管理
        ├── triggers/                               # 时间、周期、时区与事件条件
        ├── queue/                                  # 并发限制、排队与取消
        └── recovery/                               # 触发去重和离线补偿
```

<a id="infra"></a>

## 07　持久化、安全、隔离与诊断

存储模块提供访问接口。Host 组织事务，保存结果和事件。策略检查覆盖命令和自然语言两条路径。

```text
packages/
├── storage/                                        # 存储实现
│   └── src/                                        # 持久化适配
│       ├── sqlite/                                 # 本地数据库
│       │   ├── migrations/                         # 初始化表结构与版本迁移
│       │   └── repositories/                       # 数据访问
│       │       ├── runs.ts                         # 任务及请求去重键
│       │       ├── events.ts                       # 按任务和序号读写事件
│       │       └── tool-calls.ts                   # 调用意图和执行回执
│       ├── artifacts/                              # 产物文件、引用与保留期限
│       └── indexes/                                # 全文及可选向量索引适配
├── security/                                       # 身份、权限与审计
│   └── src/                                        # 公共策略
│       ├── policy/                                 # 资源授权范围与拒绝规则
│       ├── approvals/                              # 审批目标、参数摘要、有效期和单次使用
│       ├── redaction/                              # 日志和模型输入中的敏感字段处理
│       └── audit/                                  # 记录授权决定与操作结果
├── sandbox/                                        # 隔离执行
│   └── src/                                        # 受限执行环境
│       ├── runners/                                # 启动、监测和终止隔离任务
│       └── restrictions/                           # 文件、网络、进程与资源限制
└── observability/                                  # 运行诊断
    └── src/                                        # 可观测性
        ├── tracing/                                # 关联任务、轮次和工具调用
        ├── metrics/                                # 首字延迟、成功率与成本
        └── logging/                                # 结构化诊断记录
```

<a id="builtin"></a>

## 08　内置命令与两个 Creator

用户可通过自然语言或斜杠命令发起创建。生成的候选内容先保留在草稿区，经检查和确认后，再由通用管理流程安装或启用。

```text
builtin/
├── commands/                                       # 内置命令声明与处理器
│   ├── index.ts                                    # 绑定可信实现、声明与能力来源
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
│   │   ├── enable.ts                               # /skill enable 启用已安装技能
│   │   └── disable.ts                              # /skill disable 停用技能
│   └── plugin/                                     # 插件管理
│       ├── list.ts                                 # /plugin list 查看插件
│       ├── install.ts                              # /plugin install 调用统一安装流程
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
│   │   ├── tools/                                  # 由元插件内部使用的受控操作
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

扩展自带的测试覆盖自身逻辑。仓库级测试关注协议、跨进程行为、权限与完整用户路径。

```text
tests/
├── unit/                                           # 单元测试
│   ├── commands/                                   # 命令分词、子命令匹配与参数校验
│   └── kernel/                                     # 取消、终止条件与工具回填
├── contract/                                       # 接口契约测试
│   ├── protocol/                                   # 版本、事件序号与错误格式
│   └── extensions/                                 # 插件清单与 SDK 兼容性
├── integration/                                    # 跨组件集成
│   ├── commands/                                   # 命令发现、注册与分发
│   │   ├── skill-create.test.ts                    # 指定内置元技能并启动一次运行
│   │   ├── plugin-create.test.ts                   # 元插件启停时正确注册和注销子命令
│   │   └── visibility.test.ts                      # 开发者 CLI 命令不进入用户补全
│   ├── runtime/                                    # 任务恢复
│   │   ├── replay.test.ts                          # 界面重载只续读事件
│   │   └── approvals.test.ts                       # 审批过期与取消竞争
│   └── extensions/                                 # 更新失败回滚与同名冲突
├── e2e/                                            # 桌面端完整用户流程
│   ├── creators/                                   # 从输入到预览、确认和启用
│   │   ├── skill.test.ts                           # 自然语言和命令入口一致
│   │   └── plugin.test.ts                          # 拒绝安装时只保留草稿
│   └── sessions/                                   # 切换会话、重载与取消
└── evaluation/                                     # 质量评测
    ├── datasets/                                   # 技能触发、工具选择与结果样本
    ├── runners/                                    # 模拟模型、授权与工具返回
    └── reports/                                    # 触发准确率、执行结果与版本对比
```
