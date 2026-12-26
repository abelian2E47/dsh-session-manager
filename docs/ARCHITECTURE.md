# dsh-session-manager 架构说明

这份文档写给**想通过改这个插件来学前端（JS / React / CSS）的人**。它不重复 README 的功能介绍，只讲三件事：代码是怎么组织的、每个文件到底干什么、以及你想动手改的时候该从哪里下手。

---

## 0. 先纠正三个预期

在开始读代码前，有三件事必须先说清楚，否则会白走弯路。

**① 这个项目不是 TypeScript。**

它的源码全是**纯 JavaScript**：`.mjs`（Node 的 ES Module）和 `.js`。项目里确实有两个 `.d.ts` 文件，但它们是**手写的空壳声明**，总共 5 行：

~~~ts
// lib/types/index.d.ts
export declare const name: string;
export declare const inject: readonly string[];
export declare function apply(ctx: unknown): void;
~~~

没有 `tsconfig.json`，没有 `tsc` 编译步骤，`tsc` 不会检查任何一行代码，IDE 也只是靠这两个壳推断导出的形状。所以你在这个项目里学不到 TS 语法（泛型、联合类型、类型收窄都不会出现）。

你**能**在这里学到的、而且很值钱的东西是：

- 大型前端代码怎么切分文件、怎么在"没有打包器"的情况下组织模块
- React 的函数组件、hooks、`useSyncExternalStore`、`memo`、性能优化
- CSS 的 token 体系（设计变量）、BEM 命名、grid 布局、动效与无障碍
- 一个"宿主 + 插件"架构里，插件如何往别人的界面里插东西（插槽 / slot）
- 纯粹函数式的事件归约（event sourcing 的简化版）
- 真实的浏览器端调试与验证手段（假数据预览台 + Playwright 操作）

如果你确实想学 TS，正确做法是**在本项目之外单独练**，或者日后把这个项目迁移过去（`package.json` 加 `typescript`、写 `tsconfig.json`、文件改成 `.ts`）。这属于另一项大工程，本文不涉及。

**② 它不是网页应用，是"半边在服务器、半边在浏览器"的插件。**

你不能 `npm start` 然后打开 localhost —— 它必须被 DSH 宿主加载才有界面。想单独看界面，要用项目自带的**假数据预览台**（第 5.2 节）。

**③ 它现在是一个被清理过的目录。**

原先夹在这个文件夹里的、与插件功能无关的东西（一个 55 MB 的 Minecraft 音效包、agent 工具的缓存、一次性调试脚本、旧版预览台）都已经删掉。第 8 节列了完整清单。

---

## 1. 整体架构：一张图

~~~text
┌────────────────────── DSH 宿主进程（Node.js）──────────────────────┐
│                                                                   │
│   lib/index.js  ← 插件的"宿主半边"。只做两件事：                    │
│     ① POST /api/session-manager.delete  永久删除已归档会话的日志目录 │
│     ② POST /api/session-manager.git     隔离 Git 快照/查阅/文件恢复  │
│        （实现位于 lib/git-snapshots.js；监听 turn/end 自动逐轮提交）  │
│                                                                   │
└────────────────────────────────┬──────────────────────────────────┘
                                 │ DSH 连接通道（connection.fetch）
                                 │ 宿主已提供：sessions / workspaces /
                                 │ remote.session / slots / shortcuts …
                                 │
┌────────────────────────────────┴──────────────────────────────────┐
│                    浏览器（Web GUI / 桌面端渲染进程）                │
│                                                                   │
│  宿主服务          原始事件流      纯函数归约          React 界面    │
│  sessions /  ─────────────────►  src/core.mjs  ────►  src/ui.js    │
│  remote                         轮次·diff·分支·归档   src/workspace-│
│     ▲                                  ▲              ui.js         │
│     │ 拉取 / 订阅 / 动作                │                   ▲        │
│     │                    ┌─────────────┴───────┐            │        │
│     └────────────────────│ src/controller.mjs  │────────────┘        │
│                          │ RadarController     │ getSnapshot()       │
│                          │ 轮询·缓存·偏好·动作 │ subscribe()         │
│                          └─────────────────────┘                    │
│                                                                   │
│  src/styles.mjs + src/workspace-css.mjs → 注入成一个 <style> 标签    │
└───────────────────────────────────────────────────────────────────┘
~~~

**一句话概括数据流**：宿主给出会话目录和事件 → `core.mjs` 把事件"折叠"成可读的会话状态 → `controller.mjs` 把状态整理成一份快照并通知订阅者 → React 组件读快照画界面；用户的点击反过来调用 controller 上的方法，controller 再调宿主服务。

**为什么这么分层？** 因为每一层都能单独测、单独替换：

- `core.mjs` 没有 import、没有 React、没有 DOM，纯函数 —— 所以可以用 `node --test` 直接测，不需要浏览器；
- `controller.mjs` 只认宿主服务，不认 React —— 所以界面怎么改都不影响数据；
- UI 组件只认传进来的快照 —— 所以数据怎么来不影响界面。

---

## 2. 两个半边：插件是怎么"挂"上去的

DSH 插件必须导出 `name`、`inject`、`apply` 三个东西。`apply(ctx)` 是插件被激活时调用的函数，`ctx` 是宿主给的能力集合。

### 2.1 宿主半边 `lib/index.js`

~~~js
export const name = 'session-manager';
export const inject = ['connection'];   // 我需要宿主的 connection 服务
export function apply(ctx) { /* 注册两个 HTTP 路由 */ }
~~~

它只做两件"浏览器做不到"的事，因为这两件事**直接动文件系统**：

| 路由 | 作用 | 为什么不能在浏览器做 |
| --- | --- | --- |
| `POST /api/session-manager.delete` | 删掉一个已归档会话的日志目录 | 浏览器没有文件系统权限；DSH 的持久化服务故意不提供删除 API，只能由调用方自己删 |
| `POST /api/session-manager.git` | `status / enable / disable / tree / commit / restore` 私有工作区快照 | 同上；由 `GitSnapshots` 调本机 Git，但仓库在 DSH 数据目录，和工作区 `.git` 隔离 |

旧的 `session-manager.revert` 反向编辑路由、逐条反解与临时备份已整体移除。现在的安全边界在 `lib/git-snapshots.js`：

- 浏览器只传 `workspaceId` 或 `sessionId`；路径只从宿主 `workspaceRegistry` / `sessionPersistence` 的记录解析，从不接受请求体里的文件系统根；
- 每个工作区私有仓库位于 `DSH_HOME/session-manager/git/repos/<sha256(path)>`，不在工作区里；Git 调用剥离继承的 `GIT_*`、禁用系统/全局配置与钩子、使用私有 `hooksPath`，不会触碰用户自己的工作区 Git；
- `enable` 先记录基线；Host 监听 `session/event` 的 `turn/end`，`recordTurn()` 串行 `add -A -f`（包含被 `.gitignore` 忽略的文件），无改动不提交，同一 session+turn 去重；
- 私有数据目录若落在工作区内，强制添加时用逐项 literal pathspec 覆盖其余文件并剔除该目录，同时仍收录已跟踪文件的删除；
- `restore` 先做 `safety` 提交备份当前工作树，再把目标 snapshot 通过 `read-tree --reset -u` 还原并追加 `restore` 提交；不回写、不重排私有仓库既有历史，也不改会话；
- 提交、列表、差异与恢复都只接受私有 `main` 上可达的提交 ID，选项样式的字符串会被拒绝。

这个文件里还有大量**防御性检查**，很值得当安全教材读：`deleteOne()` 要求目录名必须包含会话 id、日志文件名必须含 `session`，否则拒绝删除。

### 2.2 浏览器半边 `lib/client.js`

这是**构建产物**，由 `scripts/build-client.mjs` 把 6 个源文件拼成一个文件。它注册进 DSH 客户端的 `ModuleLoader`，导出的还是 `apply` 和 `inject`。

