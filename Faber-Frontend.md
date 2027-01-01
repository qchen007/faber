# Faber 前端设计与重构记录

## 当前实现

编程任务沿用聊天路由、会话输入框与消息列表。[目录与权限](./app/desktop/src/renderer/shell/ChatContext.tsx)支持在已有会话中关联项目。[审查卡片](./app/desktop/src/renderer/features/chat/coding/Review.tsx)按任务选择候选版本，向当前会话的[工作面板](./app/desktop/src/renderer/shared/panel/WorkArea.tsx)提供差异、检查、证据与写入标签。任务继续和新提交使用同一套超时核对与输入保护机制。

五个功能入口保持不变。窗口级状态由 [App](./app/desktop/src/renderer/App.tsx) 组合，功能模块接收所需数据和回调，运行进程继续负责历史持久化、调度和命令校验。应用偏好经独立的[设置协议](./packages/protocol/src/settings/index.ts)交给主进程保存，与运行消息和历史数据库分离。

| 阶段 | 落地位置 | 关键回归测试 |
| --- | --- | --- |
| 1　保护输入 | [会话输入](./app/desktop/src/renderer/features/chat/use-chat-inputs.ts)记录编辑版本。[输入框](./app/desktop/src/renderer/features/chat/composer/Composer.tsx)独立管理候选项和光标。[快捷键](./app/desktop/src/renderer/shell/use-chat-search.ts)在弹窗中让位 | [补全、输入法、切换会话和弹窗](./tests/e2e/sessions/composer.test.ts) |
| 2　统一规则 | [工作区视图](./app/desktop/src/renderer/state/workspace.ts)区分普通、归档和计划记录。项目文件按全部成员会话归属计算。[命令提示](./app/desktop/src/renderer/shared/commands.ts)由聊天和定时表单共用 | [工作区和命令规则](./tests/unit/renderer/workspace.test.ts) |
| 3　收窄依赖 | [运行时](./app/desktop/src/renderer/state/use-runtime.ts)组合工作区、会话和提交。导航归[外壳](./app/desktop/src/renderer/shell/)，会话行、计划卡片和表单各自接收操作。草稿支持保留编辑并比较最新版本 | [迟到响应](./tests/unit/renderer/latest.test.ts)、[同键核对](./tests/e2e/sessions/reconcile.test.ts)、[修订冲突](./tests/e2e/creators/conflict.test.ts)、[导入边界](./tests/contract/architecture/renderer.test.ts) |
| 4　统一样式 | [主题](./app/desktop/src/renderer/theme.ts)提供 Ant Design 和 CSS 共享颜色。[基础样式](./app/desktop/src/renderer/style.css)只保留公用规则，页面和组件使用 CSS Modules | [实际文字对比度、紧凑布局、折叠导航与阅读位置](./tests/e2e/layout.test.ts) |
| 5　通用与外观 | [应用偏好](./app/desktop/src/renderer/state/use-settings.ts)跨页面生效。[外观](./app/desktop/src/renderer/theme/AppearanceProvider.tsx)同步 Ant Design 和根元素变量，主进程负责窗口缩放和背景图片 | [主题、字体、缩放、导入与重启](./tests/e2e/appearance.test.ts)、[存储与异常恢复](./tests/integration/settings/store.test.ts) |
| 6　模型与聊天 | [模型页](./app/desktop/src/renderer/features/settings/models/)管理连接和参数。[临时进度](./app/desktop/src/renderer/state/use-progress.ts)按运行标识恢复，最终回复沿用原有的运行事件与会话读取 | [模型选择、授权、切换会话和取消](./tests/e2e/models.test.ts) |
| 7　会话上下文 | [会话偏好](./app/desktop/src/renderer/state/use-chat-preferences.ts)解析当前模型，顶部切换只影响后续新请求。[上下文菜单](./app/desktop/src/renderer/features/chat/composer/ContextMenu.tsx)提供单次跳过、关闭、重置与最近预算信息 | [跨会话与重启](./tests/e2e/models.test.ts)、[重试和历史隔离](./tests/integration/runtime/context.test.ts) |
| 8　消息展示 | [Markdown](./app/desktop/src/renderer/shared/markdown/Markdown.tsx)只展示模型流和成功回复。流式解析按 100 ms 合并，完成时立即显示原文渲染结果，超过 10 万字符时跳过高亮。外部链接由 Main 校验并确认 | [代码复制、表格和安全边界](./tests/e2e/models.test.ts)、[阅读位置](./tests/e2e/layout.test.ts) |

