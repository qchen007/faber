# Faber

Faber 是一个基于 Electron、Vite、TypeScript、React、Ant Design 和 Zod 的桌面 Agent 项目。当前版本提供本地命令、会话历史和可修订的技能及插件草稿。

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
| `npm run typecheck` | 对应用、框架、扩展和测试执行 TypeScript 严格检查 |
| `npm test` | 运行单元、契约、集成和内置插件测试 |
| `npm run build` | 类型检查并生成主进程、运行进程、预加载和界面代码到 `out/` |
| `npm start` | 在本机预览已构建的桌面应用 |
| `npm run test:e2e` | 构建并启动真实 Electron 窗口，测试两个 Creator、事件、界面重载和跨进程重启 |

## 试用本地命令

输入 `/` 查看补全，按 Enter 发送。命令列表由运行进程提供。

| 示例 | 结果 |
| --- | --- |
| `/help` | 列出已注册的用户命令 |
| `/version` | 显示客户端版本 |
| `/skill create 周报助手` | 根据内置元技能模板预览 SKILL.md |
| `/plugin create 周报助手` | 由内置元插件生成不申请权限的 plugin.json 草稿 |

当前没有配置大模型。普通文本会提示使用本地命令。两个 Creator 生成草稿，不安装或启用扩展。

### 查看与修订

- 在「任务」中打开生成结果，或从「扩展」选择内置的创建工具。生成后用「查看与修订草稿」打开编辑器。
- 「成果」汇集当前加载的运行记录中的草稿。可以查看版本、比较变更、保存新版本，或把历史内容恢复为新版本。修订不会重跑任务或替换初次输出。允许保存未完成的文本，保存不会执行内容或验证安装兼容性。
- 「设置」显示启动时的数据保留模式，可切换当前窗口按 Enter 发送的行为。

## 会话与存储

默认使用运行进程中的内存 SQLite。刷新窗口可恢复最近 100 次运行，退出应用后清空。需要跨重启保留记录时，在 PowerShell 中启动前设置环境变量。

```powershell
$env:FABER_PERSIST_HISTORY = '1'
npm run dev
```

启用后，Electron 用户数据目录下的 `history.sqlite` 会以明文保存输入、输出、状态、事件和全部草稿修订。旧库首次打开时会新增修订表，已有运行保留原文，不会自动转换为可编辑草稿。最近 100 次是界面查询窗口，数据库没有自动清理策略。设置为 `0` 并重新启动可回到临时模式，已有数据库会保留。持久化模式下，启动时将未结束的运行标记为中断，用户核对后可手动重试。

## 工程结构

五个顶层目录共用 npm 依赖和 TypeScript 配置。[架构评审](./Faber-Architecture.md) 记录重组依据，[目录设计](./Faber-Directory.md#mapping) 列出原 25 个模块的去向和后续规划。

`packages/` 下的 11 个目录按职责组织，公共入口使用 `@faber/<模块名>`。桌面启动层在 [bootstrap](./app/desktop/src/runtime/bootstrap/) 中选择并注入实现。

| 分组 | 模块 |
| --- | --- |
| 核心职责 | `commands` 解析意图、`runtime` 管运行、`extensions` 管能力目录、`actions` 管授权调用、`artifacts` 管草稿修订、`kernel` 处理推理 |
| 可选能力 | `sources` 提供记忆接口，`automation` 提供工作流定义类型，尚未接入执行 |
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

1. 界面通过 [SDK](./packages/sdk/src/client/index.ts) 调用 `describe` 获取可见命令，用 `history` 恢复会话。预加载和主进程验证消息，主进程核对窗口和请求来源。
2. [RuntimeHost](./packages/runtime/src/host/index.ts) 为 `start` 创建任务和运行，先返回排队状态。会话用 `sessionId` 组织任务。相同的 `requestId` 和参数返回已有记录，`retry` 用新请求标识创建同一任务的另一次运行。
3. [RunManager](./packages/runtime/src/host/runs/run-manager.ts) 管理执行、取消及默认 120 秒时限。单次 IPC 响应时限为 10 秒。取消和超时通过 AbortSignal 通知执行器，不能强制中止阻塞进程的同步代码或撤销已发生的外部操作。
4. [分发器](./packages/runtime/src/host/dispatch/index.ts) 将斜杠命令交给静态绑定的处理器。命令补全与帮助共享[目录](./packages/extensions/src/catalog/snapshots/index.ts)，[授权入口](./packages/actions/src/execution/invoke.ts) 在执行前重新检查来源和权限。只有普通文本且已注入模型时才进入 [Kernel](./packages/kernel/src/loop/turns/run-turn.ts)。
5. [SQLite 适配器](./packages/adapters/storage/sqlite/repositories/runs.ts) 在同一事务中保存运行状态、有序事件和可选的首版草稿。提交后界面调用 `read` 取回结果，SDK 按游标去重并在缺帧时使用 `events(runId, after)` 补读。执行期间每 15 秒补查一次状态。
6. 带 `artifactId` 的运行可用 `revisions(artifactId)` 读取版本，`revise(artifactId, baseRevisionId, content)` 追加修订。过期的基础版本返回 `CONFLICT`，重复保存相同内容不增加版本。

同一数据库由一个宿主独占写入。状态从 `queued` 进入 `running`，终态包括 `completed`、`failed`、`cancelled` 和 `interrupted`。终态不会被迟到的结果覆盖。

技能命令来自 `builtin/commands/skill/create.yaml`。插件创建命令只由 `builtin/plugins/plugin-creator/plugin.json` 注册。开发者 CLI 命令不会加入用户补全。

多轮推理、真实模型服务、工具审批、检查点续跑、第三方扩展安装与开发者 CLI 等仍待实现。空目录通过 `.gitkeep` 保留，预留代码使用类型、声明或 TODO 标出。`npm run build` 只生成应用代码，尚未配置安装包发行流程。
