# Faber

Faber 是一个基于 Electron、Vite、TypeScript、React、Ant Design 和 Zod 的桌面 Agent 项目。从聊天开始工作，通过项目组织对话与草稿，或把本地命令设为定时任务。

项目进展见 [功能实现核查](./Faber-Implementation.md)、[前端设计与重构记录](./Faber-Frontend.md) 和 [下一步开发计划](./Faber-Development-Plan.md)。

## 本地开发

使用 Node.js 22.13 或更高版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

首次运行需要下载 Electron。若在 Windows 上访问 GitHub Releases 超时，可以在当前 PowerShell 会话中先执行以下命令，再运行 `npm run dev`。

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
node node_modules/electron/install.js
```

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务和 Electron 桌面窗口 |
| `npm run check:frontend` | 用 Biome 检查界面和相关测试的格式、导入顺序、React Hooks 和可访问性规则 |
| `npm run format:frontend` | 在同一范围应用格式化和安全的自动修复 |
| `npm run typecheck` | 对应用、框架、扩展和测试执行 TypeScript 严格检查 |
| `npm test` | 运行单元、契约、集成和内置插件测试 |
| `npm run build` | 类型检查并生成主进程、运行进程、预加载和界面代码到 `out/` |
| `npm start` | 在本机预览已构建的桌面应用 |
| `npm run test:e2e` | 构建并启动真实 Electron 窗口，测试两个 Creator、事件、界面重载和跨进程重启 |

## 试用本地命令

输入 `/` 查看补全，按 Enter 发送，Shift+Enter 换行。点击“本地命令”可以浏览候选项，Esc 收起列表。已有输入时，创建类快捷项自动隐藏，查看命令会保留原文。命令列表由运行进程提供。

| 示例 | 结果 |
| --- | --- |
| `/help` | 列出已注册的用户命令 |
| `/version` | 显示客户端版本 |
| `/skill create 周报助手` | 根据内置元技能模板预览 SKILL.md |
| `/plugin create 周报助手` | 由内置元插件生成不申请权限的 plugin.json 草稿 |

初次启动默认只使用本地命令。设置默认模型后可发送普通文本，斜杠命令和定时任务仍在本机执行。两个 Creator 生成草稿，不安装或启用扩展。

## 使用桌面端

| 入口 | 当前功能 |
| --- | --- |
| 新聊天 | 输入 `/` 使用命令。执行进度、取消、重试、草稿预览与编辑都在消息中 |
| 搜索聊天 | 点击侧栏或按 Ctrl / Cmd + K，按标题、用户输入或运行输出查找，在“已归档”中恢复聊天 |
| 项目与会话 | 点击项目旁的加号创建分组。项目支持新聊天和查看项目文件。聊天菜单可重命名、置顶、移动、归档和删除 |
| 定时任务 | 每天、周一至周五或每周指定一天执行本地命令。支持关联项目、暂停、立即执行与查看记录 |
| 插件与技能 | 分类查看草稿，点击“开始创建”回到聊天。可查看差异、保存新版本或把旧内容恢复为新版本 |
| 设置 | 在“通用”中设置 Enter 发送并查看数据保留模式。在“外观”中调整主题、背景、字体与界面缩放。在“模型”中配置连接、参数和默认模型 |

“项目文件”目前仅包含该项目聊天和定时任务生成的草稿。聊天、项目和插件与技能页共享同一版本历史。保存草稿不会执行内容、验证安装兼容性或修改初次输出。

**定时任务按本机时间运行。** 应用运行期间每 15 秒检查一次，到达指定分钟后每个计划自动提交一次。错过的分钟不会补跑。暂停不会取消已启动的运行，仍可立即执行。当前支持上表中的四条命令，创建类命令需要名称。

## 接入模型

1. 进入“设置 → 模型”，也可点击窗口右上角的模式或模型名称。快速添加支持 OpenAI、Anthropic（Claude）、Google Gemini、DeepSeek、Z.AI（国际和智谱国内）以及自定义连接。同一服务商可以创建多个连接。
2. 核对协议与服务地址，在应用内输入 API Key，点击“测试连接”后保存。测试只访问模型列表接口，不会发送聊天文本，也不能证明具体模型有生成权限。远程地址使用 HTTPS，本机可用 `http://127.0.0.1:端口/v1` 等回环地址。不要在 URL 中放凭据。自定义连接可留空 API Key。
3. “获取模型”会合并新模型，保留原配置。启用需要的条目。服务商不支持列表接口时，使用“添加模型”填写实际模型 ID。点击编辑图标核对模型能力、上下文和输出上限。按协议设置流式、温度、思考强度或预算及高级采样参数。留空的可选参数不发送。模型能力初值按名称推断，请按实际接口核对。
4. 选择“默认对话模型”后回到聊天。首次发送会提示连接目标、模型及数据范围，可拒绝、仅允许一次或记住此连接。可在连接详情中撤销聊天授权。当前仅发送本次输入，历史、项目资料和草稿不会自动发给模型。暂不支持多轮上下文、图像输入或工具调用。