### 日常开发

- 使用 `npm run check:frontend` 检查格式、导入、Hooks 和可访问性。使用 `npm run format:frontend` 应用自动修复。作用范围见 [Biome 配置](./biome.json)。
- 保留严格类型检查。功能之间通过上层组合共享操作。新功能优先使用现有 Ant Design 控件，跨入口的相同交互放入 `shared/`。界面访问桌面桥的唯一入口是 [state/client.ts](./app/desktop/src/renderer/state/client.ts)。
- 只有通过编辑器发送和选择前缀补全才会消费原输入。快捷执行、定时任务和重试保留输入。修改已提交内容后，即使改回原文，旧请求成功也不会清空它。
- 在本机 Windows 验证了 `npm run check:frontend`、`npm run typecheck`、`npm test`（65 项）及 `npm run test:e2e`（21 项，包含构建）。[集成测试](./tests/integration/renderer/submission.test.ts)和独立测试窗口均模拟了宿主已经受理、首次响应丢失的情况。跨进程重启后的待核对请求恢复和大数据分页仍属于后续工作。

---

## 原始评审（重构前）

下文记载 `71bb465` 时的行为、设计依据和建议。旧代码链接固定到该版本，当前文件与测试见上表。

**建议保留聊天、项目与会话、定时任务、插件与技能、设置五个功能入口。先保护未发送的输入，再统一跨页面规则，最后随功能演进缩小组件接口和样式作用域。** 当前规模下，React 本地状态、现有 SDK 和 Ant Design 足以完成这些调整。

## 1. 从用户操作推导设计约束

用户在项目中输入一条命令，切去看定时任务，又从插件与技能页打开生成的草稿。整个过程经过三个页面，但只涉及一次提交、同一份草稿和若干临时界面状态。按这些对象的生命周期划分职责，就能判断哪些逻辑需要共享。

| 用户预期 | 必须保持的事实 | 前端责任 |
| --- | --- | --- |
| 切回聊天还能继续写 | 未提交文本属于会话，可能比输入框存活更久 | 窗口按会话保存输入，输入框管理光标和候选项 |
| 点击一次只执行一次 | 请求超时后，运行可能已经创建 | 核对沿用原请求标识，显式重试才生成新标识 |
| 从三个入口打开的是同一份草稿 | 草稿有稳定身份，每次修订有独立身份 | 入口传 `artifactId`，保存携带基础修订标识，初次输出保持原文 |
| 普通聊天里看不到计划记录，项目里又能找到它的产物 | 会话是否可见与草稿是否属于项目是两条规则 | 分别派生聊天列表和项目文件列表 |
| 小窗口和键盘操作仍能看清结果 | 屏幕空间、焦点和用户注意力有限 | 发送后关闭已消费的候选项，弹窗打开时限制全局快捷键 |

### 实测发现

以下操作在独立的 Electron 测试配置中复现。复现步骤也可以直接转成回归测试。