| 导出 | 值 | 含义 |
| --- | --- | --- |
| `inject` | `['slots','sessions','workspaces','remote','remote.session','uiWorkspace','layout']` | 我要用到的浏览器端服务 |
| `apply(ctx)` | `ui.js` 最后那个函数 | 往宿主界面里插东西、注册快捷键 |

`apply()` 干的事，按顺序：

1. `installRadarStyles()` —— 把两套 CSS 塞进 `<style data-plugin="dsh-session-manager">`；
2. `new RadarController(ctx)` —— 建数据控制器，它立刻开始读 localStorage、拉会话列表；
3. 往**插槽**里注册 11 个界面组件（下面 2.3 讲）；
4. 注册 11 个快捷键命令（默认键位集中在 `controller.mjs` 的 `SHORTCUT_DEFAULTS`，用户可在 DSH 快捷键设置里逐条覆盖；控制器订阅 `shortcuts.catalog` 把生效键位同步进快照）；
5. 往宿主的"工作区右键菜单"贡献一项"置顶工作区"；
6. `ctx.effect(...)` 登记清理函数 —— 插件卸载或热重载时，把上面注册的一切反注册掉。

### 2.3 插槽（slot）：插件怎么往别人的界面里插东西

这是整个项目最需要理解的外部机制。宿主界面里预留了一些**命名位置**（插槽），插件把自己的 React 组件"坐"进去。

`apply()` 里注册的位置一览：

| 插槽名 | 键 / 标识 | 坐进去的组件 | 出现在界面哪里 |
| --- | --- | --- | --- |
| `sidebar.panellist` | `session-manager` | `ManagerPanelIcon` | 左侧导航的"会话管理器"入口图标 |
| `main` | `session-manager` | `RadarPage` | 中间主区域：雷达总览 / 统计 / 工作区 |
| `main` | `session-manager.split` | `SplitWorkspace`（`SplitBoardBoundary` 包裹） | 中间主区域：分屏面板；此座位声明私有子槽 `session-manager.split.conversation` |
| `session-manager.split.conversation` | 单占（由分屏 `main` 座位声明） | `SplitConversationSurface` | 每个窗格里的原生 `conversation.content` 内嵌会话 |
| `shell.overlay` | `…dock` | `Dock` | 右侧雷达抽屉 |
| `shell.overlay` | `…sessiondock` | `SessionDock` | 右侧会话坞 |
| `shell.overlay` | `…dockfab` | `PinCurrentButton` | 右下角固定 / 取消固定当前会话按钮 |
| `shell.overlay` | `…tabs` | `WorkspaceTabs` | 顶部标签栏 |
| `shell.overlay` | `…palette` | `SessionPalette` | `Ctrl+F` 悬浮搜索（未归档会话） |
| `shell.overlay` | `…treePopup` | `SessionTreePopup` | `Alt+Shift+T` 会话树弹窗（复用侧栏的 `PiTreeView`，分屏时跟随聚焦窗格） |
| `shell.overlay` | `…relay` | `RelayDialog` | 会话接力编辑器 |
| `conversation.session.header.utilities` | `session-manager.split` | `SplitEntryButton` | 会话标题栏右侧的分屏图标 |
| `sidebar.right.pane.tab` | `dsh-session-manager.tree` | `TreePanel` | 右侧栏的"会话树 / Git"页签（pi 风格条目树与私有 Git 树切换） |

`shell.overlay` 是个特殊插槽：它悬在整个界面之上，适合做标签栏、抽屉、对话框这类"浮层"。这也是为什么标签栏用 `position: fixed` 就能贴在顶部。

**`occupySeat()` —— 一个真实的工程坑，值得细读。**

`apply()` 里注册插槽没有直接调 `slots.register()`，而是绕了一层 `occupySeat()`。原因写在它的注释里：**插件热重载时，新代码会在旧代码卸载前就执行**，此时同一个"座位"还被上一个实例占着，`register()` 会抛"这个 key 已经有人了"。而插槽系统一旦注册失败，会**永久**放弃这个座位 —— 结果就是右侧栏一直显示"还没有能看这类内容的东西"，只能刷新页面才能恢复。

`occupySeat` 的对策是：

1. 注册前先查 `entriesOfSlot(seat)`，发现已被占就不抢，**等**；
2. 订阅这个座位的变化（`slots.subscribe`），等旧实例卸载释放后，下一次变化时再注册；
3. 用一个 `busy` 标志防止"注册过程本身触发通知 → 又进一次 settle"的递归；
4. 返回一个 disposer，插件卸载时停止等待并释放自己占的座。

这段代码有 50 多行只为解决一个竞态，是个很好的例子：**真实的框架代码，大部分注释都在解释"为什么不能写得更简单"**。

同一个坑在"工作区右键菜单"（`mountWorkspacePinMenu`）和"右侧栏页签类型"（`mountTreePanel`）里各出现一次，用的是同一套"失败后等 300 ms 重试，最多 20 次"的策略。

---

## 3. 构建：为什么这个项目没有打包器

`package.json` 的 `main` 指向 `lib/index.js`（宿主半边，源码可直接跑），而浏览器半边的 `lib/client.js` 是**生成**的：

~~~bash
node scripts/build-client.mjs
~~~

这个脚本只有 67 行，核心逻辑是"按固定顺序把 6 个文件拼起来，外面套一层 ModuleLoader 壳"。它的做法很朴素：

~~~js
function stripExports(source) {
  return source.replace(/^export\s+/gm, '');   // 把 export 关键字删掉
}

const bundle = [
  'window.__ModuleLoader__.load({ id: "dsh-session-manager", factory: (require) => {',
  '  const React = require("react");',
  '  const { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } = React;',
  '  const h = React.createElement;',
  core, styles, workspaceStyles, controller, ui, workspaceUi,   // ← 六个文件原样拼进来
  '  exports.apply = apply; exports.inject = inject;',
  '}});',
].join('\n');
~~~

**为什么可以不用打包器？** 因为整个插件只依赖一个外部包：React。它在壳里用 `require('react')` 拿一次，其余全是自己写的代码。没有 npm 依赖树，就不需要模块解析、tree-shaking、代码分割这些功能，拼接就够了。

**这个做法的代价（也是你改代码时要小心的点）：**

1. **顺序有意义。** 拼接顺序是 `core → styles → workspace-css → controller → ui → workspace-ui`。因为都是顶层 `const` / `function`，后拼接的能看见先拼接的。如果你在 `core.mjs` 里用了一个只在 `ui.js` 里定义的函数，运行时会 `ReferenceError`。
2. **名字会撞。** 六个文件共享同一个作用域，没有模块隔离。两个文件里都写 `function format(...)`，后一个会**静默覆盖**前一个。这是这套方案最大的隐患 —— 加函数名之前先全局搜一遍。
3. **只有前四个文件被剥掉 `export`。** `ui.js` 和 `workspace-ui.js` 是**原样**拼进去的，所以这两个文件里**不能**写 `export`（写了就语法错误）。它们靠"顶层声明自动可见"来互相调用。
4. **改了源文件必须重新构建。** 直接改 `lib/client.js` 会在下次 `pnpm build` 时被覆盖 —— 记住 `lib/client.js` 是产物，**不要手改**。

---

## 4. 逐文件详解

### 4.1 `src/core.mjs` —— 内核（3125 行，无依赖纯函数）

**定位**：整个插件的地基。没有 import、没有 React、没有 DOM、不读系统时间（时间靠参数传进来）。所有函数要么返回新值，要么就地改传进来的普通对象，不做 I/O。只有最底部两个 localStorage 小工具。

因为够"纯"，它同时被两个消费者使用：被拼进浏览器包，被 `test/core.test.mjs` 直接 import 做单元测试。

**它负责六件事：**

**(1) 事件归约 —— 项目的心脏**

~~~text
宿主事件流:  turn/start → text/delta → tool/call → tool/result → turn/end …
                          ↓  reduceEvent(telemetry, event)
内部状态:    { turn: 3, step: 7, phase: 'tool', pendingCalls: {...}, turns: [...], tokens: {...} }
~~~