每次运行保留模型标识和连接版本。主动重试可能产生新费用。原模型配置变化时会提示核对后重新发送，停用或删除默认连接会回到本地模式。取消可中断正在接收的请求，无法撤销服务端已经完成的工作。

主进程在 Electron 用户数据目录的 `models.json` 保存连接、授权与参数，在 `credentials/` 保存经系统安全存储加密的凭据。系统安全存储不可用时，请勾选“凭据仅本次运行有效”。临时凭据随应用退出失效。上述设置独立于聊天历史的持久化开关。

## 外观与本机偏好

进入“设置 → 外观”选择跟随系统、浅色或深色。五套内置主题支持单独设置强调色。应用会根据背景调整实际强调色的明暗，以保持文字可读。背景可跟随主题、使用纯色或导入本地 PNG、JPEG 图片，图片支持调节模糊和遮罩。

界面、聊天内容和代码各自设置字体及字号。可以选择常用字体，也可输入已安装的字体名称并按 Enter。清空名称恢复系统字体。窗口支持 80% 到 150% 缩放，按 Ctrl / Cmd + 0 恢复至 100%。

发送偏好与外观自动保存到 Electron 用户数据目录的 `settings.json`，独立于聊天历史。图片上限 12 MB、2400 万像素、单边 8192 px。应用在 `backgrounds/` 保存长边不超过 2560 px 的 PNG 副本。切换到纯色或主题背景时保留该副本，替换、移除图片或恢复默认外观时清理副本，原文件不受影响。恢复默认外观会保留发送偏好。

## 会话与存储

默认使用运行进程中的内存 SQLite。刷新窗口保留数据，退出应用后清空聊天、草稿、项目和定时计划。需要跨重启保留记录时，在 PowerShell 中启动前设置环境变量。

```powershell
$env:FABER_PERSIST_HISTORY = '1'
npm run dev
```

启用后，Electron 用户数据目录下的 `history.sqlite` 会以明文保存输入、输出、事件、草稿修订、项目、会话和计划。旧库打开时自动补建元数据，原有历史按会话恢复，未关联草稿的旧输出保留原文。`history()` 仍返回最近 100 次运行，界面通过会话和草稿索引访问更早的内容。数据库没有自动清理策略。设置为 `0` 并重新启动可回到临时模式，已有数据库会保留。持久化模式下，启动时将未结束的运行标记为中断，用户核对后可手动重试。

删除项目只解除分组。删除定时任务会停止后续触发，将已有记录保留为聊天。删除聊天需要确认，同时删除关联运行、事件和全部草稿版本。正在执行的聊天不能删除。

## 工程结构