| 操作 | 当前行为 | 建议验收标准 |
| --- | --- | --- |
| 在三个新聊天中各输入一段文字，分别点击“创建技能”“本地命令”“查看命令” | 前两项分别把原文替换成 `/skill create ` 和 `/`。“查看命令”保留原文 | 非空输入时隐藏会替换文本的创建快捷项。“本地命令”只打开选择器，用户确认使用命令前保留原文 |
| 输入 `/`，从输入区候选项点击 `/help` | 回复已出现，输入仍为 `/`，4 个候选项仍显示。787 × 526 内容区内，列表遮住约 71 px 高的回复区域。完整输入 `/help` 后点选可正常收起 | 在两种输入路径下均只提交一次并关闭列表。若提交后用户继续输入，保留新内容 |
| 编辑草稿产生未保存修改，按 Ctrl+K | 搜索框叠在草稿编辑器上，页面同时存在两个对话框。按 Esc 关闭搜索后修改仍在 | 编辑期间由当前对话框处理按键。关闭后 Ctrl/Cmd+K 恢复，即使侧栏折叠也能搜索 |

第一、二项有共同原因。[Composer](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/chat/composer/Composer.tsx#L30) 把补全选择和快捷操作交给同一个 `choose`。[App.clearSent](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/App.tsx#L45) 用当前文本与实际提交内容比较，能保护后续编辑，却无法表达“用 `/` 选中了 `/help`”。调整浮层高度只能改变被遮挡的位置。

## 2. 模块划分

**把一起变化的规则放在一起，把生命周期不同的状态分开。** 先明确谁可以改变某个事实，再决定文件放在哪里。

| 建议归属 | 拥有的状态或行为 | 边界 |
| --- | --- | --- |
| 应用外壳 `App`、`shell/` | 当前页面、侧栏折叠、全局快捷键、弹窗协调、窗口偏好 | 组合各功能，项目树与聊天菜单仍由项目模块提供 |
| `state/` | 连接、工作区快照、活动会话、运行订阅、待核对请求 | 通过 SDK 读写，向界面提供按用途组织的查询和动作 |
| `features/chat/` | 按会话保存的输入、命令选择、消息阅读 | 输入状态由常驻的上层调用 Hook 持有，切页不会随输入框卸载而清空 |
| `features/projects/` | 项目树、聊天管理、搜索和归档 | 消费统一的会话分类，保留各入口自己的筛选条件 |
| `features/schedules/` | 计划表单、启停、立即执行、记录入口 | 运行记录沿用聊天视图，调度与可执行性由 Host 判定 |
| `features/extensions/`、`features/settings/` | 分类浏览与创建入口、偏好编辑与存储说明 | 分别复用草稿和窗口偏好，避免重复持有副本 |
| `shared/artifacts/`、`shared/execution/` | 版本编辑与差异、运行状态与操作 | 围绕稳定业务对象复用，组件接口不绑定某个页面 |

### 优先调整三个边界

1. **导航归应用外壳。** [Sidebar](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/projects/Sidebar.tsx#L13) 定义所有页面的 `Page` 类型并监听窗口键盘事件，[App](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/App.tsx#L7) 反向从项目功能导入该类型。将页面类型和快捷键归到外壳。用 `{ page: 'project', projectId: string }` 等联合类型表达项目页必需的参数。把搜索、草稿、计划表单和确认弹窗纳入快捷键作用域管理。
2. **会话分类写一次。** [恢复最近会话](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/state/use-runtime.ts#L68)、[侧栏](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/projects/Sidebar.tsx#L31)、[项目页](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/projects/ProjectView.tsx#L19)、[搜索](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/projects/Search.tsx#L29) 都要排除计划记录。为每份工作区快照建立计划 ID 集合，再派生普通、归档和计划会话。最近恢复按更新时间取值，侧栏保留置顶排序。项目文件从全部项目成员的会话 ID 取草稿，包含计划记录和已归档会话。删除计划后已有记录重新归入普通聊天。
3. **按异步操作的生命周期拆分。** [useRuntime](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/state/use-runtime.ts#L9) 可暂时保留为组合入口。工作区刷新保留独立的请求序号，会话加载与事件订阅按活动会话判断过期响应，提交逻辑独立保留原请求和待核对状态。订阅只挂载一份，页面通过回调发起操作。先测迟到响应和切换会话，再逐段提取。

依赖方向建议为 `App → 功能视图 → 共享组件`。状态逻辑通过 [client.ts](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/state/client.ts) 访问 SDK。补全和差异计算可直接使用 `@faber/commands`、`@faber/artifacts` 的纯函数。Renderer 不直接加载 Electron、存储适配器、运行宿主或内置处理器。

## 3. 编码规范

**先约束会改变用户结果的行为，再自动化格式检查。**

### 提交、核对与输入保护

将“要执行什么”和“成功后可以清理哪份输入”分别建模。以下类型仅示意前端内部契约，传给 SDK 的请求仍使用现有协议。

```ts
type SubmitIntent = {
  sessionId: string
  requestId: string
  input: string
} & (
  | { source: 'editor' | 'completion', editVersion: number }
  | { source: 'shortcut' | 'schedule' }
)
```

每个会话在编辑时递增 `editVersion`。直接发送和从命令前缀补全都记录当前编辑版本。独立快捷操作和计划执行不清空输入。选中候选后立即收起列表，提交成功或核对成功时，只清理原会话中版本仍匹配的文本。失败时保留原输入。这样也能识别“用户又输入了一遍相同文字”的情况。

| 主题 | 推荐约定 | 在 Faber 中的应用 |
| --- | --- | --- |
| 类型与状态 | 用判别联合表示互斥阶段，独立维度分别表示 | [ready](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/state/use-runtime.ts#L137) 目前取决于命令数。连接成功但命令为空时应明确显示“暂无可用命令”，聊天历史仍可查看 |
| 异步结果 | 区分已受理、等待核对、明确失败。只有实际提交中显示发送按钮加载态 | 现有 `busy` 同时表示运行中、提交中、加载中、待核对等。区分 `canSend` 和 `isSubmitting`，运行进度显示在对应消息旁 |
| 读写与错误 | 刷新与修改使用不同方法名，共享底层 SDK。表单保留失败上下文 | 将 `sync()` 与 `sync(change)` 对外区分为 `refreshWorkspace` 与具体修改动作。保存失败保留表单，冲突时允许对比最新版本 |
| 命令参数 | 展示层共享参数描述，Host 最终校验 | [聊天](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/chat/composer/commands/arguments.ts) 枚举两个名称，[计划表单](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/schedules/Schedules.tsx#L15) 判断后缀。[当前协议](./packages/protocol/src/transport/agent.ts#L10) 仅提供名称和说明。近期共用纯函数，扩展命令时由描述提供参数和可调度提示，保留 [Host 校验](./packages/runtime/src/host/index.ts#L84) |
| 文件与接口 | 延续 PascalCase 组件、`useXxx` Hook、动词函数、`onXxx` 事件。标识命名保留对象类型 | `onOpenDraft(artifactId)`、`onCancel(runId)`、`onRetry(taskId)`。避免多个参数都叫 `id` 或 `open` |
| 工具与测试 | 保留 [TypeScript 严格检查](./tsconfig.json#L7)。格式沿用两空格、单引号、无分号 | 可用格式化工具和 React Hooks lint 检查新增代码。现有[架构测试](./tests/contract/architecture/boundaries.test.ts#L17)只扫描 `packages` 下的 TS，另补 Renderer 的 TS/TSX 导入边界测试 |

## 4. 样式设计

**用户应该先看到当前任务，然后看清可执行的动作和操作结果。** Faber 的浅色侧栏、居中输入区和较窄的消息正文已建立这种层次。建议保留 [712 px 聊天内容宽度和 780 px 功能页宽度上限](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/style.css#L74)，优先修正以下问题。

### 视觉层次与可读性

- **区分操作与当前位置。** “新聊天”长期使用紫色底，进入其他功能时又出现一个相似的选中底色。将新建操作改用加号或编辑图标配强调色文字，当前页面保留选中底色和 `aria-current="page"`。切换到项目页时，可通过位置和读屏反馈判断当前页面。
- **状态与动作就近展示。** 右上角只说明连接和工作模式，运行反馈跟随对应消息。待核对提示带上原会话或计划名称，明确点击后将核对哪次提交。草稿差异添加“新增”“删除”或行首符号，颜色只作为辅助提示。
- **按前景和背景组合验收。** 下表按当前渲染颜色和 [WCAG 2.2 普通文本 4.5∶1 参考线](https://www.w3.org/TR/WCAG22/#contrast-minimum) 计算。仅评估这些文字组合，未覆盖整个应用的无障碍要求。

| 用途 | 前景 / 背景 | 对比度 | 判断 |
| --- | --- | ---: | --- |
| 白底辅助正文 | `#717589` / `#ffffff` | 4.56∶1 | 达标，余量较小 |
| 侧栏底部存储说明 | `#717589` / `#f7f8fb` | 4.29∶1 | 需加深 |
| 侧栏分组标题 | `#838797` / `#f7f8fb` | 3.36∶1 | 需加深 |
| 聊天输入提示 | `#989cab` / `#ffffff` | 2.73∶1 | 需加深 |
| 主按钮文字 | `#ffffff` / `#5854cb` | 5.92∶1 | 保留 |

可以先试用当前工具栏已有的 `#686d82` 作为次要文本色，白底约 5.12∶1，侧栏底约 4.82∶1。再用字号、字重和间距区分标题与说明。

### 样式归属

| 层次 | 建议做法 | 现有代码的切入点 |
| --- | --- | --- |
| 主题 | 由一份主题配置提供品牌色、文本、背景、边框、状态色，供 Ant Design 和自定义 CSS 共用 | [ConfigProvider](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/main.tsx#L15) 的主色为 `#5854cb`，[CSS](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/style.css#L3) 的强调色为 `#5650cb`。相同用途统一来源，品牌标志可以保留自己的色阶 |
| 布局 | 全局只保留基础字体、盒模型、主题变量和窗口布局。正文宽度、页面边距和间距尺度由布局组件提供 | 把裸 `header`、`footer`、`article` 收到对应的窗口头、输入工具栏和消息容器内，避免后续页面继承无关布局 |
| 组件 | 新改动可使用同目录的 `*.module.css`。优先使用 Ant Design 的主题和公开样式接口 | 从 [按钮重置](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/style.css#L12) 中移除按 `ant-` 类名排除的做法，给原生按钮显式加类。将 [第三个按钮右对齐](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/style.css#L123) 改为操作组右对齐，避免插入动作时错位 |

**窗口验收**　[窗口配置](./app/desktop/src/main/bootstrap/window.ts#L8) 默认 1180 × 780，最小 800 × 560。本次 Windows 实测默认内容区 1167 × 745，另以 787 × 526 复现候选列表遮挡。后续回归建议覆盖侧栏展开与折叠、长中文项目名、五行输入和版本差异。检查焦点可见、按钮可达、正文能滚动、完成选择后回复无遮挡。

## 5. 组件设计

**一个组件应能说清它展示什么、允许什么操作、由谁保存状态。** 多处使用同一条业务规则时先提取纯函数，多处共享相同的交互和可访问性行为时再提取组件。

| 组件 | 当前观察 | 建议接口与职责 |
| --- | --- | --- |
| [Composer](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/chat/composer/Composer.tsx#L14) | 输入内容和编辑器引用都由上层传入，候选选择和快捷操作共用处理函数 | 内容受控，光标和候选状态留在组件内。区分输入、补全、快捷执行三类事件。保留中文输入法组合期间不发送和 Shift+Enter 换行 |
| [ChatMenu](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/projects/ChatMenu.tsx#L22) 与会话行 | 侧栏、搜索、项目详情都渲染标题按钮与管理菜单。菜单接收完整的 `DesktopRuntime` | 在项目模块内复用 `ChatRow`，参数包括会话、选中态、辅助信息、打开操作和菜单。菜单只接收可移动项目与聊天管理动作 |
| [Schedules](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/schedules/Schedules.tsx#L10) | 表单和列表都拿到完整运行时，表单自行判断编辑模式 | 页面负责加载和提交，表单接收初始值、模式、命令选项、项目与保存回调。卡片只触发启停、立即执行、查看记录等事件 |
| [RevisionDialog](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/shared/artifacts/RevisionDialog.tsx#L13) | 三个入口共用版本编辑流程，已有未保存保护。加载时尚无正文，也没有显式加载提示 | 保留统一入口。补充加载、读取失败、保存冲突视图。出现版本冲突时，保留本地正文并允许对比最新版本。分页时按 `revisionId` 选择，避免数组下标漂移 |
| [Messages](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/chat/messages/Messages.tsx#L16) 与 [RunControls](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/shared/execution/RunControls.tsx#L12) | 消息列表负责滚动，控制组件区分按运行取消和按任务重试 | 保留现有分工。接入流式输出前增加“靠近底部才跟随”，用户上翻阅读时提供回到底部操作 |

[DraftList](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/shared/artifacts/DraftList.tsx#L4) 只需要草稿列表与打开回调，[Settings](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/app/desktop/src/renderer/features/settings/Settings.tsx#L3) 只需要存储模式、发送偏好与修改回调。这类组件可以独立验证。建议逐步缩小当前五个引用 `DesktopRuntime` 的功能文件对运行时的依赖。直接使用 Ant Design 控件，等多个场景确有共同交互规则时再封装。

例如，判断 `ChatMenu` 的边界是否合适，可以问“写一个将聊天移出项目的测试，需要模拟运行订阅、命令补全或重连吗？”下面的接口只暴露菜单需要的数据和操作。调用方可以在保存成功时更新工作区，失败时保留当前选择。

```ts
interface ChatMenuProps {
  chat: Chat
  projects: readonly Project[]
  onRename(title: string): Promise<boolean>
  onMove(projectId: string | null): Promise<boolean>
  onPin(pinned: boolean): Promise<boolean>
  onArchive(archived: boolean): Promise<boolean>
  onDelete(): Promise<boolean>
}
```

## 6. 实施顺序与验证

| 顺序 | 可独立交付的改动 | 验收方式 |
| --- | --- | --- |
| 1 | 保护输入、收起已选候选、限制弹窗内的全局快捷键 | 将第 1 节三个复现流程加入 Electron 测试。补充提交后切会话、继续编辑、超时核对，检查各会话文本和运行次数 |
| 2 | 统一聊天分类与命令参数判断 | 纯函数测试覆盖普通、归档、计划及删除计划后的会话。项目文件仍显示计划产物。聊天补全和计划表单对参数要求一致 |
| 3 | 分离连接、会话读取和提交状态，缩小组件接口 | 模拟先请求 A 后请求 B、B 先返回。页面只显示 B。丢弃首次成功响应后核对，只有一次运行和一份草稿 |
| 4 | 修正辅助文字对比度，逐个组件收紧样式作用域 | 默认与紧凑窗口分别验证。测试优先按角色和可访问名称定位，逐步替换[依赖 Ant Design 类名和顺序的定位](https://github.com/qchen007/faber/blob/71bb4650aca73b6d2e31f5c35a3e2510bb3ccd1b/tests/e2e/workspace.test.ts#L52) |

第 1、3 项可与[开发计划 A1](./Faber-Development-Plan.md#L17) 合并验证。工作区和版本读取的调整与 A3 一起推进。每一步都可以独立提交，避免将交互修复与全量目录迁移混在一次改动中。

**验证基线**　`npm run typecheck` 通过，`npm test` 通过 35 项，`npm run test:e2e` 构建成功并通过 8 项。第 1 节为额外的 Electron 交互检查，尚未纳入自动化测试。本文记录评审和建议，未修改应用行为。