- `createTelemetry(row)` —— 造一个会话的"空账本"（字段见 283 行）；
- `reduceEvent(telemetry, event)` —— 一个事件进来，就地更新账本（536 行，是整个文件最长最复杂的函数）；
- `applyProjectionValues()` / `applyState()` —— 把宿主推来的"投影"和"状态"合并进账本；
- `syncPendingSince()` / `reduceEvents()` —— 批量处理与补算。

这是编程里叫 **event sourcing / reducer** 的模式：**不存"现在是什么状态"，只存"发生过什么"，状态是算出来的。** 好处是同一串事件永远得出同一个结果，可以重放、可以测试、可以补算漏掉的事件。React 的 `useReducer` 是同一个思想。

**(2) 轮次与状态推导**

- `buildTurnViews(telemetry)` → 把原始账本整理成"每一轮用户说了什么、AI 回了什么、用了什么工具、花了多少 token"的数组；
- `deriveEntry(row, telemetry, opts)` → 合成列表里要显示的那一行（状态、耗时、未读数、是否卡住）；
- `deriveStatus()` / `phaseLabel()` / `activeTool()` / `isStalledEntry()` → 状态机细节。

**(3) 轮次 diff（只展示，不再用于写回）**

- `parsePatchBlocks()` / `toolChangeSummaries()` / `collectRoundChanges()` → 从工具调用里抽出"这一轮改了哪些文件、加减多少行"；
- `lineDiff(oldText, newText)` → 自己实现的行级 diff；雷达/Diff 卡片仍用，宿主 `api/changes.summary/diff` 补充命令改动的统计；
- `planRevert()` 与所有 `invert/invertible/reason` 反向编辑数据已删除；文件恢复由隔离的私有 Git 快照负责，见 `lib/git-snapshots.js`。

**(4) 分支森林与会话树**

`branchForest()` / `branchSubtreeIds()` / `branchFindNode()` / `branchSubtreeSize()` 先把 DSH 的 fork/子代理会话整理成会话森林。`collectConversationNodes()` 只抽取人类 user 消息和每轮 `turn/end` 时落定的最新带文本助手回复（工具调用、工具结果、推理块和过程消息都被跳过）；`mergeConversationNodes()` 合并尾部刷新并让同轮的新最终回复替换旧缓存；`buildConversationTree()` 把子会话继承的前缀解析到父会话已有的条目上，只把 fork cut 之后的新条目挂成兄弟分支，并标出当前会话的叶子与 active path；`flattenPiTree()` 做筛选、搜索、折叠与连接线行展开，供 `PiTreeView` 渲染。`rewindNeighbor()` 根据带 `kind: 'rewind'` 的分支记录找到当前会话的旧/新分支，供「回到旧分支 / 回到新分支」提示条使用。用户书签存在 `dsh.sessionRadar.v1.treeLabels`。

**(5) 归档策略**

`normalizeArchivePolicy()`（把用户输入夹到 1–3650 天）、`archiveCandidates()`（哪些该归档）、`deleteCandidates()`（哪些该删）、`daysBetween()`。策略本身是纯函数，controller 只负责按时间调用它。

**(6) 分屏布局数学**

`splitColumns()` / `normalizeSplitRatios()` / `resizeSplitRatios()` / `splitRatiosAreEven()` / `moveInList()` / `SPLIT_TRACK_MIN = 0.12`。拖动分隔条时，是这些函数在算"每列占多少比例"。

**其他值得注意的常量**：`MAX_TURNS = 200`、`MAX_TURN_TEXT = 6000`、`MAX_ROUND_CHANGES = 24`、`MAX_DIFF_LINES = 140`、`MAX_CHANGE_TEXT = 96KB` —— 都是防"一条超长消息把界面卡死"的上限。这类"防爆"常量在真实产品里到处都是。

**从这里开始学最安全**：它是纯函数，改错了单元测试立刻报。

---

### 4.2 `src/controller.mjs` —— 数据控制器（3423 行，一个 class）

**定位**：把"宿主的一堆服务 + localStorage + 定时器"包装成一个**可订阅的单一数据源**。

整个文件就是一个类 `RadarController`（373 行开始），约 130 个方法。它不返回 JSX，不碰 DOM。

**核心机制：subscribe / getSnapshot**

~~~js
class RadarController {
  constructor(ctx) { this.listeners = new Set(); /* … 读 localStorage、建各种 Map 缓存 */ }
  getSnapshot() { /* 见 buildSnapshot() */ }
  subscribe(callback) { this.listeners.add(callback); return () => this.listeners.delete(callback); }
  publish() { for (const l of this.listeners) l(); }   // 通知所有订阅者"数据变了"
}
~~~

这三个方法正好是 React 官方 hook `useSyncExternalStore` 要求的接口。所以界面那边只要一行：

~~~js
function useRadar(controller) {
  const subscribe = useCallback(cb => controller.subscribe(cb), [controller]);
  const read = useCallback(() => controller.getSnapshot(), [controller]);
  return useSyncExternalStore(subscribe, read, read);
}
~~~

**这就是"不用 Redux 也能有全局状态"的标准做法**，值得单独记住。数据活在 React 之外，React 只是订阅者。

**它管的数据从哪来：**

| 来源 | 拿到什么 | 相关方法 |
| --- | --- | --- |
| `ctx.sessions` | 会话目录（有哪些会话、标题、cwd、是否运行中） | `syncRoster()` |
| `ctx.remote` / `remote.session` | token、上下文占用、计划、事件流 | `ensureWatch()` / `runEventStream()` |
| `ctx.workspaces` | 工作区分组、归档状态 | `syncWorkspaces()` |
| `localStorage` | 用户偏好、固定顺序、分屏布局、归档账本、分支记录 | 文件顶部 8 个 `STORAGE_KEYS` + 一组 `loadXxx()` |
| 宿主 HTTP 路由（经 `lib/index.js`） | 删除归档、隔离 Git 快照状态/树/详情/恢复 | `deleteArchivedSessions()` / `gitRequest()` / `loadGitStatus()` / `loadGitTree()` / `loadGitDetails()` / `setGitEnabled()` / `restoreGitCommit()` |

**localStorage 的 8 个键**，全部在 `dsh.sessionRadar.v1.` 前缀下（`STORAGE_KEYS`，第 10 行）：

~~~text
dsh.sessionRadar.v1.pins            固定的会话 id 顺序
dsh.sessionRadar.v1.workspacePins   置顶的工作区
dsh.sessionRadar.v1.unread          未读标记
dsh.sessionRadar.v1.prefs           设置页的所有开关
dsh.sessionRadar.v1.activity        统计页的活动账本
dsh.sessionRadar.v1.branches        分叉 / 分支记录
dsh.sessionRadar.v1.archive         归档账本（归档时间、上锁名单）
dsh.sessionRadar.v1.split           分屏布局（窗格 id、列数、比例）
~~~

版本号 `.v1.` 是**升级策略**：将来格式变了，换成 `.v2.` 就能让旧数据自然失效，不用写迁移代码。