五个顶层目录共用 npm 依赖和 TypeScript 配置。[架构评审](./Faber-Architecture.md) 记录重组依据，[目录设计](./Faber-Directory.md#mapping) 列出原 25 个模块的去向和后续规划。

`packages/` 下的 11 个目录按职责组织，公共入口使用 `@faber/<模块名>`。桌面启动层在 [bootstrap](./app/desktop/src/runtime/bootstrap/) 中选择并注入实现。

| 分组 | 模块 |
| --- | --- |
| 核心职责 | `commands` 解析意图、`runtime` 管运行、`extensions` 管能力目录、`actions` 管授权调用、`artifacts` 管草稿修订、`kernel` 处理推理 |
| 可选能力 | `sources` 提供记忆接口，`automation` 提供本地定时规则和工作流定义类型，工作流引擎尚未接入 |
| 通信与实现 | `protocol` 校验传输、`sdk` 负责客户端与事件游标、`adapters` 下的实现独立导入，例如 `@faber/adapters/storage` |

### 仓库布局

| 目录 | 职责 |
| --- | --- |
| `app/desktop/src/` | React 界面、受限预加载桥、主进程和运行进程的桌面适配 |
| `packages/` | 领域模型、宿主、执行内核、协议、能力管理和存储等通用框架 |
| `builtin/` | 用户命令、技能、插件、工具、Agent 和工作流资源 |
| `developer/` | 开发者 SDK 类型及 CLI、模板、示例和文档目录 |
| `tests/` | 单元、契约、集成、端到端测试和评测目录 |

## 从输入到结果

1. 界面通过 [SDK](./packages/sdk/src/client/index.ts) 调用 `describe` 获取可见命令，用 `workspace` 取项目、聊天、计划和草稿摘要，用 `conversation` 加载当前聊天，`search` 检索会话。预加载和主进程验证消息，主进程核对窗口和请求来源。
2. [RuntimeHost](./packages/runtime/src/host/index.ts) 为 `start` 创建任务和运行，先返回排队状态。会话用 `sessionId` 组织任务。相同的 `requestId` 和参数返回已有记录，`retry` 用新请求标识创建同一任务的另一次运行。
3. [RunManager](./packages/runtime/src/host/runs/run-manager.ts) 管理执行、取消及默认 120 秒时限。单次 IPC 响应时限为 10 秒。取消和超时通过 AbortSignal 通知执行器，不能强制中止阻塞进程的同步代码或撤销已发生的外部操作。
4. [分发器](./packages/runtime/src/host/dispatch/index.ts) 将斜杠命令交给静态绑定的处理器。命令补全与帮助共享[目录](./packages/extensions/src/catalog/snapshots/index.ts)，[授权入口](./packages/actions/src/execution/invoke.ts) 在执行前重新检查来源和权限。只有普通文本且已注入模型时才进入 [Kernel](./packages/kernel/src/loop/turns/run-turn.ts)。
5. [SQLite 适配器](./packages/adapters/storage/sqlite/repositories/runs.ts) 在同一事务中保存运行状态、有序事件和可选的首版草稿。提交后界面调用 `read` 取回结果，SDK 按游标去重并在缺帧时使用 `events(runId, after)` 补读。执行期间每 15 秒补查一次状态。
6. 带 `artifactId` 的运行可用 `revisions(artifactId)` 读取版本，`revise(artifactId, baseRevisionId, content)` 追加修订。过期的基础版本返回 `CONFLICT`，重复保存相同内容不增加版本。

同一数据库由一个宿主独占写入。状态从 `queued` 进入 `running`，终态包括 `completed`、`failed`、`cancelled` 和 `interrupted`。终态不会被迟到的结果覆盖。

技能命令来自 `builtin/commands/skill/create.yaml`。插件创建命令只由 `builtin/plugins/plugin-creator/plugin.json` 注册。开发者 CLI 命令不会加入用户补全。

多轮推理、工具审批、检查点续跑、第三方扩展安装与开发者 CLI 等仍待实现。空目录通过 `.gitkeep` 保留，预留代码使用类型、声明或 TODO 标出。`npm run build` 只生成应用代码，尚未配置安装包发行流程。
