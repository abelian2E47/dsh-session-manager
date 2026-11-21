# dsh-session-manager

[中文](#中文) · [English](#english)

把并行会话收进一套像浏览器一样的窗口系统：顶部标签栏固定你在盯的会话，右侧会话坞管理固定 / 分屏 / 归档，中间的分屏监控把最多 6 个会话并排放在一起——每个窗格都是**完整会话**，可以继续对话、批准操作、看实时输出，而不是只读的状态卡片。会话树摆在右侧栏，逐轮列出你的指令、AI 的回复和这一轮改了什么，任意一轮都能回退：可以只切对话，也可以连同工作区文件一起改回去。沉默一个月的会话自动归档，归档一个月后自动删除，两个期限都能自己改，还能给会话上锁免于自动清理。

<img alt="分屏监控" src="docs/screenshots/split-monitor.png" width="900" />

## 中文

### 功能

- **顶部标签栏**：固定会话排成浏览器标签，带状态点、未读提示和分屏标记；拖动换顺序，中键或 × 取消固定，`+` 搜索并固定新会话，右侧一枚图标即可打开会话树、分屏和会话坞。整条栏是 `-webkit-app-region: drag`，桌面版可以拖窗口。
- **右侧会话坞**：固定 / 分屏 / 归档三个页签，可拖动左缘调宽度。固定页签支持拖动排序，分屏页签直接控制列数与聚焦，归档页签里放着自动归档策略和已归档列表（恢复、上锁、永久删除）。
- **分屏监控**：最多 6 个会话并排，每个窗格渲染宿主的真实会话界面（`main.conversation` + 独立的 SessionProvider），所以输入框、工具调用、审批、流式输出都在。点击窗格即聚焦，聚焦窗格有强调描边和左上角序号；`Alt` + `1–6` 直达，`Alt` + `[` `]` 前后切换。可以只看一个窗格、按 2 / 3 列排布、随时加入或移出会话。
- **会话树**：右侧栏里的面板，这一支的每一轮都在——你的指令一行、AI 的回复一行、这一轮的摘要一行。每轮自带 **diff 条**：`+新增 / −删除 / 文件数` 的总量，加最多三个文件的小标签，点开就是逐文件的行级差异（本地解析，缺少行级数据时向宿主的 `api/changes.diff` 读取）。从某轮分出去的新分支挂回那一轮下面，面包屑显示从最早祖先到当前会话的路径。
- **回退到任意一轮**：每轮右侧的「回退」先给出计划——会切在哪一轮、有多少处写入可以反解、哪些文件只能看不能改。默认只切对话；勾上「同时把工作区文件回退到这一轮结束时」才按相反顺序写回文件，写回前把原文件备份到系统临时目录，失败的那一处跳过并报告。
- **自动归档**：默认「沉默 30 天归档、归档 30 天删除」，两个天数都能改成 1–3650。运行中的会话、空白会话、上锁的会话、固定会话（可关掉这条）永远不会被自动收走。页面前台时每 30 分钟检查一次，手动「立即执行」需要点两下才会真的删除。
- **保护会话**：雷达列表、卡片、详情、归档行、会话坞里都有锁图标，一键让某个会话逃过自动归档与自动删除。
- **实况雷达**（原有能力）：右侧边缘常驻雷达入口，进行中 / 等待你 / 待验收一目了然；卡片矩阵给出轮次、步数、工具、产物、token 与上下文占用；支持按状态、时间、工作区、模型筛选与排序；疑似卡住的判定区间可调；统计页支持任意区间、按轮次归属 token、按工作区或会话收窄范围。
- **工作区**：按工作区聚合历史会话，支持批量归档、恢复与永久删除（删除前二次确认）；左侧工作区栏可置顶。

### 快捷键

| 操作 | 桌面版 | 网页版 |
| --- | --- | --- |
| 打开 / 关闭右侧雷达 | `Alt`+`R` | `Ctrl`+`Alt`+`Shift`+`R` |
| 打开或收起分屏监控 | `Alt`+`Shift`+`S` | `Ctrl`+`Alt`+`Shift`+`S` |
| 聚焦第 N 个窗格 | `Alt`+`1…6` | `Ctrl`+`Alt`+`1…6` |
| 在固定会话 / 窗格间切换 | `Alt`+`[` `]` | `Ctrl`+`Alt`+`[` `]` |
| 固定或取消固定当前会话 | `Alt`+`P` | `Ctrl`+`Alt`+`P` |
| 退出全屏会话详情 | `Esc` | `Esc` |

浏览器不允许把 `Alt` 单独用作修饰键，所以网页版一律换成 `Ctrl`+`Alt`。

### 设置

**会话雷达 → 设置**里有五个页签：

- **外观**：卡片底色与纹理（只影响总览页）。
- **范围**：打开实况、工作区与用量时的默认时间范围。
- **分屏**：顶部标签栏、右侧会话坞的开关，会话坞宽度，分屏列数，以及打开分屏监控；底部列出快捷键。
- **归档**：自动归档开关、两个期限、固定会话保护、当前到期数、上次执行结果，以及已归档会话列表。
- **显示**：右侧雷达入口、子会话、紧凑卡片、完成提醒与「疑似卡住」的安全区间。

偏好、固定顺序、分屏布局、分支记录和归档账本都存在本机 `localStorage`（前缀 `dsh.sessionRadar.v1.`）。

### 更新日志

**1.4.0 — 会话窗口系统**

- 新增分屏监控：最多 6 个会话并排，每个窗格都是真实会话（可以对话、批准、看流式输出），`Alt`+`1–6` 聚焦、`Alt`+`[` `]` 切换、单屏、2 / 3 列、随时增删。
- 固定会话的窗口管理改成浏览器形态：顶部标签栏 + 右侧会话坞，原来「小快捷栏 / 会话卡片 / 图标按钮」三种模式整套移除。
- 会话树补上逐轮 diff（总量条 + 逐文件行级差异），并新增「回退到任意一轮」：默认只切对话，可勾选同时写回工作区文件（写回前备份，失败逐条报告）。
- 新增自动归档：沉默 N 天归档、归档 M 天删除（默认都是 30 天，可自定义），支持给会话上锁免除自动清理。
- 精简：删除 49 条无引用样式、一次性脚本与失效测试；`pnpm verify` 一条命令跑完构建 + 单元测试 + 浏览器交互检查。

**从 1.3 升级**：旧版本的三组会话树入口偏好（`treeEntry` / `treeFabPos` / `treeFabYield`）不再生效，会被忽略；会话树入口现在是标签栏、分屏窗格与右下角的一枚图标按钮。固定会话、分屏布局和归档账本会保留，但旧的分屏窗格 id 若已归档会自动丢弃。

### 截图

<img alt="顶部标签栏" src="docs/screenshots/session-chrome.png" width="900" />

<img alt="右侧会话坞：固定 / 分屏 / 归档" src="docs/screenshots/session-dock.png" width="340" />

<img alt="会话树：逐轮指令、回复与这一轮的 diff" src="docs/screenshots/session-tree.png" width="340" />

<img alt="自动归档：两个期限、固定会话保护、到期数量" src="docs/screenshots/settings-archive.png" width="340" />

<img alt="会话雷达总览" src="docs/screenshots/overview.png" width="820" />

<img alt="统计信息与自定义区间" src="docs/screenshots/statistics.png" width="820" />

### 安装

三种方式，任选一种。发布包已上传到 GitHub Release，`latest` 指向上表版本。

**1. 在 DSH 里添加（推荐）**

打开你实际使用的 DSH 实例，在 **插件 → + 添加插件** 中粘贴发布包地址：

~~~text
https://github.com/abelian2E47/dsh-session-manager/releases/latest/download/dsh-session-manager-1.4.0.tgz
~~~

安装完成后重启 DSH，或等插件配置热重载生效。打开 Web GUI 后：左侧导航出现「会话雷达」，右侧边缘出现竖向雷达入口，顶部出现标签栏（固定会话后才有内容）。

**2. 用 npm / pnpm 安装到项目里**

~~~bash
# pnpm（DSH 的 profile 就是 pnpm 管理的，直接可用）
pnpm add https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.0/dsh-session-manager-1.4.0.tgz
pnpm add github:abelian2E47/dsh-session-manager#v1.4.0

# npm 12 默认禁止 remote / git 依赖，需要显式放行
npm install --allow-remote=all https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.0/dsh-session-manager-1.4.0.tgz
npm install --allow-git=all github:abelian2E47/dsh-session-manager#v1.4.0
~~~

装好后包本身导出宿主半边（`lib/index.js`，`name = 'session-manager'`）和浏览器半边（`lib/client.js`），随包带 `cordis.patch.yml`，不需要再构建。

**3. 本地打包**

~~~bash
npm pack            # 生成 dsh-session-manager-1.4.0.tgz
pnpm add ./dsh-session-manager-1.4.0.tgz
~~~

> **别直接 `npm i dsh-session-manager`**：npm 仓库里的同名包 `dsh-session-manager@0.7.11` 是另一个作者的另一个插件（`hkkz9522/dsh-session-manager`），装下来不会得到这个插件。本插件目前只通过 GitHub Release 分发；上面的地址都锁定了版本与 tag。

校验和（SHA-256）：`285d28fa13c97803e51ce3582003adf455ebed81dd952f2abd81a8b763e0660e`

### 目录

| 路径 | 内容 |
| --- | --- |
| `src/core.mjs` | 无框架内核：事件归约、轮次视图、diff 解析、分支森林、归档策略 |
| `src/controller.mjs` | 雷达控制器：轮询、快照、固定 / 分屏 / 归档 / 回退 / 分支的 action |
| `src/ui.js` | 雷达面板、总览页、统计页、会话树与入口 |
| `src/workspace-ui.js` | 浏览器式窗口：标签栏、会话坞、分屏监控、回退对话框、设置 |
| `src/styles.mjs`、`src/workspace-css.mjs` | 两套样式（雷达 / 窗口系统），只用主题 token |
| `lib/index.js` | 宿主半边：删除归档会话日志、回退文件写入 |
| `scripts/build-client.mjs` | 把上面几块拼成 `lib/client.js`（ModuleLoader 单文件） |

开发时：`pnpm build` 生成 `lib/client.js`；`pnpm harness` 生成 `test/chrome-harness.html`，用真实组件 + 假快照预览标签栏、会话坞、分屏、会话树、设置与回退对话框；`pnpm shots` 把这些界面截图到 `.local/shots/`；`pnpm test` 跑 `test/*.test.mjs`；`pnpm verify` 一次跑完构建、单元测试和 `scripts/verify-chrome.mjs` 的浏览器交互检查。

### License

MIT

---

## English

A browser-like window system for parallel DSH sessions. A top tab strip pins the sessions you are watching; a right-hand dock manages pinned, split and archived sessions; and the split board puts up to six sessions side by side — each pane is the **real conversation** (composer, tool cards, approvals, streaming), not a telemetry card. The session tree lives in the right Sidebar: every round with the instruction, the reply and what that round changed, plus a per-round diff strip. Any round can be rewound — conversation only, or conversation and workspace files together, with the touched files backed up first. Idle sessions archive after a month, archives are deleted a month later, both windows are configurable, and any session can be locked so the cleaner never touches it.

### Features

- **Top tab strip**: pinned sessions as browser tabs with state dots, unread badges and a split marker; drag to reorder, middle-click or × to unpin, `+` to search and pin, and one icon each for the session tree, the split board and the dock.
- **Right dock**: pinned / split / archive tabs, a draggable left edge for width, drag reordering of pins, column controls and focus for the board, and the archive policy plus the archived list (restore, lock, delete).
- **Split board**: up to six live sessions side by side, each rendered from the host's own `main.conversation` behind an explicit SessionProvider. Click to focus (`Alt`+`1–6`, `Alt`+`[` `]` to cycle), solo a pane, pick 2 or 3 columns, add or remove sessions at any time.
- **Session tree**: every round of the branch, one row each with the user's instruction and the agent's reply, plus a **diff strip** (`+added / −removed / files`, up to three file chips) that opens the real line diff per file. Forks hang under the round they were cut from and the breadcrumb keeps the path from the topmost ancestor.
- **Rewind to any round**: the dialog plans first — where it cuts, how many writes can be inverted, which files can only be viewed. It forks the conversation by default; ticking the box writes the workspace files back to the end of that round, newest first, with the originals backed up to the system temp directory and per-file failures reported instead of swallowed.
- **Auto archive**: 30 days of silence archives, 30 days of archive deletes, both adjustable from 1 to 3650. Running, blank, locked and (by default) pinned sessions are never touched, the sweep runs every 30 minutes while the page is visible, and the manual run needs a second click before it deletes anything.
- **Protection**: the lock on any row, card or detail makes a session immune to both automatic steps.
- **Session radar** (pre-existing): the right-edge rail and panel, live matrix with filters and sorts, stall detection with a configurable window, statistics over any range with per-round token attribution and scope narrowing, workspace grouping with batch archive.

### Shortcuts

`Alt`+`R` toggles the radar, `Alt`+`Shift`+`S` the split board, `Alt`+`1…6` focuses a pane, `Alt`+`[` `]` cycles, `Alt`+`P` pins the current session (desktop). Browsers reject `Alt` as a lone modifier, so the Web build uses `Ctrl`+`Alt` instead.

### Install

Three routes; the package is on GitHub Releases and `latest` points at that build.

**1. Inside DSH (recommended)** — **Plugins → + Add plugin**, then paste:

~~~text
https://github.com/abelian2E47/dsh-session-manager/releases/latest/download/dsh-session-manager-1.4.0.tgz
~~~

**2. npm / pnpm** (DSH profiles are pnpm-managed, so pnpm needs no flags):

~~~bash
pnpm add https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.0/dsh-session-manager-1.4.0.tgz
pnpm add github:abelian2E47/dsh-session-manager#v1.4.0

# npm 12 blocks remote/git deps by default: opt in explicitly
npm install --allow-remote=all https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.0/dsh-session-manager-1.4.0.tgz
npm install --allow-git=all github:abelian2E47/dsh-session-manager#v1.4.0
~~~

The tarball ships both halves (`lib/index.js`, `lib/client.js`) and `cordis.patch.yml`; nothing is built on install.

**3. Local build** — `npm pack` then `pnpm add ./dsh-session-manager-1.4.0.tgz`.

> Do **not** run `npm i dsh-session-manager`: the registry package of that name (`0.7.11`) is a different plugin by another author (`hkkz9522/dsh-session-manager`). This plugin is distributed through GitHub Releases only; every URL above pins a version and tag.

SHA-256: `285d28fa13c97803e51ce3582003adf455ebed81dd952f2abd81a8b763e0660e`

Everything is stored in the browser's `localStorage` under `dsh.sessionRadar.v1.`.

### Changelog

**1.4.0 — session window system**

- New split board: up to six sessions side by side, every pane a real conversation (composer, approvals, streaming), with `Alt`+`1–6` to focus, `Alt`+`[` `]` to cycle, solo, 2/3 columns, and sessions added or removed at any time.
- Pinned sessions became browser chrome: a top tab strip plus a right dock. The old three quick-navigation modes (small bar / cards / icon buttons) are gone.
- The session tree gained a per-round diff strip and line-level diffs, plus **rewind to any round**: conversation only by default, or conversation and workspace files together (files backed up first, failures reported per file).
- New auto archive: archive after N idle days, delete after M archived days (30/30 by default, both configurable), with per-session lock-out.
- Slimmed: 49 unreferenced style rules, one-off scripts and stale tests removed; `pnpm verify` runs build, unit tests and the browser interaction check in one command.

**Upgrading from 1.3**: the old tree-entry preferences (`treeEntry` / `treeFabPos` / `treeFabYield`) are ignored. The tree entry is now one icon in the tab strip, the split panes and the corner. Pins, the split layout and the archive ledger are kept, though archived panes drop out of an old split.

### License

MIT