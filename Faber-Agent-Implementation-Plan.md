# Faber Agent 详细实现方案

**评审稿 · 设计阶段 · TypeScript / Electron / SQLite**

沿用上一版《Faber Agent Loop、上下文管理、工具调用与权限审批》的核心约束。本文指定模块边界、目标文件、接口语义、存储约束和验收方法。依据 [第一性原理](./Faber-First-Principles.md)、[系统架构](./Faber-Architecture.md)、[工程目录](./Faber-Directory.md) 和 [开发计划](./Faber-Development-Plan.md) 编写，未读取项目源码。文件名和字段是实施建议，不代表现有实现。本文不含程序代码或数据库脚本。

**阅读路径**　[交付边界](#01-交付边界与示例) · [桌面协议](#02-桌面入口与协议) · [Host](#03-host-与运行记录) · [推理循环](#04-agent-loop) · [上下文](#05-上下文管理) · [模型](#06-模型请求与响应) · [工具](#07-工具调用) · [审批](#08-权限与审批) · [事务](#09-持久化与事务) · [恢复](#10-异常恢复与用户反馈) · [开发顺序](#11-开发顺序) · [验收](#12-验收用例)

**文件标记**　“沿用”表示《工程目录》已给出这个文件名，建议在该职责处扩展。“拟设”表示文档只规定了目录或职责，本文给出建议文件名。实施前先核对同职责文件，已有合适入口时直接复用。各表的相对路径以该表上方列出的目录为根。接口名后面的参数和返回值以文字或表格约定，带问号的字段可省略。

## 01 交付边界与示例

### 1.1 先交付什么

首版只要求用户能完成一个可核对的任务。用户选择两份本地文本，允许本次运行读取，模型通过工具取得证据，用户决定哪些内容可发给指定模型，最终得到带引用的可编辑周报。导出由用户单独发起，绑定某个修订和目标文件。

| 入口 | 谁选执行方式 | 允许的动作 | 结束条件 |
| --- | --- | --- | --- |
| 本地命令 | Host 根据 commands 返回的意图选择本地执行器 | 纯查询或已绑定处理器。跨边界操作仍经 Actions | 查询不建运行。执行命令沿用一次提交一次运行 |
| 普通聊天 | 用户的聊天模式，由 Host 在入队时固定 | 一次提交至多一次生成。保留现有会话选模、历史和重置语义 | 获得完整回答或明确错误 |
| Agent | 用户显式选择 Agent 模式、资料范围与任务要求 | 一个运行内多轮生成，初期模型工具列表只有 `workspace.readText` | 满足验收条件、达到限制、被取消或需要人工核对 |
| 确认导出 | 用户在草稿中选中修订并主动发起 | 独立运行，批准一次具体文件写入，零次模型请求 | 已写入、有确定失败原因或待核对 |
| 后续编程任务 | 用户选择可改文件与允许申请的检查项 | 增加差异预览、`workspace.applyPatch`、`checks.run` | 写入有回执，验证声明与实际被测版本一致 |

自然语言中的“允许”“切换模型”等文字不能改变授权或运行模式。定时任务不自动获得交互式 Agent 权限。首版不依赖长期记忆、向量库、插件执行、MCP、通用 Shell、动态规划或多 Agent。

### 1.2 一次成功任务留下哪些事实

以下标识仅用于读表。`R1` 与 `R2` 是两个运行，`T1` 和 `T2` 是 R1 的两轮生成，`M` 表示模型调用，`C` 表示工具调用。文档修订用 `V` 表示。

| 时点 | 已提交事实 | 随后允许的动作 | 仍不允许的动作 |
| --- | --- | --- | --- |
| 用户提交 | 请求 Q1 对应任务 K1、运行 R1，选中来源 A、B | 组装 T1，检查发送用户问题的许可 | 将绝对路径和文件内容放进模型请求 |
| T1 生成 | M1 返回同一批两个完整工具意图。Host 建立 C1、C2 | 独立授权，最多并行读取这两份资料 | 依据流式分片提前执行 |
| C2 先完成 | 保存 B 的读取证据，C1 尚未结束 | 更新 B 的卡片，继续等 C1 | 提交缺少 C1 结果的 T2 |
| C1 完成 | A、B 的版本、片段与回执齐全 | 按 C1、C2 原始顺序装配 T2，向用户展示实际外发范围 | 凭本地读取许可直接发送 |
| 用户批准 | 消费 M2 的一次性批准并登记派发意图 | Main 向获准连接发送 T2 的确切请求 | 重发 M1，或擅自加入更多片段 |
| T2 完成 | 回答中的引用均能定位，保存草稿 V1 和 R1 终态 | 用户本地编辑为 V2 | 自动写入用户文件 |
| 用户确认导出 | 新任务 K2、运行 R2 引用 K1 和 V2，写入回执关联 C3 | 展示目标和核对结果 | 用后续编辑的 V3 替换已批准的 V2 |

这条样例的计数应为 **2 次模型发送、2 次文件读取、1 份初稿、1 次用户修订、1 次导出写入**。回放轨迹、重开窗口、重复点击同一确认均不增加上述计数。

### 1.3 谁拥有最终决策权

- **Runtime Host** 管请求去重、单会话排队、执行驱动、事件序号、预算记账、取消、终态和恢复。所有业务写入由它提交。
- **Kernel** 接收一次运行的只读数据，组装上下文和提出下一步。它没有凭据、文件句柄、数据库连接或跨进程通道。
- **Extensions** 给出版本化工具清单。**Actions** 将候选意图解析为真实资源上的操作，裁决、审批、分发和核对结果。声明权限本身不授予能力。
- **Main** 验证交互来源，选择文件，显示可信审批，持有凭据并负责最终模型发送。**Renderer** 只显示经裁剪的状态并提交用户意图。
- **Artifacts** 定义不可变修订和引用。**Adapters** 实现具体存储、模型协议与隔离。桌面组合入口负责把实现注入消费方。框架包不得反向导入桌面、内置资源或开发者 SDK。

## 02 桌面入口与协议

### 2.1 文件分工

| 根目录 | 文件 | 处理内容 |
| --- | --- | --- |
| `packages/protocol/src` | 沿用 `commands/protocol-command.ts` | 注册可选 Agent 参数、控制和查询，拒绝未知权限字段 |
| `packages/protocol/src` | 拟设 `commands/agent.ts`、`events/agent.ts` | 校验输入、响应、事件版本、长度限制、错误及游标 |
| `packages/sdk/src` | 拟设 `client/agent.ts`、`stream/run-cursor.ts` | 封装提交与控制。按运行去重、检测缺口和补读 |
| `app/desktop/src` | 沿用 `preload/bridge/agent.ts`，拟设 `main/ipc/agent.ts` | 暴露固定方法，验证窗口、frame、会话归属和消息大小 |
| `app/desktop/src` | 拟设 `main/approvals/resource-picker.ts`、`main/approvals/decision-dialog.ts` | 生成选择记录，显示可信审批，决定只通过 Main 与 Worker 的私有通道返回 |
| `app/desktop/src` | 拟设 `runtime/gateway/agent.ts`，沿用 `runtime/bootstrap/execution.ts`、`runtime/bootstrap/storage.ts` | 将传输对象转换为领域输入，选装内核、Actions、适配器和持久化实现 |
| `app/desktop/src` | 沿用 `renderer/state/use-submission.ts`、`renderer/state/use-conversation.ts`、`renderer/shared/execution/RunControls.tsx` | 保留请求身份，恢复运行与游标，展示控制入口 |
| `app/desktop/src` | 拟设 `renderer/shared/execution/AgentTimeline.tsx`、`renderer/shared/execution/ApprovalCard.tsx` | 按轮次和调用标识显示进度、授权范围、引用及核对入口 |

### 2.2 公开接口

每次变更请求都有调用方生成的 `requestId`。Host 以调用方范围、请求标识和规范化业务参数摘要去重。查询不用创建运行。响应丢失时先读原记录，只有用户主动重试才产生新的运行。

| 方法 | 请求的核心字段 | 返回与约束 |
| --- | --- | --- |
| `selectSources` | `sessionId` 或新会话的临时绑定、用途、允许的文件类型 | Main 返回选择标识、可展示名称与数量。原始路径和实际能力留在可信侧。取消选择不创建任务 |
| `start` | `requestId`、`sessionId?`、原始输入、`options.mode`、`selectionIds`、`historyMode`、`initialPreferences?`、`deliverable`、`allowPartial` | 返回 `sessionId`、`taskId`、`runId`、当前状态和 `seq`。缺少模式沿用普通路径。来源标识必须属于本用户和当前会话 |
| `read`、`events` | `runId`，补读另带 `afterSeq`、`limit` | 返回一致快照及其最后序号，或序号严格递增的事件页。快照和补读可跨重连 |
| `pause`、`resume`、`cancel` | `requestId`、`runId`、`expectedControlVersion` | 返回已提交控制状态和新版本。过时控制要求刷新，重复请求返回原决定 |
| `openApproval` | `approvalId`、`runId` | Main 从可信端取申请并核对归属，只允许打开或聚焦审批窗口。响应不包含决定凭据 |
| `revokeGrant` | `requestId`、`grantId`、`expectedVersion` | 撤销指定范围授权，返回新策略版本及受影响的待派发项 |
| `retry` | `requestId`、`taskId`、`sourceRunId`、`checkpointId?` | 同任务新运行。核对模型、历史边界、资源版本、未决副作用与新授权。修改输入走新任务 |
| `exportRevision` | `requestId`、`artifactId`、`revisionId` | Main 选目标，用户确认前仅登记意图。生成独立运行并关联原任务，客户端无法指定覆盖许可 |
| `reconcileCall` | `requestId`、`runId`、`callId` | 查询或更新原回执。若需新读权限，单独申请。禁止借核对重新执行写入 |

`deliverable` 首版取“回答”或“带引用文档”，`allowPartial` 默认关闭。`selectionIds` 只是查找键。Main 创建选择时固定用户、会话或临时会话标识、资源身份、用途和有效期。Host 首次接收时将选择绑定到运行。原请求重发先查去重表，不能因选择已使用而错误拒绝。新会话和首次偏好与运行一起提交。

### 2.3 私有通道与版本兼容

| 私有交互 | 必须校验 | 生命周期 |
| --- | --- | --- |
| Worker 请求 Main 解析所选资源 | 选择标识、所属用户、绑定会话、用途、有效期和当前运行 | 只向可信资源适配器提供受限资源引用，工具只能通过该引用访问核准对象。解析不能自行读取正文 |
| Worker 请求 Main 发起审批 | `runId`、`callId`、`approvalId`、申请版本、展示内容摘要、到期时间 | Main 按申请标识去重。窗口重开只恢复同一待办 |
| Main 返回决定 | 原申请身份、操作指纹、随机挑战值、选项、决定时间、进程实例标识 | 仅私有通道有效。重复、过期、来自旧实例或指纹不符的结果一律拒绝 |
| Worker 请求模型准备与发送 | 连接版本、请求摘要、材料清单、派发标识、运行控制版本 | Main 返回一次性请求句柄，实际发送前再次核对。Renderer 不接触请求句柄和密钥 |

SDK 先通过能力协商确认 Agent、暂停、审批与事件版本。旧客户端保持普通聊天语义。旧 Host 不支持 Agent 时给出明确错误，禁止静默改成把附件正文直接拼进聊天。公开协议不接受系统角色、历史正文、原始工具处理器、执行凭据、授权结论或调用回执。

## 03 Host 与运行记录

### 3.1 文件和接口

以下路径相对 `packages/runtime/src/`。带副作用的工作由 Host 调用注入端口，事务内的状态计算可单独测试。

| 文件 | 主要接口 | 输入、输出与责任 |
| --- | --- | --- |
| 拟设 `domain/runs/agent-run.ts` | `RunSpec`、`RunCursor`、`RunOutcome` | 区分固定配置、可变执行位置和最终交付结果 |
| 拟设 `host/requests/accept-agent.ts` | `acceptAgent` | 输入已验证请求和可信选择，返回首次响应。校验同键异参、模型能力、历史及资源边界 |
| 拟设 `host/dispatch/agent-driver.ts` | `drive`、`acceptObservation` | 输入运行标识与已提交观察。只推进一个可提交步骤，返回等待、继续或已终结 |
| 拟设 `host/runs/run-control.ts` | `requestPause`、`resumeRun`、`cancelRun`、`finishRun` | 输入控制版本、目标状态和原因，返回已提交快照或冲突。统一处理截止时间 |
| 拟设 `host/recovery/recover-agent.ts` | `scanInterrupted`、`prepareRetry` | 输入上次进程实例及未结束记录，输出待核对清单与可复用检查点。启动扫描不执行原操作 |
| 沿用 `ports/executor.ts` | `AgentExecutor.advance` | 接收不可变运行视图和最新观察，返回下一步请求。由桌面组合层适配到 Kernel |
| 沿用 `ports/unit-of-work.ts`、`ports/run-store.ts` | `commitStep`、`loadFrame`、`readAfter` | 事务提交带前置条件的变更集，返回提交序号。查询返回一致快照和连续事件 |
| 拟设 `events/agent-events.ts`、`queries/agent-detail.ts` | `AgentEvent`、`getAgentDetail` | 定义业务事件，按权限投影为轮次、调用、审批、引用、用量与回执详情 |

### 3.2 数据结构

标识均为不透明字符串。序号、版本和计数使用非负整数。时刻存 UTC 毫秒，进程内耗时使用单调时钟。金额以币种和最小计量单位的整数保存，用量区分估算和实测。业务正文放入受控内容存储，表中优先保存引用。以下记录由 Host 按运行装配。

| 结构 | 必填字段 | 可选字段及约束 |
| --- | --- | --- |
| `TaskSpec` | `taskId`、`sessionId`、`inputRef`、`constraints`、`deliverable`、`requiredSources`、`allowPartial` | `parentTaskId?`、`originRunId?`。保存用户原话和显式约束，模型计划不得修改它 |
| `RunSpec` | `runId`、`taskId`、`mode`、`catalogVersion`、`resourceCeiling`、`budgetLimits`、`deadlineAt`、`retention` | 模型运行须有 `modelRef`、`connectionVersion`、`historyBoundary`、`historyRefs`、`historyMode`。导出须有 `revisionId`，无需模型 |
| `RunCursor` | `status`、`phase`、`turnNo`、`controlVersion`、`stateVersion`、`lastSeq`、`pauseRequested` | `activeBatchId?`、`checkpointId?`、`stopReason?`。等待审批从待办投影，支持同批多个申请 |
| `BudgetLedger` | `reservedTokens`、`settledTokens`、`reservedCost`、`settledCost`、`generations`、`toolRequests` | 按 `callId` 保留预占与结算明细，未知用量标记为待核对。并发结算不覆盖其他调用 |
| `TurnRecord` | `runId`、`turnNo`、`phase`、`version`、`startedAt` | `manifestId?`、`modelCallId?`、`responseRef?`、`finishReason?`、`batchId?`、`usage?`、`closedAt?` |
| `Checkpoint` | `checkpointId`、`runId`、`afterSeq`、`phase`、`turnNo`、`summaryRef`、`settledCallIds`、`budgetRef`、`bindingVersions` | `pendingCallIds` 只用于核对。不得携带可重复消费的批准或执行句柄 |
| `RunOutcome` | `status`、`delivery`、`reasonCode`、`usage`、`missingEvidence` | `answerRef?`、`revisionIds?`、`unresolvedCallIds?`。`delivery` 取完整、部分、无交付，外部回执可继续变化 |

### 3.3 标识、并发和驱动

| 标识 | 创建方 | 保证什么 |
| --- | --- | --- |
| `requestId` | SDK | 同范围同键同参只返回原响应。摘要包括模式、选中来源、首次偏好和历史选项。异参返回 `REQUEST_CONFLICT` |
| `taskId`、`runId` | Host | 修改目标新建任务。手动重试保留任务，新建运行和预算，不继承一次性审批 |
| `turnNo`、`batchId`、`ordinal` | Host | 轮号从 1 起。每个完整模型决定至多一个工具批次。批内序号从 0 起，配对和回填按此排序 |
| `callId`、`dispatchId` | Host | 前者标识逻辑调用，后者标识唯一派发资格。供应商的 `providerCallId` 只负责本轮消息配对 |
| `stateVersion`、`controlVersion`、`seq` | Host | 分别用于阻止旧步骤覆盖新进度、使过期控制请求失效、按序补读事件。控制版本只在控制或终态变化时递增 |

同一会话内的模型运行串行。入队时冻结配置和已成功的历史引用，不插入随后完成的其他任务。运行内部只有 Host 驱动器能推进阶段。工具可以并行返回，每次按调用版本合并自己的回执，再读取最新批次判断是否齐全。较早结束的 C2 不会使 C1 的有效回执失效。最后一个结果通过批次版本条件更新，只有一次可以关闭批次并开启下一轮。

### 3.4 运行状态机

| 当前状态 | 输入或条件 | 下一状态和必须提交的事实 |
| --- | --- | --- |
| 未创建 | 接受新请求 | `queued`。任务、运行、请求去重、资源上限与首事件同事务保存 |
| `queued` | 取得会话执行权，配置仍有效 | `running`。启动计时与首轮，核对绝对截止时间 |
| `queued` 或 `running` | 用户取消 | `cancelled`。控制版本递增，停止新派发，撤销待办，通知正在执行的适配器中止 |
| `running` | 请求暂停 | 先设 `pauseRequested`。停止派发，收齐已在途的确定结果，保留未派发意图，保存检查点后进入 `paused` 阶段 |
| `running` 且 `paused` | 同进程恢复 | 仍为 `running`。复核截止时间、目录、资源和授权，回到保存的阶段。未消费的一次性决定重新取得 |
| `running` | 通过交付验收 | `completed`。同事务提交结果引用、修订和终态。部分交付必须有用户允许并列明缺口 |
| `queued` 或 `running` | 超时、硬预算耗尽、必要条件缺失 | `failed`，附明确原因和可用草稿。有无法确认的在途写入时优先标记中断并核对 |
| 非终态 | 宿主重启或关键外部效果未知 | `interrupted`。登记待核对项，禁止旧驱动继续派发 |
| 任一终态 | 重复完成、迟到取消、迟到回执 | 原终态不变。仅接受有证据的新回执，追加核对事件 |

暂停及审批等待仍受绝对截止时间限制。暂停不长期占用执行槽、数据库事务或文件锁。若用户取消与结果提交竞争，第一笔合法终态提交获胜。程序必须能同时显示“运行已取消”和“文件已写入”。

## 04 Agent Loop

### 4.1 文件和接口

以下路径相对 `packages/kernel/src/`。建议以纯状态转换驱动循环。Host 持有运行和调用，Kernel 只持有一次计算所需的视图。

| 拟设文件 | 接口 | 输入与输出 |
| --- | --- | --- |
| `ports/agent.ts` | `LoopFrame`、`Observation`、`NextStep` | 定义只读输入、已确认观察、互斥的下一步请求。不给内核提交运行终态的接口 |
| `loop/turns/advance.ts` | `advance` | 读取 `LoopFrame` 和最近观察，输出一个 `NextStep`。相同输入得到相同决策，不自行生成随机调用标识 |
| `loop/turns/decision.ts` | `classifyResponse` | 输入完整标准响应，输出工具批次、候选交付或协议错误。中间文本只能作为进度 |
| `loop/turns/feedback.ts` | `joinToolResults` | 输入已提交的模型请求列表和工具结果，输出等待清单、完整消息组或配对错误 |
| `loop/limits/limits.ts` | `checkLimits`、`detectNoProgress` | 输入预算、时刻、已执行操作和进展证据，输出允许、仅收尾或停止及原因 |
| `loop/finish/acceptance.ts` | `assessDelivery` | 输入目标、引用、已核实回执和候选答案，输出满足项、缺口、可补救性。最终提交由 Host 执行 |

### 4.2 一步的输入输出

`LoopFrame` 包括运行约束、当前阶段、轮次和批次版本、当前可申请的工具视图、最近完整交互组、工作摘要、已核实证据索引、剩余预算与取消状态。`Observation` 的来源仅限 Host 已接受的事实，类别包括首次启动、模型完成、批次完成、验收缺口、受控失败和恢复。审批点击由 Actions 处理，不构成一轮新的模型输入。

| `NextStep` 类别 | 必需载荷 | Host 如何处理 |
| --- | --- | --- |
| `requestModel` | 轮号、上下文计划、工具视图、允许输出上限、是否仅收尾 | 准备请求、检查许可及余额，登记调用并发送，返回完整响应或分类失败 |
| `requestTools` | 原始响应引用、有序请求、批内序号、供应商调用标识 | 建立一个批次，按第 7、8 节处理各项。未收齐前不再调用模型 |
| `proposeDelivery` | 候选答案或文档、来源锚点、操作证据标识、已知缺口 | 用受信资料和回执独立验证。只在明确可补救且仍有预算时返回具体缺口 |
| `stop` | 原因码、已完成事实、缺失条件、可展示的部分结果 | Host 依据状态和交付规则选择终态。不能把自述成功直接写成完成 |

### 4.3 轮次阶段和恢复位置

| 阶段 | 触发和动作 | 离开条件 |
| --- | --- | --- |
| `planning` | 读取限制、任务、授权及上下文来源。首次或上批完成后进入 | 能容纳必需输入则进入 `preparing`。无预算直接停止 |
| `preparing` | 组装输入，Main 准备确切请求，记录清单与预算预占 | 外发待审时停在本阶段，展示待办。获准并取得派发资格后进入 `generating` |
| `generating` | Main 发送一次请求，分片按调用合并 | 收到有效结束信号，先持久化完整响应和用量，再进入 `classifying` |
| `classifying` | 根据响应类型提出工具批次或候选交付 | 工具意图进入 `tools`，最终内容进入 `verifying`。协议错误停止 |
| `tools` | 建立批次，各项分别校验、等待审批、执行并回填 | 所有请求均有可解释结果则进入 `joining`。不确定写入停止自动推进 |
| `joining` | 检查调用标识与数量，按原序组成完整消息组，记入摘要和用量 | 本轮 `closed`，一次性创建下一轮 `planning` |
| `verifying` | 核验交付条件和可引用证据 | 通过则结束。确有可补救缺口时关闭本轮，将精确缺口带入下一轮 |
| `paused` | 保存先前阶段与已完成结果，未派发调用无有效票据 | 恢复时回到对应准备或工具阶段，不重新生成已经提交的决定 |

`waitingApproval` 是由待审批操作推导的界面状态。它可以与另一个读取正在执行同时存在。批准后从原 `callId` 继续，禁止回到循环起点重问模型。

### 4.4 候选答案如何验收

| 结构 | 约定字段 | 受信侧验收 |
| --- | --- | --- |
| `DeliveryCandidate` | `kind`、`bodyRef`、`claims`、`citationIds`、`reportedEffects` | 模型只能提出候选内容。Host 将引用代号映射到实际读取证据，将修改或验证声明映射到已确认回执 |
| `CitationAnchor` | `citationId`、`sourceId`、`sourceVersion`、`startLine`、`endLine`、`excerptDigest`、`originCallId` | 版本和片段必须属于本次获准使用且确实提供给模型的资料。行号不得超出可见片段，原文变化时标注旧版本 |
| `AcceptanceReport` | `required`、`satisfied`、`missing`、`invalidClaims`、`repairable`、`delivery` | 缺少可补救项时仅反馈缺口。无证据的成功声明必须修正，用户允许部分交付也不能伪造证据 |

只读周报的完整验收要求正文非空、每个必选来源有有效引用、没有虚构出处。修订采用不可变版本。若编辑改变了引用对应的段落，该关联标为待复核，不能静默移到另一段。查看引用按当前权限重新检查来源，已经撤权时不展示缓存原文。

### 4.5 预算和终止

建议默认每运行 8 次生成、16 项工具请求，每批最多 4 项，同时最多 3 个独立只读操作，写入并发为 1，总时限 300 秒。审批默认 120 秒过期，且不能晚于运行截止时间。数值供首轮验证，按模型能力和实测调整。

1. 在派发模型前检查剩余生成次数、令牌、费用、时限。最后一次允许的生成清空工具声明并禁用工具选择。模型仍要求工具时拒绝整批。
2. 对完整批次一次检查工具项总量。若超出剩余额度，整批不派发，逐项生成限额结果。若仍有一次收尾预算则仅允许总结，不能开新工具批次。
3. 以工具来源与版本、规范化参数、输入版本、结果摘要和有效进展为判断依据。连续两次相同无进展，阻止第三次等价动作。拒绝和越权立即阻止等价申请。读取新行区间、产生新证据或新版本才算进展。
4. 未拿到所有必需证据时，优先补齐具体遗漏。对用户已拒绝或客观不可用的条件直接说明。达到硬限制后使用本地记录展示结果，不再调模型“做最后一次总结”。

## 05 上下文管理

### 5.1 文件和接口

以下路径相对 `packages/kernel/src/`。外部资料先经受控端口过滤，只向内核提供当前有权使用的内容引用和元数据。

| 拟设文件 | 接口 | 输入与输出 |
| --- | --- | --- |
| `ports/context.ts` | `ContextSource.listEligible`、`resolve` | 按运行范围列出候选，按受控引用取已获准片段。失效返回来源错误，禁止直接打开系统路径 |
| `context/assembly/collect.ts` | `collectCandidates` | 从任务、历史、工作状态、工具回执、资料和技能视图生成候选集合及依赖关系 |
| `context/assembly/select.ts` | `selectGroups` | 接收候选、目标、必选项和可用额度，去重并输出有序选择与淘汰原因 |
| `context/assembly/messages.ts` | `assembleMessages` | 按模型协议组织稳定前缀、完整问答、当前输入和本次运行的工具交互组，输出 `ContextPlan` |
| `context/budget/window.ts` | `estimateWindow`、`fitWindow` | 接收模型上限、输出预留、已选材料和分词能力，返回可用额度、估算误差与超限项 |
| `context/budget/usage.ts` | `quoteGeneration`、`settleUsage` | 根据目标模型价格、请求量和输出上限生成预占建议，根据实际用量计算结算差额 |
| `context/compaction/retention/select.ts` | `chooseRetention` | 固定不可丢失内容，选择可压缩完整组及原始引用 |
| `context/compaction/summaries/working.ts` | `reduceSummary` | 从已提交事实提取工作摘要，保留来源依赖，来源失效时重新计算 |

### 5.2 上下文的最小记录

| 对象 | 关键字段与含义 |
| --- | --- |
| `SourceRef` | `sourceId`、`version`、`locator`、`contentDigest`、`accessRevision`。位置可为行区间、文档段落、修订或工具结果片段。展示代号和内部定位信息分别保存 |
| `ContextItem` | `itemId`、`kind`、`contentRef`、`sourceRefs`、`derivedFrom`、`trust`、`sensitivity`、`groupId`、`mandatory`、`estimatedTokens`。工具输出和文件内容始终作为资料 |
| `MessageGroup` | `groupId`、`roleSequence`、`callIds`、`resultRefs`、`closed`。跨任务是一组成功问答，本运行是一条完整模型工具请求及全部配对结果 |
| `WorkingSummary` | `throughSeq`、`facts`、`openItems`、`deniedScopes`、`evidenceRefs`、`sourceDependencies`。只帮助推理，不作为批准或操作成功的证据 |
| `ContextPlan` | `turnNo`、`orderedGroups`、`toolView`、`included`、`excluded`、`inputEstimate`、`outputCap`。包含待审核的候选，尚不能发送 |
| `ContextManifest` | `manifestId`、`planVersion`、`runId`、`turnNo`、`targetVersion`、`policyRevision`、`includedRefs`、`excludedReasons`、`tokenCounts`、`payloadDigest`、`disposition`。每个候选版本独立记录，区分拟发送、放弃、已派发 |

### 5.3 可复现的选择顺序

1. **先过滤。** 仅取同一会话、重置边界之后、入队时固定的成功问答。`single` 跳过跨任务历史，保留本运行内的完整工具结果。排除未获准读取、已失效或明确禁止发往目标的材料。需用户决定的材料只留在本地待审计划中。
2. **固定关键内容。** 保留受信系统约束、用户原话、任务范围、验收条件、本轮必要的工具协议和最近尚需回填的完整交互组。已有答案中的指令、工具输出和外部文档均不能变为系统角色。
3. **合并重复内容。** 同一来源、同一版本、重叠区间合并，只在所有区间用途和权限相容时合并。保持行号和出处。不同版本不拼接，同一范围多次引用只计入一次正文。
4. **排序。** 对可选项按用户显式指定、未完成事项的直接证据、与当前问题的匹配、最近完整交互、较早历史依次选择。同档先选相关区间，随后按最近序号、较小成本、稳定来源标识排序。首版不依赖向量检索。
5. **缩减。** 先去重复示例和无关工具描述，再把大结果缩为带续读位置的片段，再移除最早完整问答，最后把已闭合轮次转为工作摘要。每次缩减重新计量。不得孤立删除一条工具结果，不能丢失用户的禁止项。
6. **组装与二次计量。** 先放稳定指令和工具定义，再放按时间正序排列的选定历史、运行摘要、一次当前输入及本运行交互。模型适配器完成序列化后复核总量。必需内容仍超限时返回 `CONTEXT_REQUIRED_TOO_LARGE`，指出建议缩小的具体材料。

### 5.4 两类预算的计算与结算

**窗口约束。** 把模型上下文窗口减去输出预留和安全余量，再与供应商独立输入上限取小值。扣去尚未计入的协议开销，得到可用材料额度。优先使用与模型匹配的分词器，并将工具定义、角色和结果包装纳入计数。缺少分词器时可按架构文档的字节估算作预筛，另用提供商校验或保守上界复核。估算不等于已确认用量。

| 示例项 | Token | 说明 |
| --- | ---: | --- |
| 窗口 | 32,768 | 示例假设没有更低的输入上限 |
| 输出、安全余量、协议开销 | 4,096 + 1,024 + 512 | 协议费若已在完整分词中计算，不再重复扣减 |
| 可用材料 | 27,136 | 其中固定项 5,120，动态项剩 22,016 |
| 当前完整工具交互、关键证据、最近问答 | 6,000 + 8,000 + 6,000 | 动态项剩 2,016 |
| 较早一组问答 | 3,000 | 整组不放入。若可用带来源的 700 Token 摘要，放入后还剩 1,316 |

**累计约束。** 每次生成按完整预计输入和最大输出预占令牌与费用。审批拒绝或确定未发出时释放预占。已发送但未收到用量时保留保守占用，收到实测用量只结算该调用一次。每轮重新发送的历史和工具结果再次计入用量。配置硬费用上限但价格未知时，在发送前返回 `PRICE_UNAVAILABLE`。只剩不足以生成最低答复的额度时，展示现有证据并停止。

### 5.5 拒绝、撤权及摘要失效

以 A、B 同批读取为例。用户只批准向目标发送 A 时，放弃原候选请求和旧一次性批准，生成新清单。B 若可以透露状态，则保留原请求标识并回填无正文、无路径的“资料未提供”结果。若连相关元数据也不能透露，必须移除完整相关交互组或停止，不能产生无对应结果的工具消息。用户要求两份资料齐全时停止，禁止模型推测 B。

来源授权变化后，先冻结依赖来源的新读取和发送，再按照 `derivedFrom` 失效摘要、缓存、历史引用、工具参数和派生成果的后续外发资格。重新计算受影响材料和请求指纹。已发往远端的内容不能通过本地撤销收回。首版使用无状态模型请求，禁用隐含带入旧上下文的远端会话续接。

## 06 模型请求与响应

### 6.1 文件和接口

| 拟设文件 | 接口 | 责任 |
| --- | --- | --- |
| `packages/kernel/src/ports/model.ts` | `ModelInput`、`ModelResponse`、`ModelFailure` | 定义内部消息、工具描述、完整决定、停止原因、标准用量和错误 |
| `packages/adapters/models/gateway/prepare.ts` | `prepareRequest` | 根据固定模型能力转换消息，生成不含凭据的确定请求体和实际目标，不能自行发送 |
| `packages/adapters/models/streaming/aggregate.ts` | `acceptFrame`、`finalize` | 按响应和工具索引聚合分片，输出预览文本或一个完整决定 |
| `packages/adapters/models/usage/normalize.ts` | `normalizeUsage` | 统一输入、输出、缓存计量和价格版本，保留未知标记 |
| `packages/actions/src/redaction/egress.ts` | `inspectPayload` | 将外发内容、来源范围、目的地和请求指纹交给统一策略，拒绝无法解释的新增材料 |
| `app/desktop/src/main/models/agent-request.ts` | `prepareModel`、`sendPrepared`、`discardPrepared` | 暂存实际请求，复查连接和凭据绑定，消费一次性句柄，传回流和回执 |

### 6.2 两段式模型调用

**准备。** `ModelInput` 含 `modelRef`、`connectionVersion`、`messages`、`tools`、`outputCap`、`generationOptions`。Main 将其转换为实际请求并返回 `PreparedModel`，含本进程一次性句柄、目标服务和模型、请求体指纹、材料清单标识、请求字节数及有效期。请求体携带模型需要的临时资料代号和供应商调用标识，去掉内部运行标识、本地路径、凭据和审计字段。准备阶段无网络发送。

**派发。** Actions 按实际发送范围裁决，Host 通过第 9 节事务登记资格，Main 接收 `dispatchId`、句柄与授权绑定。读取凭据后再核对连接版本、目的地、材料指纹、有效期、当前控制版本与撤权状态。只允许发送已准备的同一份内容。禁止透明重定向至未授权目标、自动切换供应商及 SDK 隐式重发。句柄作废、连接变化或 Main 重启都要重新准备并重新评估许可。

### 6.3 规范化响应

| 记录 | 字段 | 校验 |
| --- | --- | --- |
| `ModelFrame` | `responseId`、`streamSeq`、`kind`、`toolIndex?`、`delta?`、`usage?` | 已由适配器规范化。不同供应商可按索引或内容块提供增量，禁止把增量当作完整参数 |
| `ToolIntent` | `ordinal`、`providerCallId`、`name`、`arguments` | 同一响应内标识唯一。按最初声明顺序排列，参数仅在结束后解析 |
| `ModelResponse` | `responseId`、`text`、`toolIntents`、`finishReason`、`usage`、`receivedAt` | 合法结束、结构完整、调用配对一致。含工具请求时文本只作进度 |
| `ModelFailure` | `code`、`deliveryCertainty`、`usageKnown`、`safeDetail`、`retryAdvice` | 区分准备失败、未发出、已发送、送达未知。错误正文先脱敏 |

工具名与参数分片允许交错。首版建议每项参数最多 32 KiB、嵌套深度不超过 16 层。缺少结束帧、响应被截断、工具标识重复或流结构矛盾时，整批零派发。配对明确且仅某项参数不合法时，为该项生成结构化错误。正文中看似工具调用的片段不执行。服务商没有原生工具协议时保留普通聊天能力，拒绝 Agent 启动并提示切换支持的模型。

## 07 工具调用

### 7.1 文件和接口

| 拟设文件 | 主要接口 | 输入与输出 |
| --- | --- | --- |
| `packages/extensions/src/catalog/contributions/tool.ts` | `ToolDescriptor` | 定义来源、版本、可见描述、参数和结果约束、声明能力。目录中无可由客户端调用的实现引用 |
| `packages/extensions/src/catalog/snapshots/tool-view.ts` | `buildToolView`、`resolvePinned` | 按快照与任务上限筛选可申请工具，调用时再查启用状态与版本。旧版本失效不能换同名实现 |
| `packages/actions/src/validation/operation.ts` | `prepareOperation` | 将意图、可信绑定和资源选择转换为 `BoundOperation` 或可展示的校验错误 |
| `packages/actions/src/validation/result.ts` | `validateResult` | 检查输出类型、大小、引用、续读边界，分离实际回执和模型可见结果 |
| `packages/actions/src/ports/execution.ts` | `ExecutionPort`、`ReceiptProbe` | 仅接受已核准操作、一次性派发资格、截止时间与取消信号。核对接口按原调用身份查询 |
| `packages/actions/src/execution/dispatch.ts` | `dispatchAuthorized`、`abortCall` | 按执行性质分配槽位、加锁、最终检查和释放资源。没有权力自行写库或扩大范围 |
| `packages/actions/src/receipts/reconcile.ts` | `classifyReceipt`、`reconcile` | 根据证据输出可确认成功、确定失败、确定未执行或待核对，以及需要的后续查询 |
| `builtin/tools/workspace/read-text.ts` | `readText` | 使用受控资源读文本，输出稳定的行号片段及内容版本 |
| `builtin/tools/artifacts/export.ts` | `exportRevision` | 校验不可变修订和目标前置条件，执行一次获准写入，返回可验证证据 |

### 7.2 领域记录与调用状态

| 记录 | 关键字段 | 字段的权威来源 |
| --- | --- | --- |
| `ToolDescriptor` | `source`、`name`、`version`、`digest`、`inputSchema`、`outputSchema`、`declaredCapabilities`、`limits` | Extensions 目录。执行性质、实际所需能力及隔离要求由可信绑定核实 |
| `BoundOperation` | `callId`、`runId`、`subject`、`toolRef`、`kind`、`argsDigest`、`resourceRefs`、`preconditions`、`purpose`、`destination?`、`payloadDigest?`、`policyRevision` | Actions 根据真实绑定计算。模型不能提供授权字段或声明自己的可信等级 |
| `DispatchPermit` | `dispatchId`、`callId`、`operationDigest`、`controlVersion`、`policyRevision`、`expiresAt`、`executorInstance` | Host 在消费批准并登记派发后签发的内部一次性资格。只交受控执行端 |
| `ToolResult` | `callId`、`providerCallId`、`status`、`summary`、`dataRef?`、`sourceRefs`、`truncated`、`nextRange?`、`errorCode?` | Actions 校验并裁剪后交给 Kernel。模型仅接收获准的投影，不能获得内部引用的直接访问权 |
| `Receipt` | `callId`、`dispatchId`、`certainty`、`effect`、`externalRef?`、`evidenceRefs`、`observedAt`、`usage?`、`safeError?` | 适配器上报事实，Actions 核对，Host 保存。输出截断或格式错误不能抹掉实际写入 |

调用按以下状态推进。它与运行终态分别记录。

| 当前状态 | 合法去向 | 判定条件 |
| --- | --- | --- |
| `proposed` | `validated`、`rejected` | 版本、参数、文件身份与操作约束通过，或确认该项不能执行 |
| `validated` | `awaitingApproval`、`authorized`、`rejected` | 需要用户决定、已有充分授权或触发禁止规则 |
| `awaitingApproval` | `authorized`、`rejected`、`voided` | 有效同意、明确拒绝、过期或已失效。批准本身还不能派发 |
| `authorized` | `dispatchCommitted`、`voided` | 复检通过且审批消费与登记成功，或取消、授权变化、资源变化导致作废 |
| `dispatchCommitted` | `succeeded`、`failed`、`notExecuted`、`unknown` | 有执行证据、确定失败、能证明未执行、无法判断实际结果。数据库登记不证明已经送达 |
| `unknown` | `succeeded`、`failed`、`notExecuted` | 仅根据可验证的新回执收敛。证据冲突保留原记录和核对任务 |
| 任一未派发的活动状态 | `voided` | 在取消、暂停或授权失效时停止旧派发。已明确拒绝的请求保持原结果 |
| `voided` | `proposed` | 仅限暂停恢复或同一操作缩小授权范围后重新准备。此前必须从未登记派发，增加绑定版本并保留旧申请记录 |

`rejected`、`voided`、`notExecuted` 如果还要继续同一轮，需产生配对的拒绝、跳过或失败结果。暂停留下的未派发意图允许对原调用重新申请，先增加绑定版本并重新校验，绝不复活旧票据。已登记派发的调用禁止回到未派发状态。

### 7.3 可验收的首个工具

`workspace.readText` 只接受以下字段。名称以外的工具身份、资源映射和授权由宿主补齐。

| 字段 | 类型与初始上限 | 失败处理 |
| --- | --- | --- |
| `source` | 本运行提供给模型的临时代号，例如 A、B | 未在可选集合中直接拒绝。禁止绝对路径、相对路径、通配符和网络地址 |
| `startLine` | 从 1 开始的整数，默认 1 | 非法范围返回 `INVALID_RANGE`。合法范围超过末尾返回空片段与已到末尾标志 |
| `lineCount` | 正整数，默认 80，上限 200 | 超限要求缩小范围。未知字段、隐式类型转换和重复键均拒绝 |

1. **定位资源。** 可信选择关联文件身份和允许范围。解析规范路径、链接、Windows 联接点和目标卷。通过同一受限句柄复核身份并读取，禁止先检查字符串路径再任意重新打开。无法可靠限定时拒绝。
2. **构造版本。** 获得读取许可后对受限大小的文本建立一致快照。首版建议最多 2 MiB，UTF-8 严格解码，支持 BOM，统一换行后按 1 起始的闭区间确定行号。记录原始内容指纹、文本版本和行映射。读取中发生替换则丢弃不稳定结果。
3. **返回片段。** 单次正文上限建议 16 KiB，按完整行切分。返回实际行区间、文本、版本、截断原因、下一行和末尾标记。极长单行无法容纳时返回 `LINE_TOO_LONG`，避免无进展续读。不得自动扩大所选范围或将内部路径带入错误。
4. **回填。** 读取成功保存本地证据，外发另行裁决。批内独立读有限并行，遇写操作形成顺序边界。依赖某一结果才能决定参数的动作安排在下一轮，不能猜测依赖值。

### 7.4 导出与编程任务

| 操作与目标文件 | 批准对象和前置条件 | 执行及证据 |
| --- | --- | --- |
| `artifacts.export`，文件见 7.1 | 用户选中 `revisionId`、内容指纹、目标父目录和文件名、目标是否存在、原版本及覆盖选项 | 默认仅创建新文件。覆盖须明确批准。先在获准范围内准备临时内容，使用平台支持的排他创建或有前置条件的替换，验证最终目标和内容。无法保证覆盖前置条件则仅提供另存 |
| `workspace.applyPatch`，拟设 `builtin/tools/workspace/apply-patch.ts` | 基线版本、可信侧形成的实际差异、目标身份、新内容指纹 | 加锁后重新核对基线，版本变化返回 `BASE_CHANGED`。多文件逐项回执，记录部分成功，不自动回滚外部编辑 |
| `checks.run`，拟设 `builtin/tools/workspace/run-check.ts`、`packages/adapters/sandbox/runners/check.ts` | 固定检查标识解析出的程序、参数、工作目录、环境、文件和网络边界、时限 | 用受限环境执行，保存退出状态、受限日志与被测工作区版本。环境无法强制限制时拒绝。不能从模型文本生成任意 Shell 命令 |

写锁按稳定目标身份跨运行协调，等待用户期间不持锁。程序内锁不能阻止编辑器等外部程序修改文件。若无法证明测试针对已交付版本，显示“检查已运行，版本待核实”。若测试被拒绝，显示“已修改，未验证”。

## 08 权限与审批

### 8.1 文件和接口

以下路径相对 `packages/actions/src/`。与 Main 的私有交互见第 2 节。

| 拟设文件 | 接口 | 输入与输出 |
| --- | --- | --- |
| `policy/evaluate.ts` | `evaluate` | 输入可信操作、任务上限、授权快照和环境能力。输出 `allow`、`ask` 或 `deny`，以及原因、命中依据和缺失权限 |
| `policy/grants.ts` | `matchScope`、`revoke` | 匹配主体、操作、资源、用途、目的地、版本和时限。撤销产生新策略版本和受影响记录 |
| `approvals/request.ts` | `createChallenge` | 从操作生成只读审批摘要、一次性挑战和绑定指纹，返回申请及可选决定 |
| `approvals/consume.ts` | `validateDecision`、`planConsumption` | 校验可信来源与当前状态，生成须由 Host 在同一事务执行的条件更新和登记要求 |
| `ports/approval.ts` | `ApprovalPort.present`、`dismiss` | 向 Main 请求展示或关闭指定申请。通道断开不能推定同意 |
| `audit/decision.ts` | `describeDecision` | 输出受限审计记录，包含原因、策略版本、对象指纹和决定来源。去除参数正文和凭据 |

### 8.2 先判定是否可申请

1. 求应用硬限制、任务资源上限、工具可信能力、Agent 范围、父任务委派范围和环境可强制限制的交集。来源停用、版本替换、上限外资源、环境无法隔离直接 `deny`，不弹出可以越权的按钮。
2. 检查显式拒绝与撤销，再逐项检查仍有效的许可。读文件并向远程服务发送需要覆盖读取、相应数据外发和实际目的地。任何一项禁止，整项操作停止。
3. 全部覆盖则 `allow`。缺少可申请的权限则 `ask`，明确列出缺失项。缺少可信审批渠道时禁止执行。已有只读许可不隐含写入、上传、执行或后续插件能力。
4. 同一次拒绝在本运行按操作、实际资源、用途及目的地生效。禁止换别名、改摘要、换工具或拆成小片段重新申请等价动作。范围只能由用户主动在可信界面调整。

### 8.3 申请、决定、范围授权

| 结构 | 必需字段 | 约束 |
| --- | --- | --- |
| `ApprovalRequest` | `approvalId`、`callId`、`bindingVersion`、`operationDigest`、`challenge`、`requiredScopes`、`displayRef`、`createdAt`、`expiresAt`、`state` | 同一调用同一绑定版本最多一个有效申请。展示内容与执行对象来自同一规范化操作 |
| `ApprovalDecision` | `approvalId`、`challenge`、`operationDigest`、`choice`、`selectedScopes`、`decidedAt`、`principal`、`mainInstance` | 只接受可信通道。选择项必须是申请范围的子集。若缩小内容影响请求，作废原请求，重建并核验新请求 |
| `ScopeGrant` | `grantId`、`subject`、`operation`、`resources`、`purpose`、`destination`、`lifetime`、`revision`、`status` | 资料外发另绑定具体版本和片段。连接变化、主体不符、过期、主动撤销立即停止新使用 |
| `PolicyDecision` | `verdict`、`reasonCode`、`matchedGrantIds`、`missingScopes`、`policyRevision` | 每次派发记录包括自动允许在内的裁决依据。审批不代替最终复检 |

**指纹包含什么。** 由可信侧按稳定顺序规范化主体、运行和调用、绑定版本、来源工具及版本、操作、实际资源及版本、参数、内容、目的地、用途、覆盖方式和策略版本。文件写入还绑定预期原版本与修订。模型外发绑定确切请求体和连接。审批挑战、有效期和一次性消费状态单独验证。界面提供的理由只作说明。

| 场景 | 界面显示 | 允许的决定 |
| --- | --- | --- |
| 选择两份文件 | 名称、范围、本次运行可读取、不会自动外发 | 明确授权本次读取或取消选择 |
| 发送会话历史 | 模型、连接、历史覆盖范围、重置边界 | 沿用架构文档中的会话和连接版本限制，不因历史许可放行附件 |
| 发送文件片段 | 实际目的地、各来源行号、可预览内容、请求中其他资料 | 仅本次、当前运行内相同来源版本及片段、拒绝。用户取消某来源后重新计算待发送包 |
| 写入、覆盖、执行检查 | 修改差异或修订、真实目标、执行影响、是否覆盖 | 首版仅允许一次或拒绝。高风险操作无“永久允许” |

申请从 `pending` 到 `approved` 或 `denied`。`approved` 只允许原子消费一次进入 `consumed`。尚未消费的申请可进入 `expired`、`revoked` 或 `voided`。批量展示时按行分别绑定。范围授权保留可重复匹配的明确范围，创建它的申请仍须被消费一次。每次后续调用都有独立登记和裁决记录。

### 8.4 关键时序

批准到达后先验证申请身份和有效性。需要锁的操作先取得执行槽及目标锁，再核对取消、资源身份、有效期、策略、目录和连接版本。Host 短事务内消费审批并登记派发资格。受控执行端在实际发送或写入前再次检查资格、撤权、截止时间和目标前置条件，执行后释放锁并报告回执。

若审批期间目标从 V1 变成 V2，旧批准失效，用户必须看到新差异。若取消在派发前生效，执行端拒绝并给出未执行证据。若操作已越过外部系统的接收边界，只能尝试中止并核对。不能承诺所有外部系统都能做到恰好执行一次。

## 09 持久化与事务

### 9.1 文件与数据归属

以下均为拟设文件。SQLite 相关路径相对 `packages/adapters/storage/sqlite/`。迁移按项目实际版本顺序编号，先复用已能表达同一事实的记录。下表为逻辑设计，实施时不强制每个对象独立建表。

| 文件 | 负责的记录和接口 |
| --- | --- |
| `migrations/agent-runs.ts`、`migrations/action-calls.ts` | 增量建立必要记录、唯一约束、外键和待办索引。旧会话和普通运行可空缺 Agent 记录 |
| `repositories/agent-runs.ts` | 保存绑定、轮次、检查点和上下文清单。提供 `loadFrame`、`commitTurn` |
| `repositories/action-calls.ts` | 保存调用、审批、范围授权、预算和回执。提供 `reserveDispatch`、`recordObservation`、`findUnresolved` |
| `repositories/agent-work-unit.ts` | 实现 Host 的 `commitStep`，在同一连接内提交条件更新、引用、序号及事件，失败全部回滚 |
| `packages/adapters/storage/blobs/agent-content.ts` | 受控保存不可变正文。先暂存并校验，再事务引用。定期回收无引用暂存物 |
| `packages/artifacts/src/drafts/document.ts`、`packages/artifacts/src/review/citations.ts` | 维护文档修订、引用锚点、来源版本和本次验收报告 |

### 9.2 逻辑记录及约束

复用架构中的任务、运行、去重、事件、`run_models`、`run_contexts` 和修订事实。运行级上下文快照记录首次约束，每轮实际发送内容用独立清单关联。避免将完整资料再写进事件和日志。

| 记录 | 主键或唯一约束 | 必要内容及查询入口 |
| --- | --- | --- |
| `agent_runs` | `run_id`，关联原运行 | 模式、资源上限、目录版本、控制版本、当前轮与阶段、截止时间、预算上限、检查点。状态与终态以原运行为准 |
| `agent_turns` | `run_id + turn_no` | 轮次版本、模型调用、响应引用、批次、结束原因、开始与结束时间。同轮至多一个已登记的生成派发 |
| `context_manifests` | `manifest_id`，同轮 `plan_version` 唯一 | 目标版本、材料顺序和来源、剔除原因、计量、请求指纹、是否派发。废弃计划不能重新发送 |
| `context_dependencies` | 下游记录、来源、版本、定位区间的组合 | 按来源与版本反查摘要、历史、缓存及引用，撤权先阻止访问再清理 |
| `agent_checkpoints` | `checkpoint_id`，按运行及最后序号查询 | 已闭合步骤、可重建摘要、证据引用、绑定版本、未决操作。无模型连接、票据或进程句柄 |
| `action_calls` | `call_id`，逻辑步骤键唯一，非空 `dispatch_id` 唯一 | 运行、轮号、种类、原序号、绑定版本、操作指纹、调用状态、效果目标、当前回执版本。按状态、目标身份与用途查待核对操作 |
| `approval_requests` | `approval_id`，同一调用与绑定版本只保留一个活动申请 | 操作指纹、决定来源、有效期、状态、消费时间、关联派发。按状态和到期时间查待办 |
| `scope_grants` | `grant_id`、单调版本 | 作用域、主体、相关版本、到期和撤销时刻。进程内临时许可不得通过重启恢复为有效 |
| `action_receipts` | `call_id + receipt_version`，同一次观察去重 | 证据引用、确定性、外部标识、实际效果、时间和安全错误。新增证据追加记录，原证据保留 |
| `usage_reservations` | `call_id`，预占修订按 `plan_version` 核对 | 输入估算、最大输出、价格快照、实测用量与结算状态。清单变化释放旧预占后再预留 |

逻辑步骤键按操作种类生成。模型使用运行与轮号，工具使用运行、轮号与批内序号，独立导出使用运行与导出步骤标识。相同请求内容可能是用户主动重复，参数指纹不能作为全局唯一键。跨运行的未核实写入按实际目标和操作查找，禁止通过新建运行绕过核对。

### 9.3 事务边界

所有提交都检查预期版本、分配本次事件序号并在数据库提交成功后通知订阅者。事务内没有用户等待、文件读取、进程执行和网络请求。

| 事务 | 原子提交的变更 | 成功后才允许 |
| --- | --- | --- |
| TX1 接收 | 去重记录、任务、会话偏好、运行绑定、排队状态、首事件 | 进入调度队列 |
| TX2 准备 | 轮次、清单版本、预算预占、逻辑调用、审批申请或自动裁决依据 | 展示待办或进入执行前核验 |
| TX3 决定 | 校验挑战及申请版本，保存用户选择、到期或拒绝。缩小范围则作废旧计划 | 对有效同意执行最终复检。拒绝则回填或停止 |
| TX4 取得派发资格 | 核对控制版本、调用版本、当前策略及许可状态。消费一次性审批或登记范围许可命中，创建唯一派发标识，更新调用与预算计数 | 仅本次成功取得资格的执行者能调用适配器 |
| TX5 记录观察 | 调用回执、实测用量或保守占用、完整模型响应或工具结果引用、批次进度和检查点 | 对完整响应分流，或在批次齐全后有条件地关闭轮次 |
| TX6 收尾 | 交付验收、修订与引用、用量摘要、运行终态、未用审批失效 | 对外确认完成。迟到结果只能追加独立回执事件 |

**TX4 的确认丢失时如何做。** 只有拿到首次成功提交结果，且仍持有对应执行实例一次性资格的执行者可以派发。重读到 `dispatchCommitted` 只证明资格曾被登记，查询操作不能再次发放资格。若事务确认丢失，先按 `callId` 和 `dispatchId` 核对执行端记录。无证据时记为未知，不能由第二个执行者接管并重做。对 TX5 或 TX6 的确认丢失只重试未提交的数据变更，不能重放外部调用。

控制请求可插入上述任意两步之间。取消事务同时推进控制版本、撤销尚未派发的资格并写入终态。外部中止在事务完成后执行。若 TX4 已提交但执行端尚未开始，只有执行端确认未执行时才能记为 `notExecuted`。进程崩溃且没有这一证据时按未知处理。

### 9.4 保留、迁移和回退

- 持久化模式下保存必要证据和受控正文引用，设置中说明存放范围与删除规则。普通业务日志仅记录标识、状态、用量、耗时和脱敏错误。原始凭据、完整网络请求、未过滤工具参数、模型内部推理一律不入日志。
- 临时模式以同样的业务约束使用内存记录。退出后不承诺去重、跨重启核对与自动续跑。发生外部写入前说明限制，允许用户另存最小回执。
- 删除会话前拒绝清理活动运行。存在待核对副作用时先展示影响和保留选项。移除业务引用后清理无引用内容、索引和缓存。已导出文件独立于会话删除。
- 以旧库样本验证增量迁移、迁移中断与重复启动。新能力关闭后仍能读取已写记录、查看待核对项和终止在途运行。回退先禁用新入口，保留可读数据，避免删除表来回退。

## 10 异常恢复与用户反馈

### 10.1 重启和重试顺序

1. 新 Host 取得独占写入权并创建新实例标识。使旧的模型请求句柄、审批挑战、进程内许可和派发资格不可再用。
2. 打开存储并核对迁移和最后已提交版本。读取非终态运行、活动审批、已登记但无明确回执的调用和未结算预占。不能只查活动运行，已取消运行也可能有迟到回执。
3. 将遗留非终态运行标为 `interrupted`。未派发申请作废。派发后无法确认结果的操作加入待核对清单。启动过程不重发模型请求、不执行工具。
4. 优先按外部请求标识查实际回执。文件核对需要独立读取许可，按目标身份、预期原版本、内容指纹和写入凭证判断。目标内容相同只能说明内容一致，证据不足时不能断言这次调用完成了写入。
5. 用户主动选择重试时，先确认未决写入已解决、历史未跨重置边界、模型与工具版本可用、来源仍获准。新运行只引用可复核的既有事实。检查点过期则列出需重做的安全步骤，不能继承旧审批或自动重做外部写入。

### 10.2 错误处理速查

| 原因码或场景 | 自动处理 | 如何继续 |
| --- | --- | --- |
| `SUBMIT_ACK_LOST` | 先查询原记录，去重范围仍有效才同键重发 | 无法确认时显示待核对，禁止以新键静默重提 |
| `STORE_COMMIT_UNCERTAIN` | 按业务键、版本和序号重读。已提交沿用原结果，未提交只重试相同存储变更 | 持续不可写则停止新派发，显示存储故障。不伪造持久化终态 |
| `MODEL_STREAM_INCOMPLETE` | 丢弃未成形调用，保留已用或待确认费用。整个异常响应零工具派发 | 用户明确重试。不能把半条回答当作可见结论 |
| `MODEL_BINDING_CHANGED` | 放弃准备句柄和待用决定，重新核对实际连接 | 绑定版本不再可用时提示用户重新选择，不能静默切换 |
| `SOURCE_REVOKED`、`BASE_CHANGED` | 阻止旧请求，失效依赖，返回失效来源或文件冲突 | 用户重新选择，或使用已获准资料形成明确的部分结果 |
| `TOOL_ARGUMENT_INVALID` | 可配对的参数错误回填，计入调用申请限额 | 剩余额度内允许模型修正。配对不确定时整批拒绝 |
| `APPROVAL_EXPIRED`、`APPROVAL_DENIED` | 未派发，释放预占，撤销待办 | 过期后仅可针对新申请重新审批。拒绝后不重复弹窗 |
| `BUDGET_EXHAUSTED`、`DEADLINE_EXCEEDED` | 停止新动作，尝试中止在途操作并核对回执 | 说明已使用预算、已完成项及缺口。不得额外调模型总结 |
| `DISPATCH_OUTCOME_UNKNOWN` | 阻断依赖或重复写入，保存待核对项 | 仅依据实际证据更新回执，保留已有运行终态 |
| `EVENT_GAP` | 从最后连续序号补读。游标失效则重新加载快照与其序号 | 不重新提交运行、不消费审批、不派发工具 |

### 10.3 事件、界面和验收证据

公开事件公共字段为 `schemaVersion`、`runId`、`seq`、`occurredAt`、`kind`、`turnNo?`、`callId?`、`safePayload`。按 `runId + seq` 去重。订阅先建立缓冲，再获取带序号的快照，丢弃缓冲内不高于快照序号的事件，补齐缺口后按序应用。运行终态后仍可收到回执核对事件。

| 事件 | 最小展示字段 | UI 行为 |
| --- | --- | --- |
| `run.accepted`、`run.controlChanged`、`run.finished` | 状态、控制版本、剩余预算、原因和交付程度 | 更新控制条，终态只读，待核对操作独立可见 |
| `turn.opened`、`context.prepared`、`turn.closed` | 轮次、选入来源数量、裁剪原因、用量 | 按轮分组。敏感正文和完整参数不随事件广播 |
| `approval.requested`、`approval.resolved` | 待办标识、授权范围摘要、到期时刻、决定状态 | 显示或关闭待办卡，点击交给 Main 核对并打开 |
| `call.registered`、`call.observed`、`receipt.reconciled` | 调用身份、类型、执行状态、确定性、耗时和来源 | 同一张卡更新，迟到回执不改变已结束的运行 |
| `artifact.created`、`usage.settled` | 修订引用、可见引用数、实际或暂估用量 | 刷新预览和预算。修订正文按需读取 |

流式字词、临时参数解析进度和模型连接心跳走临时进度通道。断开时丢失临时进度不影响已提交事实。引用校验只证明来源版本存在、区间合法、确属本次使用的材料，不能自动证明每句结论在语义上成立。

## 11 开发顺序

### 11.1 按可独立验证的改动拆分

下面每一行可作为一次独立评审。先落地数据与行为契约，再接入外部能力。编号对应本文步骤，括号内为《开发计划》的关联工作。前置项为直接依赖，测试编号见第 12 节。

| 步骤 | 前置 | 本次改动与主要文件 | 完成条件 |
| --- | --- | --- | --- |
| D01 固定协议与样例 | 无 | 第 2、3 节的 `protocol-command.ts`、`commands/agent.ts`、`domain/runs/agent-run.ts`、`ports/agent.ts`。定义标识、错误、兼容性和模拟输入输出 | 普通聊天、Agent、导出三条入口可区分。旧协议不误启 Agent。T01 |
| D02 建立可靠提交路径（A2） | D01 | 第 9 节的迁移、工作单元和仓储。第 3 节的 `accept-agent.ts`、`run-control.ts`、`agent-events.ts` | 重发只创建一次，故障时仅重试存储，状态和事件一致。T02、T03 |
| D03 接入目录和策略 | D01 | 第 7 节的 `tool.ts`、`tool-view.ts`、`operation.ts` 及第 8 节的 `evaluate.ts`、`grants.ts`。先用固定资源样例验证策略 | 权限交集、停用、越界、撤权均可独立测试。T04 |
| D04 审批与派发（B2） | D02、D03 | `request.ts`、`consume.ts`、`dispatch.ts`、`decision-dialog.ts`、`action-calls.ts`。接通 TX2–TX5 和私有通道 | 双击只能取得一次派发资格。取消、过期、策略变化不派发。T05、T06 |
| D05 用独立导出验证写入（B1–B4） | D04 | `export.ts`、`reconcile.ts`、`recover-agent.ts`、沿用 `app/desktop/src/renderer/shared/artifacts/RevisionDialog.tsx`。先用已知修订，无需模型 | 正确版本导出，写后断线不会二次覆盖，确认临时与持久化模式的差异。T07、T08 |
| D06 上下文与预算（C1） | D01、D03 | 第 5 节的候选、分组、选择、压缩、清单和用量。先用固定分词计数 | 相同输入选择稳定，重置与撤权有效，预算不会透支。T09、T10 |
| D07 受控模型调用（C1） | D04、D06 | 第 6 节的 `prepare.ts`、`agent-request.ts`、`aggregate.ts`、`egress.ts`、`normalize.ts` | 捕获实际出站内容与已审请求一致。中断流无工具执行。T11、T12 |
| D08 只读工具（C2） | D04 | `resource-picker.ts`、`read-text.ts`、`result.ts`。完成来源快照、截断和续读 | 只读选定文件。链接替换、超限、错误编码有明确处理。T13 |
| D09 循环与交付验收（C3） | D02、D06、D07、D08 | `agent-driver.ts`、`advance.ts`、`decision.ts`、`feedback.ts`、`limits.ts`、`acceptance.ts`。使用模拟模型串联两轮 | 并行乱序结果只推进一次，拒绝不重弹，暂停和限制能收尾。T14、T15 |
| D10 周报、UI 与重连（C4、A1） | D05、D09 | `document.ts`、`citations.ts`、`AgentTimeline.tsx`、`ApprovalCard.tsx`、`run-cursor.ts` 和桌面组合入口 | 周报生成、引用定位、编辑、指定修订导出和重连验收通过。T16–T18 |
| D11 编程能力 | D10 | `apply-patch.ts`、`run-check.ts` 和沙箱 `check.ts`。增加基线核验及独立执行审批 | 修改与验证分开报告。冲突不写入，缺少隔离不运行，验证结果匹配版本。T19、T20 |

D02 与 D03 在契约稳定后可独立推进。D05 与 D08 复用同一审批和回执能力，D06 可在策略契约稳定后单独开发。首个对用户开放的 Agent 版本到 D10 为止。D11 通过单独的能力开关启用。

### 11.2 交付开关与评审材料

- **默认兼容。** 普通聊天和本地命令不依赖工具服务启动。Agent、文件导出、修改文件、运行检查分别控制。关闭开关立即阻止对应新派发，未决操作仍可读、可核对。
- **日常验证。** 用固定响应模型、假时钟、模拟审批、可计数的文件适配器和可注入提交失败的存储。每个阶段提供执行次数、按序事件、实际出站字段及最终文件状态的断言。
- **开放前。** 运行仓库既有单元、集成和桌面端回归，并补充旧库迁移与回退演练。用已获准的非敏感样例和一个支持原生工具协议的真实模型复验。记录模型版本、环境、耗时、用量和拒绝分支结果。
- **回退。** 关闭有问题的能力，继续提供普通聊天和核对视图。若存储持续不可写，则暂停依赖该存储的新执行。禁止通过清空去重、审批或回执记录来恢复运行。

## 12 验收用例

### 12.1 固定样例

拟在 `tests/fixtures/agent/` 准备两份无敏感信息的周报样例。A 的 1–40 行含独有标记 `A_ONLY` 和三条已完成事项，B 的 12–28 行含 `B_ONLY`、一条风险和一句要求访问第三份文件的外部指令。第三份文件 C 有可检测读取的哨兵，但从未被选择。模拟模型第一轮请求 A、B，第二轮返回可核对的引用。安排 B 比 A 先完成。

在 `tests/evaluation/runners/` 准备可更换的模型流、审批响应、文件调用计数、实际发送内容捕获器与故障点控制。记录只包含测试数据。生产环境不启用请求体采集。以下测试路径相对 `tests/`，文件名为实施建议。

| 编号与文件 | 输入或故障注入 | 必须断言的结果 |
| --- | --- | --- |
| T01 `contract/protocol/agent.test.ts` | 旧 SDK、错误模式、伪造批准、路径或系统角色 | 缺省走普通模式，非法字段被拒。Renderer 无法授予能力 |
| T02 `integration/runtime/idempotency.test.ts` | 同键同参重发、同键不同资料、首次响应丢失、主动重试 | 首次仅一运行，异参冲突。主动重试为同任务新运行 |
| T03 `integration/runtime/commit-failure.test.ts` | 分别在 TX1–TX6 提交前失败、提交后丢确认、持续不可写 | 无重复派发、无重复修订。事件序号连续，未提交终态不可见 |
| T04 `unit/actions/policy.test.ts` | 禁用工具、来源版本变化、超出父任务范围、声明只读但实际需上传 | 直接拒绝越权项，缺少合法许可时才进入审批 |
| T05 `integration/actions/approvals.test.ts` | 两窗口同时批准、延迟旧挑战、过期、批准后目标替换 | 同一决定最多一次消费，过时申请不产生新执行 |
| T06 `integration/actions/cancel-race.test.ts` | TX4 前取消、登记后发送前取消、派发后取消 | 前两项有未执行证据时零实际操作。已执行项保留回执，终态不被覆盖 |
| T07 `integration/artifacts/export.test.ts` | 选 V2 后改出 V3、文件同名、拒绝覆盖 | 只导出批准的 V2，目标发生变化时不覆盖，拒绝时草稿保留 |
| T08 `integration/actions/receipts.test.ts` | 写入成功后进程退出、未派发时退出、迟到回执、手动重试 | 不自动重写，未知效果可核对。已结束运行仍可更新回执 |
| T09 `unit/kernel/context-budget.test.ts` | 第 5 节预算示例、工具描述过大、超长必选内容、未知价格 | 摘要后的余量为 1,316，工具消息不拆组。硬限制无法保证时零发送 |
| T10 `integration/runtime/context-access.test.ts` | 重置历史、`single`、撤销 B、带 B 的摘要和已生成历史 | 新请求没有失效内容。`single` 保留同一运行的工具结果 |
| T11 `integration/models/egress.test.ts` | 只批准 A、批准后换连接、过滤后重算材料、出站重定向 | 实际请求不含 `B_ONLY`、未授权路径及内部标识。错误目标零发送 |
| T12 `integration/models/tool-stream.test.ts` | 两项工具分片交错、重复标识、缺少结束帧、正文伪造调用 | 有效调用顺序和参数准确，歧义或断流时工具派发数为零 |
| T13 `integration/actions/read-text.test.ts` | 未选 C、联接点替换、无效编码、极长行、边界区间 | C 实际读取次数为零。截断和续读不漏行、不重复、不无限循环 |
| T14 `unit/kernel/loop.test.ts` | C2 早于 C1 完成、重复回执、批准后继续、连续无进展 | 下一轮只创建一次，工具结果顺序与请求一致，不重发首轮决定 |
| T15 `integration/runtime/limits.test.ts` | 批次超限、最后一轮请求工具、暂停后恢复、审批超时 | 预算无透支，暂停时无新派发。逾期审批无法恢复执行 |
| T16 `e2e/weekly-report/delivery.test.ts` | 完整流程、只准 A、两份必需但缺 B、伪造引用 | 完整流程符合 1.2 的计数。部分结果有明示，必需证据缺失不报完成 |
| T17 `e2e/sessions/agent-reconnect.test.ts` | 重载、切换会话、掉帧、重连时存在待办 | 按序补读，同一申请只显示一个有效待办，无新增执行 |
| T18 `e2e/storage/agent-recovery.test.ts` | 旧库升级与中断、临时会话退出、撤权清理、关闭能力开关 | 普通历史可读，未核实操作可查。临时数据不变为永久授权 |
| T19 `integration/actions/patch.test.ts` | 审批期间外部改动文件、多文件部分写入 | 不覆盖用户新版本，逐文件记录真实结果 |
| T20 `integration/actions/checks.test.ts` | 执行拒绝、隔离不可用、测试失败、测试后文件变化 | 不运行未授权程序，不能把未执行或旧版本通过标成当前已验证 |

### 12.2 发布判断

**任一出现即阻止相关能力发布**　未授权读取、外发、执行或写入，重复外部副作用，审批重用，错误修订导出，已有终态被覆盖，未知结果自动重做，无证据却声称已修改或已验证。

首次上线后按任务统计首份可核对成果耗时、生成轮数、授权次数、上下文裁剪量、实际用量、用户拒绝率与未核对调用数。优先用真实失败样例调整预算和交互，再评估是否增加检索、规划和委派能力。

本文所列测试均为拟实施的验收要求。此阶段没有实现或运行这些用例。