**`pins` 的保留规则**（1.8.1 修的一个坑）：固定列表是"读者的意图"，不是会话目录的投影。冷启动时 `syncRoster()` 拿到的是一份 `phase: 'pending'` 的空目录，用它裁剪 `pinOrder` 就等于每次重启把固定全清掉，下一次点固定还会把清空后的结果写回 storage。因此现在只有**`phase === 'ready' && 目录非空**的目录才会调 `retireMissingPins()` 淘汰它确实不再带的 id；归档不影响这份记录，只在 `buildSnapshot()` 里把 `entry.pinned` 投影成 false（取消归档后标签自己回来）。

同一类坑在 1.9.0 又清了两处，规则可以记成一句话：**目录/归档集没到齐之前，任何"推导出来的真相"都不许覆盖存储里的记录。**

| 位置 | 旧行为 | 现在的门 |
| --- | --- | --- |
| `ensureSplitSessions()` | 用空目录裁剪 `split.ids`，每次重启清空分屏，下一次 `persistSplit()` 把空布局写回 | `rosterPhase === 'ready' && rows.size > 0` 才裁剪 |
| `reconcileArchiveStamps()` | 归档集还是空的时候就当成"全部被恢复"，删掉归档时间，下次又重打——归档永远到不了保留期 | `workspacePhase === 'ready'` 才动作；工作区订阅一落地就立刻对账 |
| `syncRoster()` 的未读清理 | 加载中的空目录顺手删掉 `unread`，重启后"待验收"角标消失 | 只有 `phase === 'ready'` 才清 |

**性能设计（这是本文件最值得学的部分）**

- `publishSoon()` / `publish()` —— 发布**去抖**。多个数据源同时更新时只通知一次，避免一秒钟重渲染几十次；
- 各种 `Map` 缓存：`rows`、`telemetry`、`watches`、`treeRounds`、`treeViews`、`workspaceSummaryCache`、`workspaceDiffCache`……昂贵的东西（读历史、算 diff）只在第一次需要时算，之后复用；
- `TREE_ROUNDS_MAX = 6` —— 同时只保留 6 个会话的树缓存，最近访问的 3 个会话保留 90 秒；
- `CHANGE_LOG_MAX = 3000` / `CHANGE_LOG_BYTES = 2MB` —— 改动记录的硬上限，防止长会话把内存吃光；
- `ROUND_PAGE_SIZE = 400` —— 每次从宿主读 400 条历史，读完再读下一页，不一次拉全部。

`buildSnapshot()`（3256 行）是"出口"：把内部所有 Map 整理成一个普通对象，交给 React。**理解了这个方法的返回值，就理解了界面能拿到什么。** 改界面之前先看它。

**为什么单文件 3400 行不拆？** 因为它是一个"状态机"，字段和方法高度互相依赖，拆开反而要靠参数互相传递。这是真实项目里常见的取舍 —— 文件里也按职责分了区（如 2546 行的 `// ---- conversation tree ----`）。

---

### 4.3 `src/ui.js` —— 雷达界面 + 插件入口（3770 行）

**定位**：这个文件有两个身份 —— 一部分是"会话雷达"这套界面的组件，另一部分是**插件的浏览器端入口**（`apply` 函数在这里）。

**入口部分**（文件末尾 3259–3769 行，最重要）：

- `installRadarStyles()` —— 注入 CSS。注意它的热重载处理：不是"有就跳过"，而是**原地更新已有 `<style>` 的 textContent**。否则热重载后新 CSS 永远不生效（旧标签还在，新规则进不来）。注释明写了这个坑。
- `occupySeat()` —— 见 2.3。
- `mountWorkspacePinMenu()` —— 往宿主工作区右键菜单插一项。
- `apply(ctx)` —— 前面 2.2 讲的 6 步注册流程。

**组件部分**，按界面分区：

| 区域 | 主要组件 | 说明 |
| --- | --- | --- |
| 基础零件 | `Icon`、`IconButton`、`Badge`、`Progress`、`Meter`、`Stat`、`SectionHeader` | 全站复用的最小单位。`Icon` 是一个手写的 SVG 图标字典（96 行起），没有图标库依赖；1.7.0 起页签、卡片按钮、接力行、详情页脚一律走 `IconButton`（34px 命中区，卡片头 30px） |
| 点击语义 | `openOrDetail(props, id)` | 1.7.0 起所有卡片 / 行 / 历史 / 用量卡的**主点击**都走它：宿主给了 `onOpen` 就进那个会话，没有才退回 `onSelect` 打开侧边详情；眼睛图标才是显式的「看详情」入口 |
| 右侧雷达抽屉 | `Dock`、`SessionRow`、`SearchResultsPanel`、`DetailPanel`、`PrefsMenu`、`PrefsSidebar` | `Dock` 是主容器 |
| 详情面板 | `DStat`、`CurrentState`、`PlanSection`、`DeliverablesSection`、`OutputSection` | 单会话的全部细节 |
| 会话树与 Git 树 | `SessionTree`（即 `PiTreeView`）、`PiTreeRow`、`GitTreePanel`、`TreePanel`、`SessionTreePopup`、`SessionTreeSection` | 用户消息与每轮最终回复 + 回退按钮、旧分支提示条 + 书签/筛选/折叠；私有 Git 时间线、diff、启用开关与恢复确认；子代理分区；`SessionTreePopup` 是快捷键打开的同一棵树的弹窗（`ui.treePopup`） |
| 雷达主页面 | `RadarPage`、`PageLiveView`、`SessionCard`、`DetailPanel` | 中间区域的"卡片矩阵" |
| 工作区页 | `WorkspaceBoard`、`WorkspaceCard`、`HistorySessionCard`、`BulkBar` | 按工作区分组 + 批量操作 |
| 统计页 | `ActivityView`、`UsageView`、`SignalTiles`、`CostStrip` | token / 耗时 / 模型分布 |
| 通用对话框 | `ConfirmDialog`、`SortSelect`、`FilterSelect` | — |

**前端概念速查（针对没有前端经验的人）：**

- `function Foo(props) { return h('div', {...}, children) }` —— 这就是 React 函数组件。项目没用 JSX（也就是没有 `<div>` 那种写法），而是直接调 `React.createElement`（简写成 `h`），因为这样可以**不经过任何编译**就被浏览器执行。JSX 只是 `h(...)` 的语法糖。
- `useState` —— 组件自己的状态，变了会重渲染；
- `useMemo` —— 记住一个计算结果，依赖没变就不重算；
- `useRef` —— 存一个不触发渲染的"盒子"（存 DOM 节点、计时器 id）；
- `useEffect` —— 副作用（订阅、计时器、DOM 操作），返回的函数是清理函数；
- `React.memo(Component)` —— 只有 props 变了才重渲染。分屏里每个窗格都包了 `memo`，否则一个窗格的计时器会拖着 6 个窗格一起重画。

---

### 4.4 `src/workspace-ui.js` —— 窗口系统（2247 行）

**定位**：浏览器式的窗口外壳 —— 顶部标签栏、右侧会话坞、分屏监控、`Ctrl+F` 悬浮搜索、归档设置；文件恢复界面已移到 `ui.js` 的 `GitTreePanel`。

