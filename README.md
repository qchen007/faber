# Faber

Faber 是一个基于 Electron、Vite、TypeScript、React、Ant Design 和 Zod 的桌面 Agent 项目。当前版本提供本地命令、临时会话和扩展草稿预览。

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

当前没有配置大模型。普通文本会提示使用本地命令。两个 Creator 只生成预览，不安装或启用扩展。

## 会话与存储

默认使用运行进程中的内存 SQLite。刷新窗口可恢复最近 100 次运行，退出应用后清空。需要跨重启保留记录时，在 PowerShell 中启动前设置环境变量。

```powershell
$env:FABER_PERSIST_HISTORY = '1'
npm run dev
```

启用后，Electron 用户数据目录下的 `history.sqlite` 会以明文保存输入、输出（包括草稿）、状态和事件。最近 100 次是界面查询窗口，数据库没有自动清理策略。设置为 `0` 并重新启动可回到临时模式，已有数据库会保留。持久化模式下，启动时将未结束的运行标记为中断，用户核对后可手动重试。

## 工程结构

目录设计见 [Faber-Directory.md](./Faber-Directory.md)。五个目录共用 npm 依赖和 TypeScript 配置，框架按职责分为 25 个逻辑模块。跨模块引用使用 `@faber/<模块名>`，由各自的 `src/index.ts` 导出公共接口。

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
4. [Kernel](./packages/kernel/src/loop/turns/run-turn.ts) 通过注入的命令或模型接口完成一轮执行。命令只调用静态绑定的能力。[策略](./packages/security/src/policy/index.ts) 同时约束命令可见性和执行权限。
5. [SQLite 适配器](./packages/storage/src/sqlite/repositories/runs.ts) 在同一事务内保存运行状态和有序事件。提交之后，界面通过 `subscribe` 收到状态通知并调用 `read` 取回结果。执行期间每 15 秒补查一次状态。SDK 的 `events(runId, after)` 可以补读指定序号之后的事件。

同一数据库由一个宿主独占写入。状态从 `queued` 进入 `running`，终态包括 `completed`、`failed`、`cancelled` 和 `interrupted`。终态不会被迟到的结果覆盖。

技能命令来自 `builtin/commands/skill/create.yaml`。插件创建命令只由 `builtin/plugins/plugin-creator/plugin.json` 注册。开发者 CLI 命令不会加入用户补全。

多轮推理、真实模型服务、工具审批、检查点续跑、第三方扩展安装与开发者 CLI 等仍待实现。空目录通过 `.gitkeep` 保留，预留代码使用类型、声明或 TODO 标出。`npm run build` 只生成应用代码，尚未配置安装包发行流程。