| 组件 | 作用 | 值得学的点 |
| --- | --- | --- |
| `WorkspaceTabs` | 顶部标签栏 | 拖动排序、中键取消、`+` 搜索固定 |
| `SessionDock` / `PinCurrentButton` | 右侧会话坞 + 固定当前会话按钮 | 四页签（会话 / 分屏 / 接力 / 归档），图标＋短标签＋各自计数、拖动调宽度（双击还原 352px）、`Esc` 收起、页签选择记住；会话页把活跃与固定放在一栏里，用 `.dsr-ws-grouphead.is-divider` 的横向分割线分开，活跃行按「等你 → 卡住 → 在跑 → 其余」排、固定行可拖动排序、同一会话只出现一次；顶部 `.dsr-ws-dock__filter`（搜索框＋四个状态片）；行首 3px 状态轨由 `wsRing(entry)` 决定（run / stalled / review / wait / idle），点行进会话、行尾三个图标是分屏 / 上锁 / 固定；按钮单击切换固定，角标计数，灯点报告运行 / 待验收 |
| `SplitWorkspace`（`src/split-ui.js`） | 分屏面板主容器 | **只有 grid + 分隔条，没有任何头部 / 工具条 / 底栏**；列 / 行比例持久化、按可读宽度自动降列（`useSplitFit`）。管理动作（加格、换会话、换序、单屏、宽 / 高、移出、等宽、列数）全在会话坞「分屏」页签。焦点变化只调用 `controller.activatePane(id)` 标记已读（窗格自己已 retain，不再额外预热第二份引用），**绝不调用 `ctx.uiWorkspace.openSession()` 或 `controller.openSession()`**：前者会选回普通会话面板并立刻卸载分屏，后者还会清掉 `split.view`。原生输入框由各窗格自己的 `SessionProvider` 绑定，发送目标不依赖宿主当前会话 |
| `WsSplitPresets` / `WsPresetCard` / `WsPresetGlyph` | 布局预设画廊（会话坞「分屏」页签） | 五套内置布局 + 自己存的；预设只存**位置**（第几个窗格跨几列几行）和轨道比例，不绑会话 id，所以对任意窗格数量都能重新贴合；点卡片按当前窗格补齐并按预设排版，把标签栏的会话拖到卡片上则"这个会话 + 这个版式"一步到位；拖分隔条 / 改跨度 / 改列数都会清掉"当前预设"标记 |
| `SplitPane` | 单个窗格外壳 | 只负责网格位置、焦点、方向键 / 单屏 / Esc 键盘语义与 `aria`，内部挂 `SplitConversationHost`；`memo` + 标量 props，不再接收轮次摘要或状态彩条 |
| `SplitConversationHost` / `SplitConversationBoundary` | **窗格里的真会话挂载器** | `useConversationReference` 按窗格 `retain` 一个会话并释放；`SessionProvider` 显式绑定该引用，在私有会话子槽内渲染 `SplitConversationSurface`。加载、打开失败或原生工厂不可用时只显示主题化的提示与重试，**没有自绘消息降级**；边界把异常限制在单格 |
| `SplitConversationSurface` | **原生会话工厂调用者** | 作为私有子槽占用者拿到宿主标准 hooks 与 `renderFactorySlot`，按官方内嵌会话算法计算 `phase/hero`，调用 `renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero, onWorkspaceSelected })`，不传本地 `slots` 覆盖，保留原生视图选择 |
| `SessionPalette` | `Ctrl+F` 悬浮搜索 | 只有打开标志放在控制器里（`ui.paletteOpen`），输入与高亮行走组件本地 state，所以打字不会重新发布整个雷达；`fuzzyHit()` 是纯函数（前缀 0 / 词首 1 / 包含 2 / 子序列 20+跳字，单字只认字面），`paletteScore()` 按字段加权（标题 0、工作区 3、状态 5、动作 6）并把空格分开的多个词按与关系累加；`@工作区 文本` 由 `paletteQueryOf()` 拆开，范围本身也走 `fuzzyHit`，范围内的词只看标题 / 状态 / 动作（`PALETTE_SCOPED_FIELDS`）；`@Act` / `@Pin` 是功能筛选词（`paletteFilterOf()`），按 `wsTabActive()` 与 `entry.pinned` 过滤，引号范围 `@"Act"` 强制按字面工作区；`paletteScopeSuggestions()` 把功能筛选和 `paletteWorkspaces()` 提供的工作区一起列在选择器里；`Alt+P` 切换高亮行固定，固定行可拖动并经 `reorderPinOnto()` 调整固定顺序；最多渲染 40 行，归档会话一律不参与 |
| `WsRelayRow` / `RelayDialog` | 会话接力 | 每行一条接力；编辑器用 seed 派生表单，不靠 effect 填表 |
| `SplitSettings` / `ArchiveSettings` | 设置页两组 | 表单 + 持久化 |
| `WsRoundDiff` / `WsDiffFiles` / `WsDiffFile` | 逐轮 diff 展示 | 折叠、按文件名搜索、按需加载行级差异 |

**关键专题：分屏 = 原生内嵌会话 + 分割线**

分屏不提供自己的消息界面，管理动作全在会话坞。`src/split-css.mjs` 只给外壳加样式：面板、网格、窗格沿用宿主 `--dsw-alias-bg-base` 等主题 token，原生组件内部不被插件覆盖；只有分隔条、焦点描边、加载 / 错误提示属于插件。旧版「全透明共享壁纸」和自绘摘要卡样式已删除，浏览器测试改为断言每格挂载原生 `conversation.content` 内嵌工厂、保留原生消息 / 工具 / 输入区，且旧 feed / 折叠卡片不存在。定位到会话列左侧的浮层（标签栏、固定按钮）仍用 `useHostSidebarVar()` 量出的 `--dsr-center-left` / `--dsr-sidebar-w` / `--dsr-center-top`，由真实宿主列的 `ResizeObserver` 驱动。

**历史读取优先级**：分屏打开时 `prepareSession` 只确保窗格有 telemetry 行；运行中的会话走已有的单一 watch（同一份事件流同时提供历史与实时更新）。空闲窗格不预取插件自己的 `remote.session.events(maxMessages: 180)` 和元数据，避免这些重复请求排在宿主原生会话的 `events(maxMessages: 500, turnWindow)` 前面。原生 `reference.ready` 之后才在浏览器空闲时用 `ensurePaneHistory` 后台补齐该窗格的 telemetry 历史；打开窗格抽屉、右侧会话面板或切换回雷达概览时也会按需读取，读取失败不会标记为已加载，下次打开可重试。

**关键专题：在分屏里提问与聚焦**

每个窗格都是宿主自己的原生会话内容区（见下一节），所以输入框、附件、审批、模型选择本来就在，而且输入框绑定在自己的 `SessionProvider` 上。`focusSplitPane()`（`ui.js`）从会话坞、标签栏或快捷键进入某格时调用 `focusPane(id)` 记住焦点、`revealPane(id)` 在单屏模式下放回这一格、`activatePane(id)` 标记已读与预热。窗格点击、输入或获得焦点时 `SplitPane` 也只调用 `focusPane(id)`；`SplitWorkspace` 的 effect 在焦点变化时调用 `activatePane()`。**这条路径绝不能调用任何 `openSession()`**：`ctx.uiWorkspace.openSession(id)` 会导航回普通会话面板（宿主据此卸载 `main#session-manager.split`），`controller.openSession(id)` 还会把 `split.view` 置 false，表现就是点分屏跳到别的会话且看不到分屏。原生输入框各自绑定 `SessionProvider`，所以不需要也不应该切换宿主当前面板。

**关键专题：布局预设**

预设存在 `dsh.sessionRadar.v1.splitPresets`，结构是 `{id, name, columns, tracks, rows, spans[{index, c, r}]}`：只记"第几个窗格跨几列 / 几行"和轨道比例，不记会话 id。应用时用 `splitPresetSpans()` 按当前窗格重新贴合，窗格比预设画的列数少时列数会被压到窗格数（两格用三栏版式就是一行两个，而不是中间空一格）；单格的版式等价于 `auto`，存 0。

**关键专题：分屏窗格为什么能显示"真正的会话"？**

这是整个插件技术上最巧的地方。一般插件做到"并排看几个会话"，只能显示摘要卡片 —— 因为会话界面里的输入框、工具卡片、审批按钮都属于**宿主自己的组件**，还依赖一堆只有宿主内部才有的插槽和会话上下文。

重写后的接线完全照宿主官方的内嵌会话方式，分三层：

~~~js
// 1. 分屏自己的 main 座位声明一个私有会话作用域子槽
register('main', {
  name: 'main', key: 'session-manager.split',
  children: { 'session-manager.split.conversation': { kind: 'single', scope: 'session', inject: { openWorkspace } } },
}, SplitWorkspace, () => ({ controller }));
register('session-manager.split.conversation', { name: 'session-manager.split.conversation' }, SplitConversationSurface)

// 2. 每个窗格 retain 自己的会话（带 conversation facet），用宿主 SessionProvider 绑定
sessions.retain(id, { source: 'sessionSplit', facets: { conversation: true } })
h(props.SessionProvider, { session: reference }, h('div', { className: 'dsr-split-pane__slot' }, props.renderSlot(SPLIT_NATIVE_SLOT, {})))

// 3. 私有子槽的占用者用宿主标准 props 调官方可复用工厂，内嵌呈现
props.renderFactorySlot('conversation.content', {
  variant: 'embedded', phase, hero, onWorkspaceSelected: props.openWorkspace,
})
~~~

- 只有声明了非 root 作用域的子槽，宿主 `ui-renderer` 才会在 `standardKit` 里给这个座位下发 `SessionProvider` 与绑定的 `renderSlot`。此前分屏没有声明子槽，导致两个 prop 都不存在，界面退回插件自绘的摘要卡；现在私有子槽是插件自己声明的，**不重复声明宿主的 `main.conversation`**。
- `retain` 必须带 `facets: { conversation: true }`，否则 `ui-conversation` 的绑定不会保持事件订阅，窗格拿不到完整实时会话。引用随窗格卸载 `release()`；`ready` 拒绝、`retain` 抛错或宿主缺少能力时只显示提示与重试。
- `variant: 'embedded'` 是宿主 `ui-subagent` 侧栏会话同款的官方内嵌呈现：原生消息、思考、工具卡、审批、流式输出、输入框和主题都在，但使用内嵌宽度规则、不接管主会话标题栏。`phase/hero` 的计算与官方 `ConversationSlotPanel` 一致；不传本地 `slots` 覆盖，所以原生视图选择保持宿主默认行为。
- 插件**不再包含任何自定义消息渲染**：`WsTurnPreview`、最近四条 `turns.slice(-4)` 预览、`dsr-split-turn*`、`dsr-split-pane__feed` 与降级 feed 已从源码和样式中删除。`SplitConversationBoundary` 只隔离单格异常并显示错误/重试，`SplitBoardBoundary` 兜住整板错误。

**性能约束**：`SplitPane` 与 `SplitConversationHost` 都包了 `memo`，只传标量 / 稳定引用，不把遥测对象或轮次数组传给窗格；原生会话自己订阅自己的快照，流式输出不会导致整板重画。旧的 `PaneClock` 与每秒驱动外壳的逻辑随重写移除。

---

**会话接力引擎（`controller.mjs`）**：数据在 `normalizeRelay`（`core.mjs`），运行时是一台小状态机 —— `idle → drafting → delivering → done | error`。

- 触发：`finishSession()` 调 `fireRelays(id, 'done')`；`markRead()` 调 `fireRelays(id, 'review')`（后者只认已经结束的轮次，正在跑的会话被打开不算验收）。
- 去重：每条接力记 `lastTurn`，同一轮永远不会触发两次；`mode: 'self'` 投递前先把 `lastTurn` 抬到下一轮，避免自己喂自己形成死循环。
- 投递：`sendPrompt()` 走宿主的 `remote.session.prompt({ mode: 'queue' })`，跨会话也是同一条路；指定模型时先 `remote.session.selectModel()` 再投递，失败只记错误不阻断投递。
- 代写：`handoff` 的接力先给上游会话发 `relayDraftPrompt()`（含用户规范），`pumpRelays()` 在轮询里等那一轮结束（见过 busy、轮次前进、或 120s 超时三选一），再从 `telemetry.lastText` 抠出正文转投；所以 `lastText` 的上限被放宽到 6000 字符（快照里仍只带 400 字预览）。

### 4.5 `src/styles.mjs` + `src/workspace-css.mjs` —— 两套 CSS（1194 + 822 行）

**为什么是 `.mjs` 里的字符串？** 还是"没有打包器"的代价：没有 CSS 加载器，所以 CSS 只能写成导出的模板字符串，运行时注入 `<style>`。

~~~js
export const RADAR_CSS = `
.dsr-dock { position: fixed; ... }
`;
~~~

两个文件的分工：

| 文件 | 管什么 |
| --- | --- |
| `styles.mjs` → `RADAR_CSS` | 雷达抽屉、总览页、会话树、设置页 |
| `workspace-css.mjs` → `WORKSPACE_CSS` | 窗口系统：标签栏、会话坞、分屏、归档 |
| `styles.mjs` 末尾 | `dsr-pi__*` 与 `dsr-git__*`：pi 风格条目树、私有 Git 时间线与恢复确认 |

**改样式前必须知道的一条：这两张表是有先后顺序的。** 构建时 `RADAR_CSS` 先注入、`WORKSPACE_CSS` 后注入，所以**针对会话坞、标签栏、分屏、固定按钮的覆盖规则必须写在 `workspace-css.mjs` 末尾**（同选择器、同权重时后者胜）；写进 `styles.mjs` 会被前面的基础规则吃掉，看起来"改了没生效"。同理，页面级控件（卡片、行、页签、图标按钮）的基础尺寸写在 `styles.mjs` 的 `/* ---- hit areas` 一段，窗口级控件的尺寸写在 `workspace-css.mjs` 的 `/* ---- chrome sizes` 一段。

**CSS token 体系（学 CSS 从这里入手最值）**

项目不写死颜色，全部走两层变量：

~~~css
/* 第一层：宿主主题变量（宿主提供，随主题变化） */
/* --dsw-alias-brand-primary, --dsw-alias-bg-layer-1, --dsw-alias-label-primary … */

/* 第二层：插件自己的别名（插件声明一次，全站用它） */
:root, body {
  --dsr-accent: var(--dsw-alias-brand-primary);
  --dsr-bg:     var(--dsw-alias-bg-layer-1);
  --dsr-text:   var(--dsw-alias-label-primary);
  --dsr-line:   var(--dsw-alias-border-l2);
}

/* 第三层：组件里只用 --dsr-* */
.dsr-tabbar { background: var(--dsr-bg); border-bottom: 1px solid var(--dsr-line-soft); }
~~~

**为什么要多这一层别名？** 因为它把"这个颜色在语义上是什么"和"它在主题里是哪个值"解耦了。宿主的变量名是 `--dsw-alias-*` 这种通用名，如果全项目直接用它，以后换主题或换宿主版本，几百处都要改；有了 `--dsr-*`，只改 `:root` 那十来行。这是设计系统里叫 **semantic alias** 的做法。

浅色 / 深色不需要写媒体查询 —— 宿主在 `<body data-ds-dark-theme>` 上切换整套 `--dsw-*` 变量，插件自动跟着变。

**命名规范**：类名统一 `dsr-` 前缀（避免和宿主的类名撞车），结构是 BEM 风格 —— 块 `.dsr-dock`、元素 `.dsr-dock__head`、状态 `.is-focused` / `.is-running` / `.is-solo`。

**布局**：分屏用的是 `display: grid` + 显式 `gridColumn` / `gridRow`（第 1141 行），并且**把分隔条也当成一个网格轨道** —— 所以窗格和分隔条共用同一套 template，拖动就是改 template 的比例。这是 CSS grid 的一个漂亮用法，值得对着 `// ---- custom layout ----`（1288 行）读。

**动效**：全项目只有十几个 `@keyframes`，并且两个文件里都跟着 `@media (prefers-reduced-motion: reduce)`（`styles.mjs` 有 7 处、`workspace-css.mjs` 有 12 处）。

~~~css
@media (prefers-reduced-motion: reduce) {
  .dsr-xxx { animation: none; transition: none; }
}
~~~

另外动效只动 `transform` 和 `opacity`（不动 `width` / `top` 这类会触发重排的属性），这是浏览器渲染性能的基本功。

---

### 4.6 其他文件

| 文件 | 作用 |
| --- | --- |
| `lib/client.js` | **构建产物**（约 800 KB）。不要手改，改源码后重新 build |
| `lib/index.js` | 宿主半边源码（299 行），见 2.1 |
| `lib/types/*.d.ts` | 手写的类型壳，只有 5 行，给 IDE 一个模糊的导出形状 |
| `package.json` | 关键字段：`dsh.engines`（要求 DSH 版本范围）、`dsh.bundle.patch`、`dsh.client.inject`（浏览器端要注入的宿主包）、`scripts`（build / harness / shots / verify / test） |
| `cordis.patch.yml` | 插件挂载清单：告诉宿主"把我这个名为 `dsh-session-manager` 的插件插进去" |
| `icon.svg` | 插件图标 |
| `.gitignore` | 忽略 `node_modules/`、`test/tmp/`、`test/*-harness.html`（生成物）、`.local/`、`outputs/` 等 |
| `README.md` | 用户文档（中英双语）+ 更新日志 + 安装方式 |
| `docs/ARCHITECTURE.md` | 本文 |

---

## 5. 测试与开发工具

### 5.1 单元测试 `test/*.test.mjs`（89 个用例）

用 Node 内置的 `node:test`，没有 Jest / Vitest 依赖：

~~~bash
node --test --test-isolation=none test/core.test.mjs test/entry-seats.test.mjs test/tree-performance.test.mjs
~~~

| 文件 | 测什么 |
| --- | --- |
| `core.test.mjs` | 内核纯函数：事件归约、轮次、diff（仅展示）、pi 风格条目树、归档策略、分屏比例 |
| `git-snapshots.test.mjs` | 真实临时 Git：工作区逐轮提交/去重/停用重启用、与用户 `.git` 和 `GIT_*` 环境隔离、私有目录嵌套、恢复备份、宿主路由与 `turn/end` 事件 |
| `entry-seats.test.mjs` | 注册行为：插槽座位抢占、热重载重试、快捷键、工作区菜单、各种"宿主没有某服务"的降级 |
| `tree-performance.test.mjs` | 会话树的读取次数与缓存复用（"冷启动读 6 页、返回时不重复请求"这类断言） |

> `--test-isolation=none` 让所有测试文件跑在同一个进程里。默认的隔离模式会给每个文件 spawn 子进程，在某些受限环境（比如禁止管道通信的沙箱）会因为 `spawn EPERM` 直接失败。这不是项目 bug。

读 `entry-seats.test.mjs` 特别有收获：它用**假的 ctx**（自己造一个只有 `slots`、`sessions` 的对象）来测插件注册逻辑，这是"把依赖注入做对了才测得动"的活教材。

### 5.2 假数据预览台（最有用的开发工具）

因为插件必须寄生在宿主里，单独调界面就需要一个"假宿主"。项目自己造了一个：

~~~bash
node scripts/build-client.mjs && node scripts/build-chrome-harness.mjs
# 然后浏览器打开 test/chrome-harness.html
~~~

它是怎么工作的：

~~~text
test/visual-harness.template.html   空壳模板（占位符 __TOKENS__ / __RADAR_CSS__ / __HARNESS_CSS__ / __SCRIPT__）
test/visual-tokens.css              把宿主的 --dsw-* 变量"手抄"一份，脱离宿主也有主题
test/visual-harness.css             预览台自己的样式
test/chrome-harness.css             预览台的布局 / 背景补充
test/chrome-harness.js              造一份假快照，按 ?mode= 挂不同组件（tabs|dock|split|settings|tree|git|all）
test/visual-state.json              假的 controller 快照数据（会话列表、轮次、diff、模型…）
test/vendor/react*.js               本地 React，离线可用
        ↓ build-chrome-harness.mjs 把上面全部内联
test/chrome-harness.html            一个自包含的 HTML（约 350 KB），双击就能看
~~~

它还支持 `?theme=dark` 切深色、`?diffs=1000` 造大量 diff 压性能。**改 CSS 时这是你唯一的快速反馈手段** —— 改源码 → 重跑 build 脚本 → 刷新页面。

### 5.3 浏览器交互验证 `scripts/*.mjs`

用 Playwright（通过项目外的 `opencu` 隔离浏览器）真的点一遍界面：

| 脚本 | 检查什么 |
| --- | --- |
| `verify-chrome.mjs` | 主验证：标签栏灯环、会话坞（合并后的会话页：分割线、去重、筛选、状态片、折叠）、分屏（透明面板 + 分隔条拖拽 / 双击等宽、无面板 chrome）、设置、会话树（筛选/折叠/书签/回退）、Git 树（详情/恢复确认/工作区启用开关）、卡片切换器、固定当前会话按钮、会话管理器（雷达 / 接力分区）、接力、窄屏 |
| `verify-interactions.mjs` | `Ctrl+F` 悬浮搜索的键盘闭环（叫出、输入即筛、`Enter` 进入、`Esc` 取消）、分屏只有分隔线的契约、坞内换会话与拖动换序 |
| `verify-tree-performance.mjs` | 1000 轮历史的增量挂载、浅色 / 深色 / 窄屏 |
| `verify-diff-browser.mjs` | 逐文件 diff 的渲染 |
| `perf-chrome.mjs` | 性能测量 |
| `shots-chrome.mjs` / `shots-docs.mjs` | 批量截图（输出到 `.local/shots/` 或 `docs/screenshots/`） |
| `browser-fixtures.mjs` | 上面共用的浏览器启动 / 等待 / 截图工具 |
| `build-client.mjs` | 拼装 `lib/client.js` |
| `build-chrome-harness.mjs` | 生成预览台 HTML |

---

## 6. 三个具体场景（走通它们，架构就懂了）

**(A) 你盯着一个正在跑的会话，界面上的耗时数字在跳**

~~~text
宿主推来事件  → controller.runEventStream() 收到
              → core.reduceEvent(telemetry, event) 更新账本（轮次 +1、工具调用入栈）
              → controller.publishSoon() 去抖后 publish()
              → useSyncExternalStore 触发重渲染
              → SessionRow / SplitPane 读到新快照
              → PaneClock 自己那一秒的计时器继续独立跳
~~~

**(B) 你回退一条对话，再单独把文件恢复到某个快照**

~~~text
在会话树点某条用户消息/最终回复旁的「回退」→ controller.rewindFromNode(sessionId, node)
   → 用户条目取 seq-1（在提问之前切），其他条目取 seq
   → controller.rewindFromTurn() → sessions.fork({ sessionId, atSeq }) 新建 DSH 子会话
   → archiveSessions([parent], { stopActivity: true, keepPins: true }) 把旧分支从 DSH 左侧栏收起
   → noteBranch(child, parent, atSeq, turn, { kind: 'rewind' }) 记下回退关系
   → openSession(child) 打开新分支；它是普通会话，会出现在 DSH 左侧栏
   → PiTreeView ensureRounds(child) → collectConversationNodes() 只读用户消息与每轮最终回复
   → buildConversationTree() 把子会话继承前缀并回父条目，只把 cut 后新条目挂为兄弟分支
   → flattenPiTree() + PiTreeRow 画出连接线、当前叶子、书签、筛选
   → 树顶提示条的「回到旧分支」→ controller.returnToBranch(old, child) 恢复旧分支、收起新分支
   → 旧分支平时仍可从会话管理器「已归档」或会话树进入

想恢复文件时，在右侧栏切到「Git」→ GitTreePanel
   → controller.loadGitStatus/loadGitTree() → POST /api/session-manager.git
        → GitSnapshots.status()/listCommits() 读取 DSH 数据目录里的私有仓库
   → 点开一个 commit → loadGitDetails() → getCommit() 返回文件列表与 unified diff
   → 点「恢复工作区到此快照」→ 确认 → restoreGitCommit()
        → GitSnapshots.restore()：先 safety 提交备份当前状态
        → git read-tree --reset -u <目标快照> 只改工作区文件
        → 追加 restore 提交 → 历史与对话都保留，工作区自己的 .git 完全没被碰
~~~

**(C) 你把一个会话拖进分屏**

~~~text
拖动结束 → controller.addToSplit(id) / setPaneSession()
        → 更新 this.split.ids，persistSplit() 写 localStorage
        → publish() → SplitWorkspace 重渲染，原生窗格由 id/title 等标量 props memo
        → SplitPane → SplitConversationHost
        → sessions.retain(id, { source: 'sessionSplit', facets: { conversation: true } })
        → 宿主的 SessionProvider(session: reference)
        → 私有子槽 session-manager.split.conversation → SplitConversationSurface
        → renderFactorySlot('conversation.content', { variant: 'embedded', ... })
          由宿主原样渲染消息、工具卡、审批、流式输出与输入框
~~~

---

## 7. 学习路线：从安全到危险

按顺序做，每步都说明了改哪、怎么验证。**前 5 步不会碰数据层，改坏了刷新就恢复。**

**第 1 步（纯 CSS，零风险）—— 改个颜色。**
打开 `src/styles.mjs`，找到 `:root` 里的 `--dsr-accent`，改成 `hotpink`。重新 build + 刷新预览台 → 强调色全变了。理解"一处改、全站变"的 token 威力。

**第 2 步（纯 CSS）—— 加一条自己的样式。**
在 `WORKSPACE_CSS` 末尾加 `.dsr-tabbar { letter-spacing: .5px; }`，看标签文字变松。理解"改 CSS 只能靠刷新预览台看效果"。

**第 3 步（读代码）—— 打开整个事件流。**
在 `src/core.mjs` 的 `reduceEvent` 里加一行 `console.log(event.type)`，打开真实 DSH 界面，看控制台的事件流顺序。**这是理解这个项目最快的办法**，比读 3000 行代码有效。

**第 4 步（改文案）—— 换中文标签。**
`src/core.mjs` 顶部的 `TOOL_LABELS` 是一张"工具名 → 中文"表，比如 `run_code: '执行代码'`。改成你喜欢的说法，重 build，界面上的工具卡片就变了。理解"UI 文案集中管理"。

**第 5 步（改常量）—— 让"疑似卡住"的门槛变短。**
`src/core.mjs:63` 的 `STALL_AFTER_MS = 5 * 60 * 1000` 改成 1 分钟。跑一个真实会话，看雷达多久报"疑似卡住"。顺便注意 `STALL_MINUTES_MIN/MAX` 是怎么把设置页的输入夹在 1–120 之间的（`normalizeStallMinutes`）。

**第 6 步（React 组件，低风险）—— 在会话卡片上加一个小标记。**
打开 `src/ui.js` 找 `SessionCard`，在里面加一个 `h('span', { className: 'dsr-badge' }, '新')`，配合第 2 步加的 CSS。理解组件 + props + className 的配合。注意：**加新函数名之前先全局搜一遍**（见第 3 节"名字会撞"）。

**第 7 步（React hooks）—— 做一个"高亮当前会话"的开关。**
在 `SessionCard` 里用 `useState` 加一个本地开关，点击切换某个 class。这一步才真正体会"状态驱动渲染"。

**第 8 步（数据层，中等风险）—— 加一个设置项。**
① `src/controller.mjs` 的 `DEFAULT_PREFS` 加字段；② `loadPrefs()` / `setPref()` 一般不用改，确认能存能读；③ `src/workspace-ui.js` 的 `SplitSettings` 里加一行开关；④ 在组件里读 `state.prefs.你的字段`。
做完这一步，你就完整走通了"设置 → localStorage → 快照 → 界面"的闭环。

**第 9 步（内核，要先写测试）—— 改一个纯函数行为。**
比如让 `formatDuration` 超过一小时显示成 `1h05m` 而不是 `65:00`。**先改 `test/core.test.mjs` 里的期望值，跑测试看它红，再改实现让它绿。** 这就是 TDD，也顺便学会了怎么在纯函数上做安全改动。

**第 10 步（最硬）—— 读 `occupySeat()` 和它的测试。**
不要求改。把 `test/entry-seats.test.mjs` 里"座位被上一个实例占着时会重试"那个用例读懂，你就理解了真实框架里竞态的写法。这是整个仓库里水准最高的 50 行。

**暂不建议新手先碰的**：`lib/index.js`（直接动文件系统）、`reduceEvent` 的主干逻辑（牵一发动全身）、`build-client.mjs` 的拼接顺序。

---

## 8. 这一轮删掉了什么

原始目录里有一批与插件功能无关的东西。已删除，共释放约 **84 MB**：

| 路径 | 是什么 | 为什么删 |
| --- | --- | --- |
| `outputs/`（55.9 MB） | 一个叫 RedstoneWhisper 的 Minecraft 音效包及其十几个版本的产物 | 与插件毫无关系的另一个任务残留 |
| `_atta/` | 3D 建模工具的输出目录（空） | 同上 |
| `.local/`（7.4 MB） | 一次性调试脚本（`patch-seats2/3/4/5.mjs`、`prune-dead-css.mjs`、`asar-extract.mjs` 等 30 多个）、旧版本打包产物 `.tgz`、旧截图、从宿主包里解出来的源码副本 | 全是一次性的，任务已完成，gitignore 也已列明 |
| `.codegraph/`（8.4 MB） | 代码索引数据库缓存 | 可随时重建的缓存，已 gitignore |
| `test/tmp/`（11.8 MB） | 跑浏览器测试时留下的临时用户目录 | 每次跑测试自动重建 |
| `test/chrome-harness.html` | 预览台生成物（约 350 KB） | `pnpm harness` 一条命令重新生成 |
| `test/visual-harness.html` + `scripts/build-harness.mjs` + `scripts/shots.mjs` + `test/visual-page.js` | **旧版预览台**（只有雷达、没有窗口系统），已被 `build-chrome-harness.mjs` 完全取代 | 四个文件全是死代码 |

> 注意：最后这一组是 git **跟踪**的文件，删除会体现为 git 变更。想反悔随时 `git checkout -- scripts/build-harness.mjs scripts/shots.mjs test/visual-page.js`。

**故意保留的东西：**

- `test/visual-state.json`、`visual-tokens.css`、`visual-harness.css`、`visual-harness.template.html`、`chrome-harness.js`、`chrome-harness.css`、`vendor/` —— 名字看着像"旧版视觉测试"，但**现行**预览台全都还在用（`build-chrome-harness.mjs` 读它们）。删了 `pnpm harness` 就坏。
- `scripts/verify-*.mjs`、`perf-chrome.mjs`、`shots-*.mjs` —— 虽然没写进 `package.json` 的 scripts，但都是针对核心功能的验证工具（切换器、diff、树性能、截图）。
- `.local-session.jsonl`（21 MB）—— 这是 DSH 的历史会话记录归档（8669 行），不是插件代码，但它**不是**能随手重建的临时文件：删掉就永久丢失那段对话历史。所以我保留了它。你确认不需要的话自己删即可。

---

## 9. 命令速查

~~~bash
# 构建（改完 src/ 必须重跑）
node scripts/build-client.mjs

# 生成预览台，然后浏览器打开 test/chrome-harness.html
node scripts/build-client.mjs && node scripts/build-chrome-harness.mjs

# 单元测试（89 个）
node --test --test-isolation=none test/core.test.mjs test/entry-seats.test.mjs test/tree-performance.test.mjs

# 完整验证（构建 + 单测 + 浏览器交互检查；需要本机有 Chrome）
node scripts/build-client.mjs && node scripts/build-chrome-harness.mjs && node scripts/verify-chrome.mjs

# 打包发布
npm pack
~~~

对应 `package.json` 里的快捷方式：`pnpm build` / `pnpm harness` / `pnpm shots` / `pnpm test` / `pnpm verify`。

---

## 10. 建议的阅读顺序

如果你的目标是**尽快能改**，按这个顺序读，每处都不超过 200 行：

1. `package.json` —— 看清入口和 scripts
2. `scripts/build-client.mjs` —— 67 行，理解产物怎么来的
3. `lib/index.js` 的 `apply()` + `guardRevertPath()` —— 看宿主半边和它的防御
4. `src/ui.js` 的 3259–3769 行 —— 插件入口：CSS 注入、座位、快捷键、注册清单
5. `src/core.mjs` 的 `createTelemetry` + `reduceEvent` 头部 —— 数据从哪来
6. `src/controller.mjs` 的 `constructor` + `getSnapshot/subscribe/publish` + `buildSnapshot` —— 数据怎么出去
7. `src/ui.js` 的 `useRadar` + `SessionRow` —— 一个最小完整闭环：快照 → 一行 UI
8. `src/workspace-css.mjs` 开头的 token 区和 `.dsr-tabbar` —— CSS 体系
9. `test/core.test.mjs` 任挑三个用例 —— 看怎么测纯函数

读完这 9 处，你就能定位绝大多数改动的落点了。
