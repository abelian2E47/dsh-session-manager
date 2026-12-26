# dsh-session-manager

[中文](#中文) · [English](#english)

把并行会话收进一套像浏览器一样的窗口系统：顶部标签栏固定你在盯的会话，右侧会话坞管理固定 / 分屏 / 归档，中间的分屏默认只放 3 个、最多 3 个原生会话并排放在原版 DSH 会话界面上（每个完整会话都很重，三格上限同时避免渲染进程被拖垮）——每个窗格由宿主的 `SessionProvider` 绑定一份独立保留的会话引用，直接渲染官方的 `conversation.content` 内嵌视图：原生消息流、工具卡、审批、流式输出和输入框完整保留；插件不画消息摘要，也不自定义任何消息折叠规则。**会话树只保留对话本身**：每一轮只显示用户消息和该轮结束时的最终回复，不显示工具调用、工具结果、思考过程或中途进度消息；树保留共享祖先和分支连接线，支持折叠、搜索、筛选和书签，并在每条消息旁提供「回退」按钮。回退会切出新分支并把它放进 DSH 自己的左侧会话栏，旧分支从左侧栏收起，只在会话管理器或会话树里保留入口；点「回到旧分支」即可把主分支切回去。**文件回退与对话树彻底拆开**：是否记录文件改动由每个工作区单独启用，启用后插件在自己的数据目录建一个隔离 Git，每轮结束只要有文件改动就自动提交一次，可在 DSH 右侧栏「Git」树里查看提交、差异并恢复工作区文件。沉默一个月的会话自动归档，归档一个月后自动删除，两个期限都能自己改，还能给会话上锁免于自动清理。

<img alt="分屏监控" src="docs/screenshots/split-monitor.png" width="900" />

## 中文

### 功能

- **顶部标签栏（一栏，切换置顶 / 活跃）**：只有一行标签，默认显示「置顶会话」，左侧的模式按钮或 `Alt`+`T` 可在「置顶会话」与「活跃会话」之间切换（选择会记住）。活跃指正在运行、等你处理、等你回答或跑完待验收的会话，无论是否置顶都只出现在活跃列表里；子代理会话永远不会进入标签栏，也不能被固定。每枚标签带状态灯：运行中亮绿灯、工具调用超过 10 分钟转红灯、跑完还没看过的整圈淡黄并挂一个点。置顶标签可拖动排序、中键或 × 取消固定；活跃但未置顶的标签没有关闭键，`+` 搜索并固定新会话后会切到置顶列表直接看到它。右侧图标分别打开分屏和会话坞。整条栏是 `-webkit-app-region: drag`，桌面版可以拖窗口。
- **右侧会话坞**：会话 / 分屏 / 接力 / 归档四个页签，可拖动左缘调宽度（双击恢复 352px），页签选择会记住，`Esc` 直接收起。**会话页只有一栏列表**，和标签栏共用同一个「置顶会话 / 活跃会话」模式：顶部按钮或 `Alt`+`T` 切换，活跃列表按「等你 → 卡住 → 在跑 → 最近」排，置顶列表按固定顺序排且可拖动；同一会话只出现一次，子代理不混入活跃列表。页签顶部还有筛选：搜索框（回车进入第一个匹配）+ 全部 / 在跑 / 等你 / 待看四个状态片，标题可折叠。行首一条 3px 状态轨——运行绿、卡住红、等验收淡黄、等你处理橙；行尾是会话面板 / 上分屏 / 上锁 / 固定，**点任一行就进入那个会话**。分屏页签控制列数与每个窗格的会话，另有「铺满活跃」把活跃和置顶会话依次铺进空窗格（最多 3 格）；接力页签编排「这一轮跑完之后下一棒交给谁」；归档页签放着自动归档策略和已归档列表（恢复、上锁、永久删除）。
- **每个会话的会话面板**：会话坞每一行尾部的叠层按钮，以及每个分屏窗格右上角的叠层按钮，都会为**那一个会话**打开原生风格的折叠面板：`后台任务`（后台 job 工具调用与状态灯）、`进度`（任务清单，已完成打勾、进行中显示序号与标签）、`Subagents`（该会话下可达的子代理及运行/完成状态，可点击打开）与`交付物`（按所在目录分组）。面板全部使用 DSH 主题 token、原生字号与折叠语气，不新开原生会话；点击分屏窗格里子代理以外打开的抽屉只覆盖当前窗格，不会离开分屏。
- **分屏**：默认只分 **3 个**且最多 3 个完整原生会话并排（同时挂载 4–6 个完整会话会耗尽渲染进程内存并导致崩溃，已把上限收紧并自动裁剪旧的 6 格持久化布局），**在原版 DSH 界面上分屏，只加分割线**。分屏面板声明自己私有的会话作用域子槽，由此从宿主拿到 `SessionProvider` 与绑定的 `renderSlot`；每格独立 `retain` 一个会话（带 `conversation` facet），再调用官方 `renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero, … })`。窗格里的消息流、思考块、工具调用、文件改动、审批、流式输出、模型选择、附件和输入框全部由宿主自己的组件绘制，沿用宿主主题；**没有插件自绘的轮次摘要，没有截断消息、只显示最近四条、把消息折叠成卡片之类的自定义渲染，也没有假的降级消息流**。宿主不兼容或单格失败时只显示错误与重试，不伪造会话。管理动作仍在会话坞的「分屏」页签；点击窗格即聚焦，`Alt` + `1–3` 直达，`Alt` + `[` `]` 在当前模式的会话间前后切换。**聚焦窗格后按 `Ctrl+F`** 仍打开全局搜索，但选中会话（`Enter` 或点击）会把**当前聚焦的那一格**替换成选中会话，分屏留在原位不跳走；选中的会话已在别的窗格里时两格交换而不是重复。**默认布局可在设置里调整**：「设置 → 分屏 → 默认窗格数（1–3，默认 3）」与「默认布局」（内置或自己保存的布局预设）；新建分屏套用所选布局，旧的 6 格状态自动迁移为前三格。**布局自己调**：拖动分隔条改列宽 / 行高（方向键微调、双击恢复等宽），比例随分屏记住；列宽有可读下限，窗口不够宽时自动减少列数并往下排。分屏**不折叠左侧会话栏**，也不另开一层工作区，左栏照旧可用。
- **`Ctrl`+`F` 悬浮搜索**：一个浮在页面上的搜索框，列出**所有未归档的会话**（归档的不参与）。匹配是**模糊**的：标题前缀 → 词首 → 包含 → 子序列（跳字也算，按跳过多少扣分），再按字段加权（标题 < 工作区 < 状态 < 正在做的事），同一档里再按「等你处理 → 卡住 → 在跑 → 最近活动」排——所以一打开，最可能要的那一行已经高亮。空格分开的多个词是**与**关系，越打越窄。输入 `@` 就变成**范围选择器**：`@Act` 只看活跃会话，`@Pin` 只看固定会话（固定列表按你拖出来的固定顺序排），也可以继续在后面加关键词（`@Act 登录`）；`@` 同时列出还有会话的工作区（带数量，`Tab` 补全第一个），选定后只在这一栏里搜（`@dsh-dev 雷达`），`@` 后面的工作区名本身也支持模糊（`@dsh` 就能落到 `dsh-dev`）。**工作区名正好叫 Act 或 Pin 也兼容**：选择器会把它单独列出来，选中或手动写成 `@"Act" 关键词` 就按字面工作区搜索，不会和功能筛选词混淆。固定快捷键（默认 `Alt`+`P`）直接固定 / 取消固定**当前高亮的那一行**而不关闭弹窗，不会误固定弹窗背后的当前会话；固定行带拖动手柄，按住拖到另一条固定会话上即可调整固定顺序（标签栏、会话坞与这里共用同一份顺序）。活跃且非子代理的会话优先排在前面并带小绿点；`↑` `↓` 走位、`Enter` 进入（分屏开着时替换当前聚焦窗格），`Esc` 或点背景关掉；行上带着状态轨、固定与「当前」标记，最多渲染 40 行，底栏报出总匹配数与当前范围。顶部标签栏右侧的放大镜是同一个入口。
- **`Ctrl`+`F` 的活跃优先与快捷新建**：搜索结果先显示活跃且非子代理的会话，活跃行旁有一枚小绿点；在输入框里写 `@工作区 New 提示词`（工作区支持模糊匹配、`new` 不区分大小写，提示词保留原始大小写）会出现一条置顶的新建操作，按 `Enter` 就在该工作区创建新会话并把提示词作为第一句发给它，不需要先切工作区。
- **固定当前会话按钮**：右下角一枚小按钮，点一下就固定（再点取消）你正在看的会话——全屏会话里顶端标签栏够不到时最有用；旁边的小角标是固定总数，灯光表示固定会话里有没有在跑的、有没有等你验收的。设置里可以关掉。
- **会话接力**：编排「A 跑完 → 自动给 A 或 B 发下一轮」。可以写死提示词，也可以让上一轮的模型按你给的规范代写；还能指定下一棒用的模型与思考强度，支持只在跑完之后触发或等你验收之后触发，可以只跑一次。
- **会话树**：右侧栏「会话树 / Git」的第一个页签，也由顶部标签栏的会话树小按钮打开；**`Alt`+`Shift`+`T`（网页版 `Ctrl`+`Alt`+`Shift`+`T`）可以把同一棵会话树以弹窗浮在当前页面上**，不用先展开右侧栏。弹窗打开即聚焦树内搜索，`Esc`、点背景、关闭按钮或再按一次快捷键收起；标题栏的「在侧栏打开」会把它交回右侧栏页签。弹窗里的树与侧栏完全相同：只显示**用户消息**和**每轮结束时的最终回复**：中间的工具调用、工具结果、思考块和过程消息不会成为条目；同一轮以最新一条带文本的助手消息为准，并在该轮 `turn/end` 落定后才出现。同一分支用 `├─`、`└─`、`│` 连接线串成树，当前会话的叶子到根路径高亮，叶子条目标「当前」。支持搜索、默认 / 仅提问 / 仅书签筛选、折叠任意分支、给条目起书签（只存本机），点条目跳到原会话对应轮次。每条消息旁有**回退**按钮：在用户提问前切、在助手回复后切，插件调 DSH fork 新建子会话并自动打开它，子会话作为普通会话进入 DSH 左侧会话栏；原分支会被归档收起，只在会话管理器和会话树里可见。树顶部的提示条提供**回到旧分支**，恢复旧分支到左侧栏并收起当前新分支；旧分支仍可从会话管理器或会话树进入。回退只切对话分支，不改工作区文件。子代理仍单独放在「子代理工作轨迹」。
- **私有 Git 快照与文件回退**：**每个工作区单独决定是否启用**，默认关闭。在会话树面板切到「Git」，点「启用文件快照」后，插件才在 DSH 数据目录（默认 `~/.dsh/session-manager/git`，可用 `DSH_SESSION_MANAGER_GIT_HOME` 覆盖）建一个该工作区专属的私有 Git 仓库，并先记录当前状态作为基线。之后 Host 监听每轮 `turn/end`，只要工作区相对已有快照有文件改动（含被 `.gitignore` 忽略的文件）就提交一次；没有改动的轮次不会制造空提交，同一会话同一轮也不会重复提交。私有仓库不放在工作区里，不读取或改写工作区自己的 `.git` 的分支、索引、配置或钩子，调用 Git 时还会剥离继承的 `GIT_*` 环境变量、禁用系统/全局配置与钩子；即使 DSH 数据目录恰好位于工作区内，也会从快照覆盖范围里剔除私有目录。**在 Git 树里**按时间线查看每次快照、点开看改动文件与 unified diff；「恢复工作区到此快照」只恢复工作区文件，不改对话。恢复前自动把当前状态（包括尚未提交进回合的手工改动）先备份为一个 `safety` 提交，再把目标内容作为新的 `restore` 提交追加在历史末尾，不重写已有提交；要反悔恢复，可以再恢复到那个 `safety` 提交。停用后不再产生新快照，已有私有历史保留；重新启用会先记录新的基线。旧的「回退会话树时顺带反解工具参数写回文件」实现及其宿主路由已移除。
- **自动归档**：默认「沉默 30 天归档、归档 30 天删除」，两个天数都能改成 1–3650。运行中的会话、空白会话、上锁的会话、固定会话（可关掉这条）永远不会被自动收走。页面前台时每 30 分钟检查一次，手动「立即执行」需要点两下才会真的删除。
- **保护会话**：雷达列表、卡片、详情、归档行、会话坞里都有锁图标，一键让某个会话逃过自动归档与自动删除。
- **会话管理器**（原「会话雷达」）：左栏入口已改名为「会话管理器」，雷达只是其中一块；页签依次是 雷达 / 工作区 / 用量 / 统计信息 / 搜索 / 接力。雷达页（原有能力）：从左栏「会话管理器」或快捷键打开，不再有浮在边缘的雷达按钮；进行中 / 等待你 / 待验收一目了然；卡片矩阵给出轮次、步数、工具、产物、token 与上下文占用；支持按状态、时间、工作区、模型筛选与排序；疑似卡住的判定区间可调；统计页支持任意区间、按轮次归属 token、按工作区或会话收窄范围。**点卡片 / 行就是进会话**，卡片和行上的眼睛图标才开侧边详情——想进去的时候不用先点开一层详情。
- **工作区**：按工作区聚合历史会话，支持批量归档、恢复与永久删除（删除前二次确认）；左侧工作区栏可置顶。

### 悬浮搜索（Ctrl+F）

`Ctrl`+`F`（macOS 上是 `⌘F`）在任何页面都能叫出一条搜索框，直接打字：候选是**所有未归档的会话**。

**匹配是模糊的**：标题前缀最靠前，其次是词首、包含，最后是**子序列**——`雷插` 能命中「会话雷达插件开发」，跳过几个字就多付几分，所以精确的永远排在瞎猜的前面。字段也有权重：标题 < 工作区 < 状态 < 正在做的事；命中的若是「正在做的事」，那一行会把这句显示出来，省得你猜它凭什么被选中。空格分开的多个词是与关系：`归 补写` 只会留下同时含这两段的那一条。

- `@` 进入**范围模式**：输入 `@` 立刻列出功能筛选与还有会话的工作区及各自数量，`Tab` 补全第一个，回车前就能看到范围（`@dsh-dev 雷达`）；`@` 后面的工作区名同样模糊（`@dsh` → `dsh-dev`）；
- `@Act` 只看**活跃会话**（运行中、等你处理 / 回答或跑完待验收），`@Pin` 只看**固定会话**（按固定顺序）；两者都可以再接关键词，例如 `@Act 登录`、`@Pin 文档`；
- **同名工作区**：如果某个工作区本身就叫 `Act` 或 `Pin`，`@` 选择器里会同时出现功能筛选与这个工作区；点工作区（或直接输入 `@"Act" 关键词`）就按字面工作区限定，裸写 `@Act` / `@Pin` 始终是功能筛选；
- 固定快捷键（默认 `Alt`+`P`，可在 DSH 快捷键设置里自定义）在弹窗里直接固定 / 取消固定当前高亮的那一行，弹窗保持打开；固定行可以**拖动**到另一条固定会话上调整固定顺序；
- `↑` `↓` 走位，`Enter` 进入，`Esc` 或点背景关掉；
- 分屏开着时，`Ctrl`+`F` 的搜索框会标出「替换第 N 格 · 会话名」；进入结果会替换当前聚焦的那一格而不是退出分屏，选中的会话已在别格时两格交换；
- 行上带状态轨（运行绿 / 卡住红 / 等验收淡黄 / 等你处理橙）与「已固定」「当前」标记，最多渲染 40 行，底栏报出总匹配数；
- 顶部标签栏右侧的放大镜是同一个入口；这条手势由界面自己接管，所以浏览器自带的页内查找在这个应用里让位给会话搜索。

![悬浮搜索](docs/screenshots/session-palette.png)

![按工作区搜索](docs/screenshots/session-palette-scoped.png)

### 分屏怎么用

分屏**不另造一套会话界面**：中间区域放的是宿主官方 `conversation.content` 的**内嵌（embedded）原版会话**，每格与一个独立的保留会话绑定，窗格之间只加一条可拖的分隔线。没有插件自绘的标题栏、工具条、状态卡或底部说明条——所有管理动作都留在会话坞的「分屏」页签里，屏幕上只多出分割线本身。

三个入口，任选其一：

1. **会话标题栏右侧的分屏图标**（像田字格的那个）——点一下就把当前会话放进分屏并打开，再点收起。
2. **顶部标签栏最右侧的分屏图标**——带一个数字，是当前窗格数；点开 / 收起。
3. **右侧会话坞 →「分屏」页签**：改列数、加一格、给某一格换会话、调大小、移出，都在这一页。

进入之后：

| 想做的事 | 怎么做 |
| --- | --- |
| 换一个窗格操作 | 点窗格任意位置；聚焦的窗格只有一圈发丝内描边和一条顶部细线 |
| 切换会话列表 | `Alt`+`T` 在置顶会话 / 活跃会话之间切换（也可点标签栏或会话坞的模式按钮） |
| 键盘换窗格 | `Alt`+`1…3` 直达第 N 个；`Alt`+`[` / `Alt`+`]` 在当前会话列表前后循环 |
| 调列宽 / 行高 | 直接拖两格之间的分隔线（悬停时变亮、拖动时变蓝）；方向键微调，双击恢复等宽 |
| 加一格 | 会话坞 →「分屏」→「加入当前」，或「铺满活跃」一次把活跃与固定会话铺进去，也可以从「会话」页把会话拖到某一格上 |
| 给某一格换会话 | 会话坞 →「分屏」→ 该行的换会话图标；已经在分屏里的会和它互换 |
| 调整顺序 | 拖会话坞里的窗格行，放到另一行上 |
| 让某一格更大 | 会话坞 →「分屏」→ 该行的宽 / 高图标，让一格吃掉邻格的位置 |
| 只看一个 | 会话坞 →「分屏」→ 该行的单屏图标，再点一次恢复 |
| 回到普通会话 | `Esc`，或顶部标签栏的分屏图标 |
| 移出某一格 | 会话坞 →「分屏」→ 该行的 `×` |

**每格都是原版 DSH 会话。** 窗格把一份独立保留的会话引用交给宿主的 `SessionProvider`，再通过 `renderFactorySlot('conversation.content', …)` 渲染官方的 `embedded` 呈现。完整的原生对话元素都在：消息气泡、思考过程、工具卡、代码与 diff、审批与提问、实时输出、输入框、附件、模型选择与状态栏。每格的原生输入区只绑定自己的会话，切换窗格不会把草稿或提交发给另一格。

**不再自定义消息折叠。** 分屏源码里没有轮次摘要组件，也没有「只取最后四轮」「把用户与 AI 文本截成一行再折起来」之类的逻辑。宿主原生怎么显示长消息、思考、工具与折叠，分屏就怎么显示；插件只负责把原生视图摆进网格。唯一的降级是加载/错误提示与重试按钮，绝不会退回自绘消息卡片。

**沿用原版主题。** 窗格不再强行透明或自造文本、气泡样式，而是用宿主的 `--dsw-alias-bg-base`、边框、字号与强调色 token 承载原生会话；原生组件内部的颜色、间距、圆角与交互全部来自 DSH。分隔线、焦点描边和空状态才属于插件的少量外壳。

**列宽自己调，窄了自动降列。** 比例存进本机；一列低于可读宽度时自动减少列数并把窗格往下排，而不是把对话挤成一条。打开分屏不折叠左侧会话栏，也不再另开一层工作区。

### 快捷键

| 操作 | 桌面版 | 网页版 |
| --- | --- | --- |
| 搜索并跳转到会话（未归档） | `Ctrl`+`F` | `Ctrl`+`F`（宿主未接管时用 `Ctrl`+`Alt`+`F`） |
| 打开 / 关闭会话管理器 | `Alt`+`R` | `Ctrl`+`Alt`+`Shift`+`R` |
| 打开或收起分屏监控 | `Alt`+`Shift`+`S` | `Ctrl`+`Alt`+`Shift`+`S` |
| 打开 / 关闭会话树弹窗 | `Alt`+`Shift`+`T` | `Ctrl`+`Alt`+`Shift`+`T` |
| 聚焦第 N 个窗格 | `Alt`+`1…3` | `Ctrl`+`Alt`+`1…3` |
| 在固定会话 / 窗格间切换 | `Alt`+`[` `]` | `Ctrl`+`Alt`+`[` `]` |
| 固定或取消固定当前会话 | `Alt`+`P` | `Ctrl`+`Alt`+`P` |
| 退出全屏会话详情 | `Esc` | `Esc` |

浏览器不允许把 `Alt` 单独用作修饰键，所以网页版一律换成 `Ctrl`+`Alt`。

以上快捷键都注册在 DSH 的快捷键目录里，可在 **设置 → 快捷键**（`Ctrl`+`/`）中逐条录制新组合、清除或恢复默认，自定义会按设备保存。插件里的快捷键提示、搜索弹窗底栏与分屏弹窗都会跟随生效键位；网页版默认仍可直接按 `Ctrl`+`F` 打开搜索，一旦把搜索命令改成其他组合或清除，旧键位就不再触发。

### 设置

**会话管理器 → 设置**里有四个页签：

- **范围**：打开实况、工作区与用量时的默认时间范围。
- **分屏**：顶部标签栏、右侧会话坞的开关，会话坞宽度，**默认窗格数（默认 3、最多 3）**、**默认布局（内置或已保存的预设）**，当前分屏列数（自动 / 1 / 2 / 3），固定当前会话按钮开关，布局「等宽」还原（旁边的说明写明分隔条怎么用、会话栏始终展开），以及打开分屏监控；底部按当前生效键位列出快捷键，并提示可在 DSH 的快捷键设置里自定义。
- **归档**：自动归档开关、两个期限、固定会话保护、当前到期数、上次执行结果，以及已归档会话列表。
- **显示**：子会话、紧凑卡片、完成提醒与「疑似卡住」的安全区间。

偏好、固定顺序、分屏布局、分支记录和归档账本都存在本机 `localStorage`（前缀 `dsh.sessionRadar.v1.`）。

### 会话树与隔离 Git 快照（开发版）

- 会话树由原始事件流抽取**用户消息 + 每轮最终助手回复**：`collectConversationNodes()` 在 `turn/end` 落定每轮最新的带文本助手消息，并跳过工具/推理事件；`buildConversationTree()` 跨 fork 会话合并共享祖先、按 cut 位置挂兄弟分支并标出 active leaf；`flattenPiTree()` 负责筛选、搜索、折叠与连接线行。`rewindNeighbor()` 从 `branches` 里的 `kind: 'rewind'` 记录找出可切换的旧/新分支。对应界面是 `PiTreeView` / `PiTreeRow`。
- 大历史仍分页读取并缓存；未变化的完整缓存直接复用，并发尾部刷新合并，新到的日志按 entry id 合并去重。轮次与 diff 缓存继续服务雷达/Diff 卡片，但文件恢复不再由这些 diff 或工具参数反解。
- 文件快照的宿主实现独立在 `lib/git-snapshots.js`：`status / enable / disable / recordTurn / listCommits / getCommit / restore`。每个工作区一条私有仓库、一个串行队列；`turn/end` 触发 `recordTurn`。
- 浏览器通过 `POST /api/session-manager.git` 调 `status / enable / disable / tree / commit / restore`；`GitTreePanel` 负责启用开关、提交时间线、文件列表、diff 预览和带确认的恢复。书签存 `dsh.sessionRadar.v1.treeLabels`，其余偏好仍在本机 `localStorage`。
- 测试：`test/core.test.mjs` 覆盖 pi 树纯函数；`test/tree-performance.test.mjs` 覆盖历史读取、条目合并与 fork 语义；`test/git-snapshots.test.mjs` 用真实临时 Git 仓库验证逐轮提交、隔离性、嵌套私有目录、恢复备份与宿主路由/事件；浏览器预览台 `?mode=tree` / `?mode=git` 可看两块界面。

### 会话接力怎么编

会话坞 →「接力」页签 →「新建接力」，四件事：

| 字段 | 说明 |
| --- | --- |
| 触发会话 | 哪一支跑完算「跑完」 |
| 什么时候跑 | **这一轮跑完**就发；或者**等你看过之后**再发（你验收了才交接） |
| 下一棒交给 | **本会话**（同一个对话接着干）或**另一个会话**（把活交出去，会真的切过去投递） |
| 提示词 | 直接写；或者打开「让上一轮模型代写」，把规范交给上一轮的模型，它按现场情况写出这一轮的提示词再发过去 |

还能指定下一棒用哪个模型 / 思考强度（服务商 → 模型 → 强度三级联动，留空就沿用原设置）、只跑一次、随时停用。提示词里可以用 `{title}` `{turn}` `{summary}` `{workspace}` 占位符。每行有「立即跑一次」可以不等前面就先试一枪，页签底部保留最近几次执行的结果，失败会写明原因。

### 更新日志

**未发布 — 会话树快捷键弹窗 · 搜索筛选活跃 / 固定会话**

- **快捷键可自定义**：插件命令统一注册到 DSH 快捷键目录，可在 **设置 → 快捷键** 中录制、清除或恢复；控制器订阅宿主生效目录，插件内的提示与回退监听都改用生效键位。网页版 `Ctrl`+`F` 的默认快捷方式只在搜索命令未被自定义时保留，改键或清除后不再抢占旧键位。
- **修复搜索弹窗里固定错会话**：`Ctrl`+`F` 搜索打开时，固定快捷键（默认 `Alt`+`P`）作用于高亮行而不是背后的当前会话；没有高亮行时什么也不做，关闭弹窗后恢复固定当前会话。
- 新增 `SessionTreePopup` 浮层与 `Alt`+`Shift`+`T` 快捷键：弹窗复用侧栏同一个 `PiTreeView`，支持树内搜索、筛选、折叠、书签与回退；`Esc`、点背景或再按一次收起，「在侧栏打开」交回右侧栏。分屏开着时默认展示当前聚焦窗格的会话树。
- `Ctrl`+`F` 新增功能筛选词：`@Act` 只看活跃会话，`@Pin` 只看固定会话（按固定顺序）；可与关键词组合。`@` 选择器同时列出筛选词与工作区；与筛选词同名的工作区通过 `@"Act"` / `@"Pin"` 字面形式（或点击选择器里的工作区项）仍然可用。
- 弹窗内 `Alt`+`P` 直接固定 / 取消固定高亮会话且不关闭弹窗；固定会话行可拖动排序，顺序与标签栏、会话坞共用。
- 新增 `session-manager.treePopup` 浮层座位与 `sessionRadar.treePopup` 快捷键；补齐单元与浏览器交互测试（含同名工作区、拖动排序、Esc 只关弹窗不关会话坞）。

**未发布 — 分屏完全重写为原版内嵌会话**

- 新增独立的 `src/split-ui.js` 与 `src/split-css.mjs`，旧的轮次摘要、最近四条预览与自绘消息流回退全部删除。
- 宿主的 `main` 座位声明私有会话子槽 `session-manager.split.conversation`，宿主因此下发 `SessionProvider` 和绑定的 `renderSlot`；子槽占用者调用官方 `renderFactorySlot('conversation.content', { variant: 'embedded', … })`，不再误用 `main.conversation`，也不重复声明宿主插槽。
- 每格按官方子会话方式 `sessions.retain(id, { source: 'sessionSplit', facets: { conversation: true } })`，卸载即释放；保留原生消息、工具、审批、流式输出和各自独立的输入框。
- 聚焦窗格只调用 `focusPane()` / `activatePane()` 记录焦点与已读状态，**不调用宿主导航**：`uiWorkspace.openSession()` 会选回普通会话面板并立即卸载分屏；各窗格的原生输入框已经由自己的 `SessionProvider` 绑定会话，完全不需要切换宿主当前面板。原生窗格显示在宿主主题背景上，只保留分隔线、焦点描边与错误/加载状态。
- 同步重写测试：单测校验工厂名、`embedded` 参数、原生 `phase/hero`、会话 facet、无自绘消息组件与焦点不退出分屏；浏览器测试校验每格挂载原生工厂、保留原生消息/工具/输入区且旧的摘要卡片不存在。

**1.9.1 — 搜索能猜词了，还能按工作区搜**

- **模糊搜索**：不再只认字面子串。标题前缀 → 词首 → 包含 → 子序列（`雷插` 命中「会话雷达插件开发」），跳过几个字多付几分，所以精确命中的永远排前面；字段也加权（标题 < 工作区 < 状态 < 正在做的事），空格分开的多个词是与关系。
- **`@工作区` 搜索**：输入 `@` 直接变成工作区选择器——列出还有会话的工作区及其数量，`Tab` 补全第一个，选定后只在这一栏里搜（`@dsh-dev 雷达`）；范围本身就是模糊的（`@dsh` → `dsh-dev`），底栏会挂着当前 `@` 范围与匹配数。
- 行上的解释更准：只有当词真的没落在标题里时，副行才改显示状态 / 正在做的事（以前靠分数阈值判断，模糊匹配一进来就会误判）。

**1.9.0 — 会话坞合并成一栏 · 修一批久藏的问题 · 新顺手动作**

- **活跃与固定合成一页**：五个页签收到四个（会话 / 分屏 / 接力 / 归档）。会话页上半是正在跑与等你的会话，一条横向分割线，下半是剩下的固定会话；既是活跃又是固定的会话只出现一次。旧快照里存着的 `active` / `pinned` 页签会自动落到「会话」，不会打开一个死页签。
- **筛选与折叠**：会话页顶部加了搜索框（按标题、工作区、状态、当前动作匹配，回车直接进入第一个匹配）和 全部 / 在跑 / 等你 / 待看 四个状态片；两段标题都能点一下折起来，计数跟着筛选走。活跃段按「等你处理 → 卡住 → 在跑 → 其余」排，不再是原始顺序。
- **`Ctrl`+`F` 悬浮搜索**：浮在页面上的一条搜索框，列出所有未归档会话——标题前缀优先，其次标题包含、工作区、当前状态与正在做的事；同一档内按「等你 → 卡住 → 在跑 → 最近」排，所以打开就能直接 `Enter`。`↑` `↓` 走位，`Enter` 进入，`Esc` 或点背景关掉；行上带状态轨、固定与「当前」标记，最多 40 行，底栏报总数。顶部标签栏的放大镜是同一条入口。
- **`Ctrl`+`Tab` 卡片切换器下线**：会话坞合并之后，它和「会话页 + 搜索框」是同一件事的两种画法，留着只是多一套要维护的状态；删除整套浮层、卡片与它自己的快捷键，`Ctrl`+`Tab` 交回宿主。找会话统一走 `Ctrl`+`F`（原来那条 `Alt`+`K` 一并让位）。
- **「铺满活跃」**：分屏页一次把正在活跃与已固定的会话依次铺进空窗格（上限 6 格），不用一格一格加。
- **Esc 收起会话坞**，左缘双击把宽度还原成 352px。
- **分屏布局跨重启保留**：冷启动时会话目录还是空的，旧代码拿这份空目录裁剪窗格 id，于是每次重启都会把分屏清空、下一次保存又把空布局写回 `localStorage`——和 1.8.1 修的固定列表同一类问题，这次轮到窗格；现在只有加载完成且非空的目录才有资格裁。
- **归档账本不再自己重算**：会话目录与工作区归档集是分开加载的，归档集还没到时旧代码把「不在归档集里」当成「被恢复了」，于是每次启动都把归档时间清掉重打——归档永远到不了 30 天，永远不会被清理。现在归档集就绪前不动作，且自动归档不再清除固定记录（显式归档仍然清）。
- **`apply_patch` 的改动终于看见了**：补丁把路径写在正文里，旧代码按「有没有 path 字段」筛，于是整次 `apply_patch` 被丢弃——那一轮的 diff 显示 0 个文件，勾上「同时回退文件」也提示没有可回退的内容。现在按补丁里的文件块统计，`*** Add File:` 的内容也能显示，并能反解成删除该文件（宿主回退接口新增 `delete-file`）。
- **会话在重启后不再丢「待验收」角标**：加载中的空目录不再清空未读记录。
- **归档后仍受固定保护**：删除候选读的是存储里的固定记录，而不是被投影成 `pinned:false` 的行。
- **自动归档的定时清扫不再动固定记录**；「固定会话自动受保护」因此也覆盖了「在别处归档但还留着固定」的会话。
- **小修**：`999500…999999` token 不再显示成 `1000k`；底部标签栏的中键 / `Delete` 只对固定标签生效（自动上栏的标签不再被「关」成固定）；拖动排序按目标 id 解析而不是按可见列表的下标；重连等待不再每次堆积一个 abort 监听；会话坞与分屏的指针捕获、窗格宽度观察器都会正确收尾；设置里的开关有了可读的名字（读屏器）。
- **代码收拾**：五个页签的空状态收成一个 `WsEmpty`，两段的标题收成一个 `WsGroupHead`；快捷键注册里五段重复的「先声明浏览器绑定、被拒再退回桌面绑定」收成一条 `register()`。

**1.8.1 — 固定的会话不再被重启清空**

- **固定列表跨重启保留**：冷启动时会话目录还是空的，旧代码拿这份空目录去裁剪固定的 id 顺序，于是每次重启都把标签栏、会话坞、切换器里的固定列表就地清空——下一次点固定又把这个空结果写回 `localStorage`，看起来就是"固定被重置了"。现在只有**已经加载完成且非空**的目录才有资格裁掉它确实不再带的会话。
- **归档不吃固定记录**：会话被归档时保留它的固定记录，只是暂时不给标签；取消归档后标签回到原来的位置、原来的顺序。归档与永久删除这两个显式动作仍然会取消固定。
- **固定会话的归档保护恢复生效**：开机时固定列表还在，`protectPinned` 才能认出这些会话，自动归档不会在启动 25 秒后把刚固定好的会话归档掉。

**1.8.0 — 分屏只加分割线**

- **分屏不再是一套新界面**：删掉面板标题栏（分屏监控 / 会话数 / 列数分段 / 加号 / 收起）、底部快捷键说明条、窗格头部（序号、标题、状态条、指标行、单屏 / 宽 / 高 / 分支 / 进入 / 移出六个按钮）。中间区域现在就是若干份真实会话界面，中间只加一条可拖的分隔线。
- **窗格与「原来那个会话界面」一模一样**：每格只渲染宿主的 `conversation.content`，不再叠加任何自家 chrome，宿主的信息一条不删；聚焦、卡住、等验收、等你处理四个状态改用边缘 1–2px 的细线表示，不占空间。
- **背景共用**：面板、网格、窗格、会话容器全部透明，宿主壁纸在整块区域连续铺开一份，不再每格各贴一次；同时把 `--dsr-center-left` 量出来，浮在角落的组件按真实会话列定位。
- **管理动作收进会话坞**：加一格、换会话、拖动换序、单屏、宽 / 高、移出、恢复等宽、列数，全在「分屏」页签里；屏幕上因此不多一个按钮。
- **固定按钮位置**：从右下角移到会话区域左上角（标签栏下方、会话栏右侧），并改为自己测量宿主列宽；分屏打开时自动让位隐藏（那时标签栏仍在，可以从栏上固定）。

**1.7.0 — 点进去就到 · 图标化操作 · 更耐看的颜色**

- **点卡片就是进会话**：雷达卡片、列表行、历史卡、用量卡、统计页会话行、会话坞的每一行，主点击都改成直接进入那个会话；要看详情改按行上的眼睛图标（详情仍在原来的侧边面板里）。以前「点一下先出详情、再点一下才进去」的两步没了。
- **操作全面图标化、命中区变大**：页签、卡片按钮、接力行的编辑 / 立即跑 / 删除、详情页脚的重命名 / 复制 / 报告 / 停止都换成图标按钮，基础尺寸 34px（卡片头 30px、会话坞 32px、浮标 46px），鼠标不再需要瞄准一两个字。
- **会话坞收敛**：页签改成图标＋短标签，计数只挂在当前页；每行行首多一条 3px 状态轨（运行绿 / 卡住红 / 等验收淡黄 / 等你处理橙），行尾图标默认半透明、悬停和当前行才亮起来——一屏能多放两行而不会看花。
- **颜色校准**：「等验收」从警告橙改成淡黄（`--dsr-review`），标签栏、切换器卡片、分屏窗格、会话坞与固定按钮用同一个色调；切换器卡片的灯点从右上挪到左上，和标签栏的位置对齐。
- **切换更轻**：暖会话缓存从 3 个 / 90 秒收到 2 个 / 45 秒，切会话先切宿主路由再合并发布，比原来少一次中间态渲染。

**1.6.0 — 会话管理器 · 一键固定 · 每格可调大小**

- **会话管理器**：左栏入口由「会话雷达」改名为「会话管理器」，雷达只是其中一个分区，页签依次是 雷达 / 工作区 / 用量 / 统计信息 / 搜索 / 接力。
- **接力分区**：管理器页里直接排接力、看最近执行日志、新建一条，不用先打开右侧会话坞；数据与会话坞的「接力」页签共用同一份。
- **固定改成一次点击**：右下角的小按钮从「展开固定列表」改成「固定 / 取消固定当前会话」，角标是固定总数，灯点报告固定会话里有没有在跑的、有没有等你验收的（全屏会话里最顺手）。
- **每格可调大小**：分屏窗格头部新增「占两列宽 / 占两行高」两个按钮，单格就能吃掉邻格的位置；被大格盖住的分隔条自动隐藏，其它分隔条照常拖。
- **入口图标换了**：「会话管理器」在左栏用列表＋雷达弧的图标，和页内雷达区分开。

**1.5.0 — 会话卡片切换 · 自动上栏 · 会话接力**

- **切换器重做**：会话不再分「置顶 / 最近两段」，改成一片卡片浮在当前页上——背景毛玻璃虚化、卡片依次浮起、选中描边高亮；每张只显示标题、本轮耗时、累计 token、轮数与状态灯（运行绿、超 10 分钟红、等验收淡黄）；顺序为「正在活跃 → 已固定」，无关会话不出现。支持 `1–9` 直达。
- **活跃会话自动上栏**：运行中 / 等你处理 / 等你验收的会话自动出现在顶部标签栏，整圈状态灯跟着变；关闭这类标签只是取消固定，它仍然在栏上。
- **分屏不再折叠左栏、不再共用聊天框**：删掉整套「折叠左栏 / 还原左栏」逻辑与统一输入框（`SplitComposer`、`SplitInputBridge`、`split.scope` 子槽）；每格使用宿主自己的输入框。列宽可拖，低于可读宽度时自动减少列数并往下排。
- **会话接力**：新增接力引擎与编辑器——按「跑完 / 验收后」触发，投递到本会话或别的会话，可指定模型与思考强度，可让上一轮模型按规范代写提示词，支持一次性、停用、立即执行与执行日志。
- **会话坞重排**：页签改为「活跃 / 固定 / 分屏 / 接力 / 归档」，页签选择跨开关记住（`setDockTab`）；活跃页签不再要求先固定，一行之内就能进入、固定、上锁、移出分屏。
- **测试与验收**：`verify-chrome.mjs` 增加切换器 / 固定按钮 / 管理器 / 接力四段浏览器断言，`verify-switcher.mjs`（现名 `verify-interactions.mjs`）重写为键盘走位与窗格配置。

**1.4.4 — 统一外观 · 自定义分屏布局**

- **去掉卡片外观配置**：设置里不再有底色 / 纹理两排开关，总览页的会话卡片、工作区卡片、历史行与用量卡片改成同一套表面——发丝描边、极淡的竖向提亮、一个高度层级，浅色与深色主题各一套 token。切换主题不再需要重新挑配色。
- **分屏布局可自定义**：窗格之间多了一条可拖拽的分隔条，改列宽 / 行高；方向键微调、双击恢复等宽，右上角「等宽」按钮一键还原。比例存进本机，重开、改窗格数、窗口缩放都按比例还原；窄窗口自动改成单列堆叠。
- **左侧会话栏**：打开分屏从不收起左侧会话栏（1.5.0 起删掉了这条设置项）。
- **移除浮动组件**：右侧常驻的雷达按钮与会话树浮动按钮都去掉了。雷达从左侧「会话管理器」或快捷键进入，会话树用右侧栏标签、分屏窗格的分支图标与雷达详情打开。
- **会话树子代理分区**：子代理会话不再混在轮次里，树底单独一块「子代理工作轨迹」折叠显示，标出从哪个会话、第几轮派出；旁边的「显示」勾选框可整套开关（偏好记住）。当前分支上的子代理仍留在路径里。

**1.4.3 — 切换范围按置顶 / 最近分组**

- `Ctrl`+`Tab` 切换器改成两段：上段「置顶会话」按标签栏顺序、是默认切换范围；下段「最近活跃」只收 24 小时内动过的会话（仍在运行 / 等你的除外），更旧的会话不再出现。
- 两段共用一个连续走位：继续按 `Tab` 会从置顶段进入最近段。

**1.4.2 — 浮起切换 · 统一输入框**

- 新增 `Ctrl`+`Tab` 浮起切换器：所有活跃会话铺成卡片，按住 `Ctrl` 连点 `Tab` 走位、松手进入，`Esc` 取消；只在打开时挂载，列表在打开时固定，进出一次动画。
- 分屏底部新增**多会话统一输入框**：一个输入框，消息发给当前聚焦的窗格（走宿主 `setDraft` + `submit`）；窗格自己的输入框默认收起，等审批时状态条给出「处理」一键切回。
- 右侧会话坞的「分屏」页签可以为每一格换会话（也可互换），并支持拖动窗格换顺序；把「固定」里的会话拖到窗格上即可替换该格。
- 分屏窗格支持拖动序号换位置（事件委托实现，拖动过程中不重渲染任何窗格）。
- 性能与动画：窗格 memo 比较保持标量、统一输入框与计时器各自独立渲染，切换器面板 `contain: layout paint` + 轻量遮罩，全部动效只动 transform/opacity 并尊重「减少动态效果」。

**1.4.1 — 分屏修复**

- 修复分屏打不开：面板注册时错误地重复声明了宿主已有的 `main.conversation` 子槽，注册被拒，`selectPanel` 因此一直报「main panel 未注册」。现在改用宿主可复用的 `conversation.content` 工厂，并只声明属于自己的会话作用域子槽。
- 新增会话标题栏右侧的分屏图标，作为最直接的入口；进入分屏后左侧工作区栏自动收起，回到会话时自动还原。
- 「分屏」页签与顶部标签栏的入口保持可用。

**1.4.0 — 会话窗口系统**

- 新增分屏监控：最多 6 个会话并排，每个窗格都是真实会话（可以对话、批准、看流式输出），`Alt`+`1–6` 聚焦、`Alt`+`[` `]` 切换、单屏、2 / 3 列、随时增删。
- 固定会话的窗口管理改成浏览器形态：顶部标签栏 + 右侧会话坞，原来「小快捷栏 / 会话卡片 / 图标按钮」三种模式整套移除。
- 会话树补上逐轮 diff（总量条 + 逐文件行级差异），并新增「回退到任意一轮」：默认只切对话，可勾选同时写回工作区文件（写回前备份，失败逐条报告）。
- 新增自动归档：沉默 N 天归档、归档 M 天删除（默认都是 30 天，可自定义），支持给会话上锁免除自动清理。
- 精简：删除 49 条无引用样式、一次性脚本与失效测试；`pnpm verify` 一条命令跑完构建 + 单元测试 + 浏览器交互检查。

**从 1.3 升级**：旧版本的三组会话树入口偏好（`treeEntry` / `treeFabPos` / `treeFabYield`）不再生效，会被忽略；会话树入口现在是右侧栏标签、分屏窗格的分支图标与雷达详情里的面板。固定会话、分屏布局和归档账本会保留，但旧的分屏窗格 id 若已归档会自动丢弃。

### 截图

<img alt="顶部标签栏" src="docs/screenshots/session-chrome.png" width="900" />


<img alt="右侧会话坞：活跃与固定同栏（分割线分开）/ 分屏 / 接力 / 归档" src="docs/screenshots/session-dock.png" width="340" />

<img alt="会话树：逐轮指令、回复与这一轮的 diff" src="docs/screenshots/session-tree.png" width="340" />

<img alt="自动归档：两个期限、固定会话保护、到期数量" src="docs/screenshots/settings-archive.png" width="340" />

<img alt="会话雷达总览" src="docs/screenshots/overview.png" width="820" />

<img alt="会话管理器 · 接力分区" src="docs/screenshots/session-manager.png" width="820" />

<img alt="统计信息与自定义区间" src="docs/screenshots/statistics.png" width="820" />

### 安装

三种方式，任选一种。发布包已上传到 GitHub Release，`latest` 指向上表版本。

**1. 在 DSH 里添加（推荐）**

打开你实际使用的 DSH 实例，在 **插件 → + 添加插件** 中粘贴发布包地址：

~~~text
https://github.com/abelian2E47/dsh-session-manager/releases/latest/download/dsh-session-manager-1.4.4.tgz
~~~

安装完成后重启 DSH，或等插件配置热重载生效。打开 Web GUI 后：左侧导航出现「会话管理器」，顶部出现标签栏（固定会话后才有内容）。

**2. 用 npm / pnpm 安装到项目里**

~~~bash
# pnpm（DSH 的 profile 就是 pnpm 管理的，直接可用）
pnpm add https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.4/dsh-session-manager-1.4.4.tgz
pnpm add github:abelian2E47/dsh-session-manager#v1.4.4

# npm 12 默认禁止 remote / git 依赖，需要显式放行
npm install --allow-remote=all https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.4/dsh-session-manager-1.4.4.tgz
npm install --allow-git=all github:abelian2E47/dsh-session-manager#v1.4.4
~~~

装好后包本身导出宿主半边（`lib/index.js`，`name = 'session-manager'`）和浏览器半边（`lib/client.js`），随包带 `cordis.patch.yml`，不需要再构建。

**3. 本地打包**

~~~bash
npm pack            # 生成 dsh-session-manager-1.4.4.tgz
pnpm add ./dsh-session-manager-1.4.4.tgz
~~~

> **别直接 `npm i dsh-session-manager`**：npm 仓库里的同名包 `dsh-session-manager@0.7.11` 是另一个作者的另一个插件（`hkkz9522/dsh-session-manager`），装下来不会得到这个插件。本插件目前只通过 GitHub Release 分发；上面的地址都锁定了版本与 tag。

校验和（SHA-256）：以对应版本 Release 页面上列出的 `dsh-session-manager-1.4.4.tgz` 校验值为准。

### 目录

| 路径 | 内容 |
| --- | --- |
| `src/core.mjs` | 无框架内核：事件归约、轮次视图、diff 解析、pi 风格条目树、分支森林、归档策略 |
| `src/controller.mjs` | 雷达控制器：轮询、快照、固定 / 分屏 / 归档 / 分叉 / 私有 Git action |
| `src/ui.js` | 雷达面板、总览页、统计页、pi 风格会话树、私有 Git 树与入口 |
| `src/workspace-ui.js` | 浏览器式窗口：标签栏、会话坞、分屏管理、设置 |
| `src/split-ui.js`、`src/split-css.mjs` | **分屏（重写）**：独立会话引用、原生内嵌会话工厂、网格 / 分隔条 / 焦点 / 错误边界与对应主题样式 |
| `src/styles.mjs`、`src/workspace-css.mjs` | 两套样式（雷达 / 窗口系统），只用主题 token |
| `lib/index.js` | 宿主半边：删除归档会话日志、Git 快照路由、`turn/end` 自动提交 |
| `lib/git-snapshots.js` | 隔离的每工作区私有 Git：基线、逐轮提交、历史/差异、带自动备份的恢复 |
| `scripts/build-client.mjs` | 把上面几块拼成 `lib/client.js`（ModuleLoader 单文件） |
| `docs/ARCHITECTURE.md` | 架构说明：分层与数据流、每个文件的职责、插槽机制、CSS token 体系，以及由浅入深的改造练习 |

想弄清代码怎么组织、或准备动手改，先读 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

开发时：`pnpm build` 生成 `lib/client.js`；`pnpm harness` 生成 `test/chrome-harness.html`，用真实组件 + 假快照预览标签栏、会话坞、分屏、pi 风格会话树、Git 树与设置；`pnpm shots` 把这些界面截图到 `.local/shots/`；`pnpm test` 跑 `test/*.test.mjs`；`pnpm verify` 一次跑完构建、单元测试和 `scripts/verify-chrome.mjs` 的浏览器交互检查。

### License

MIT

---

## English

A browser-like window system for parallel DSH sessions. A top tab strip pins the sessions you are watching; a right-hand dock manages pinned, split and archived sessions; and the split board starts with — and caps at — three native sessions side by side, with a configurable default pane count and layout in settings; every session row and split pane also opens a native-style per-session panel for background jobs, progress, subagents and deliverables. Each pane is the **real conversation** (composer, tool cards, approvals, streaming), not a telemetry card. The session tree is rewritten after pi agent's entry tree: individual user, assistant and tool entries rendered with branch connectors, a highlighted active leaf, fold/search/filter modes and local bookmarks. Forked DSH sessions share their inherited ancestry and split only at the fork point. File recovery is deliberately separate: each workspace opts in individually to an **isolated private Git snapshot repository** under DSH data, where a baseline is recorded on enable and every finished turn with file changes creates exactly one commit. The Sidebar's **Git** view shows those commits, changed files and diffs, and can restore workspace files with an automatic safety snapshot first; the conversation and the workspace's own user-managed `.git` are never changed by it. Idle sessions archive after a month, archives are deleted a month later, both windows are configurable, and any session can be locked so the cleaner never touches it.

### Features

- **Top tab strip**: pinned sessions as browser tabs with state dots, unread badges and a split marker; drag to reorder, middle-click or × to unpin, `+` to search and pin, and two icons for the split board and the dock (the tree lives in the right Sidebar's own tab).
- **Right dock**: four tabs — sessions / split / relay / archive — each with an icon, a short label and its own count; a draggable left edge (double-click resets to 352px) and `Esc` closes it. The **sessions page keeps live and pinned sessions in one column**: live sessions on top, a rule across the width, the rest of the pin order below, and a session that is both appears once. Above them sits a filter row — a search box (Enter opens the first match) and four state chips (all / running / waiting / unseen) — and both blocks fold from their headers. Every row carries the 3px state rail (green running, red stalled, pale yellow awaiting review, amber awaiting you); clicking a row **enters that session**, and the three icons on the right put it on the split board, lock it, or pin it. Pinned rows drag to reorder. The split tab sizes the board and adds panes ("fill" drops in every live and pinned session at once); the archive tab holds the policy and the archived list (restore, lock, delete).
- **Split board, rebuilt on the native conversation**: a fresh board defaults to three panes and a hard cap of three keeps the renderer safe; a persisted six-pane board is trimmed on load. Default pane count and default layout are settings, and the panes sit in a resizable grid. `Ctrl`+`F` inside the focused pane replaces that pane on Enter instead of leaving the board. The plugin no longer draws message summaries or a custom collapsed transcript. Its main seat declares one private session-scoped child slot, so the host supplies a bound `SessionProvider` and `renderSlot`; each pane retains its own session with the `conversation` facet and calls the host's official `renderFactorySlot('conversation.content', { variant: 'embedded', … })`. Messages, reasoning, tool calls, diffs, approvals, streaming, model/attachment controls and the composer are all DSH's own components on DSH's theme tokens, each bound to its own session. Incompatible hosts or failed panes show an error and retry action, never fabricated transcript rows. Click to focus (`Alt`+`1–6`, `Alt`+`[` `]` to cycle), solo a pane, pick columns, add or remove sessions at any time. **Your layout, your call**: drag dividers to size columns and rows (arrow keys for fine steps, double-click for even tracks), and the ratios are remembered with the board.
- **pi-style session tree**: the first tab of the right Sidebar's tree surface lists individual `user`, `assistant` and `tool` entries from the append-only event log, drawn as one tree with `├─`/`└─`/`│` connectors. The current leaf and its root-to-leaf path are marked. Search, filters (default / no tools / user only / bookmarked only / all), branch folding and per-entry bookmarks (stored locally) sit on the same flattened rows. Forking a user entry follows pi's default: cut **before** that prompt, using DSH's fork primitive for a new child session; entries are shared back into the parent's ancestry and only post-cut entries become branch children. Sub-agent traces stay in their own collapsible section with a Show checkbox.
- **Session tree popup (`Alt`+`Shift`+`T`, Web `Ctrl`+`Alt`+`Shift`+`T`)**: the same `PiTreeView` as the right Sidebar tab, floated over the page for the focused split pane or current session. It opens with the tree search focused; `Esc`, the backdrop, the close button or the shortcut again dismisses it; "open in sidebar" hands it back to the persistent tab. Search, filters, folds, bookmarks, rewind and sub-agent traces behave identically.
- **Quick-open filters (`Ctrl`+`F`)**: `@Act` narrows to active sessions (running, waiting or awaiting review) and `@Pin` narrows to pinned sessions in the reader's pin order; both accept trailing keywords (`@Act login`). The `@` picker lists function filters and workspaces together. A workspace literally named `Act` or `Pin` stays reachable by picking it from the picker or quoting it (`@"Act" keywords`); a bare trigger is always the filter. `Alt`+`P` pins or unpins the highlighted row without closing the palette, and pinned rows can be dragged onto another pinned row to reorder the shared pin list.
- **Isolated Git snapshots and file restore**: opt in **per workspace** from the Sidebar's **Git** tab. Enabling creates a private repository under DSH data (`~/.dsh/session-manager/git` by default, override with `DSH_SESSION_MANAGER_GIT_HOME`) and records a baseline. The Host watches `turn/end`; each turn that leaves file changes (including files ignored by the workspace's `.gitignore`) makes one commit, clean turns make none, and repeated events for the same session/turn are deduplicated. The private repo never lives in the workspace, and Git commands strip inherited `GIT_*` variables, disable system/global config and hooks, and avoid the workspace's own `.git`; if DSH data happens to be inside the workspace, that directory is explicitly excluded from snapshot coverage. The Git view lists commits on its own `main` rail, expands files and unified diffs, and offers **restore workspace to this snapshot**. Restore touches files only, keeps the conversation intact, first commits current work as a `safety` snapshot, then appends a new `restore` commit (history is never rewritten); restoring the safety commit undoes the rollback. Disabling stops new automatic snapshots but keeps history; re-enabling records a fresh baseline. The old reverse-edit dialog and host `session-manager.revert` route are removed.
- **Auto archive**: 30 days of silence archives, 30 days of archive deletes, both adjustable from 1 to 3650. Running, blank, locked and (by default) pinned sessions are never touched, the sweep runs every 30 minutes while the page is visible, and the manual run needs a second click before it deletes anything.
- **Protection**: the lock on any row, card or detail makes a session immune to both automatic steps.
- **Session manager** (former radar): the Sidebar entry opens a page with six sections — radar / workspaces / usage / statistics / search / relay. The radar keeps the live matrix with filters and sorts, stall detection with a configurable window, and statistics over any range with per-round token attribution. Cards and rows **enter the session on click**; the eye icon opens the side detail. Relay rules can be created, run and inspected from the same page.

### Shortcuts

`Ctrl`+`F` floats the quick-open search over every session that is not archived, `Alt`+`R` toggles the radar, `Alt`+`Shift`+`S` the split board, `Alt`+`Shift`+`T` the session tree popup, `Alt`+`1…3` focuses a pane, `Alt`+`[` `]` cycles the current list, `Alt`+`T` switches pinned/active sessions in the single bar and dock list, `Alt`+`P` pins the current session (and inside `Ctrl`+`F`, the highlighted one). Browsers reject `Alt` as a lone modifier, so the Web build uses `Ctrl`+`Alt` instead.

### Install

Three routes; the package is on GitHub Releases and `latest` points at that build.

**1. Inside DSH (recommended)** — **Plugins → + Add plugin**, then paste:

~~~text
https://github.com/abelian2E47/dsh-session-manager/releases/latest/download/dsh-session-manager-1.4.4.tgz
~~~

**2. npm / pnpm** (DSH profiles are pnpm-managed, so pnpm needs no flags):

~~~bash
pnpm add https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.4/dsh-session-manager-1.4.4.tgz
pnpm add github:abelian2E47/dsh-session-manager#v1.4.4

# npm 12 blocks remote/git deps by default: opt in explicitly
npm install --allow-remote=all https://github.com/abelian2E47/dsh-session-manager/releases/download/v1.4.4/dsh-session-manager-1.4.4.tgz
npm install --allow-git=all github:abelian2E47/dsh-session-manager#v1.4.4
~~~

The tarball ships both halves (`lib/index.js`, `lib/client.js`) and `cordis.patch.yml`; nothing is built on install.

**3. Local build** — `npm pack` then `pnpm add ./dsh-session-manager-1.4.4.tgz`.

> Do **not** run `npm i dsh-session-manager`: the registry package of that name (`0.7.11`) is a different plugin by another author (`hkkz9522/dsh-session-manager`). This plugin is distributed through GitHub Releases only; every URL above pins a version and tag.

SHA-256: the value published on that version's Release page for `dsh-session-manager-1.4.4.tgz`.

Everything is stored in the browser's `localStorage` under `dsh.sessionRadar.v1.`.

### Changelog

**Unreleased — session tree shortcut popup and active/pinned quick-open filters**

- Added the `SessionTreePopup` overlay and `Alt`+`Shift`+`T` (Web `Ctrl`+`Alt`+`Shift`+`T`): it renders the same `PiTreeView` as the Sidebar tab for the focused split pane or current session, focuses its search on open, closes on `Esc`/backdrop/close/shortcut, and can hand off to the Sidebar tab. It is registered as `session-manager.treePopup` with shortcut `sessionRadar.treePopup`.
- `Ctrl`+`F` gained `@Act` (active sessions) and `@Pin` (pinned sessions in pin order), composable with keywords. The `@` picker offers both filters and workspaces; a workspace named `Act` or `Pin` remains selectable through the picker or the quoted literal form `@"Act" …`.
- Inside the palette `Alt`+`P` toggles the highlighted session's pin without closing it. Pinned rows are draggable and reorder the shared pin list by dropping onto another pinned row.
- Unit and browser interaction checks cover the popup lifecycle, split-pane targeting, filters, same-named workspaces, in-place pinning and drag reordering.

**Unreleased — split view rebuilt on native embedded conversations**

- The split renderer now lives in its own `src/split-ui.js` and `src/split-css.mjs`; the custom turn previews, last-four-turns feed and fallback transcript cards are deleted.
- The `main#session-manager.split` seat declares a private session-scoped child slot. The host therefore supplies `SessionProvider` and a bound `renderSlot`; the child occupant calls `renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero, … })` instead of misusing `main.conversation` or redeclaring host-owned slots.
- Every pane retains its session with `sessions.retain(id, { source: 'sessionSplit', facets: { conversation: true } })` and releases it on unmount. Native messages, reasoning, tools, diffs, approvals, streaming and the pane's own composer stay intact on the host theme; the plugin adds only separators, a focus outline, loading/error notices and a recoverable boundary.
- Focusing a pane only records read/focus state; it never calls host `openSession()`, which selects the normal conversation panel and would immediately unmount split view. Native composers already submit through their own bound sessions. Unit and browser checks assert the native factory and parameters, per-session facet, independent native composers, no host navigation on pane focus, and the absence of custom collapsed-message UI.

**1.9.1 — the search guesses, and takes a workspace**

- **Fuzzy matching**: prefix, then word start, then substring, then subsequence (`雷插` finds 会话雷达插件开发), with a per-skipped-character penalty so exact hits stay on top; per-field weighting (title, workspace, status, current action) and space-separated words AND-ed together.
- **`@workspace`**: typing `@` turns the field into a workspace picker with per-workspace counts, `Tab` completes the first one, and everything after the scope searches inside it (`@dsh-dev 雷达`). The scope is fuzzy too (`@dsh` finds `dsh-dev`) and the footer keeps showing it.
- The row's explanation is accurate now: it falls back to the state / current action only when no word landed in the title.
**1.9.0 — one dock column, a batch of old bugs, a few new gestures**

- **Live and pinned share one page**: five dock tabs became four (sessions / split / relay / archive). The sessions page lists what is live on top, a full-width rule, then the rest of the pin order; a session that is both appears once. A stored `active` / `pinned` tab opens the sessions page instead of a dead one.
- **Filter and fold**: a search box (title, workspace, state or current action; Enter opens the first match) and four state chips (all / running / waiting / unseen); both blocks fold from their headers and the counts follow the filter. The live block now sorts blocking-first, then stalled, then working, then the rest.
- **Quick open (`Ctrl`+`F`)**: one floating search field over the page. It lists every session that is **not archived** and matches **fuzzily** — title prefix first, then a word start, a substring, and finally a subsequence (skipped characters cost points, so an exact hit always wins), weighted by field (title, then workspace, status, current action); words separated by spaces are AND-ed. Typing `@` turns the field into a workspace picker: it offers the workspaces that still hold sessions with their counts, `Tab` completes the first, and everything after the scope searches inside it (`@dsh-dev 雷达`) — the scope name is fuzzy too, so `@dsh` finds `dsh-dev`. Ties fall back to the dock's triage order, so the row you most likely meant is already highlighted. `↑` `↓` walk, `Enter` jumps (and focuses the matching pane when the split board has it), `Esc` or a click on the backdrop closes it. Rows carry the state rail plus pinned/current tags; at most 40 render and the footer reports the full count. The field owns the gesture itself, so the browser's own find-in-page steps aside inside this app; the tab strip's magnifier opens the same field.
- **"Fill"**: one click on the split tab drops every live and pinned session into the empty panes (up to six).
- **Quick open (`Ctrl`+`F`)**: a floating field that searches every non-archived session — fuzzily (prefix, word start, substring, subsequence) with per-field weighting — and jumps to the highlighted row with Enter. `@workspace` narrows to one workspace, with `Tab` completing the picker.
- **The `Ctrl`+`Tab` card sheet is gone**: once the dock merged live and pinned into one page, the sheet was a second way to draw the same question. Its overlay, cards and shortcut are removed and `Ctrl`+`Tab` goes back to the host; searching sessions is `Ctrl`+`F`.
- **`Esc` closes the dock**; double-clicking its left edge restores the 352px width.
- **The split layout survives a restart**: the stored panes were pruned against an empty catalog during boot, so every restart emptied the board and the next save wrote the empty layout back — the 1.8.1 pin bug, one call further down. Only a loaded, non-empty catalog may prune now.
- **The archive ledger stops re-dating itself**: the session catalog and the workspace archive set load independently; an archive set that had not arrived was read as "restored", so every startup reset the stamp and no archive ever reached its 30-day purge. Reconciliation now waits for the loaded set, and the automatic sweep no longer drops pin records.
- **`apply_patch` edits are finally visible**: a patch names its files inside the body, and the old path gate threw the call away — the round showed zero changed files and "rewind files too" claimed there was nothing to undo. Blocks are parsed now, `*** Add File:` content is counted, and a created file inverts to a delete (new `delete-file` op in the host rewind route).
- **Unread badges survive a restart**, archived-but-pinned sessions stay protected from the purge, and the timer sweep no longer destroys pin bookkeeping.
- **Smaller fixes**: token counts between 999,500 and 999,999 read `1M` instead of `1000k`; middle-click or `Delete` only closes pinned tabs (an auto tab was being turned into a pin); drag-reorder resolves its target by id instead of an index into a filtered list; the reconnect loop no longer leaks an abort listener per attempt; the dock drag and the board's width observer clean up after themselves; settings switches have accessible names.
- **Tidied**: five page empty states became one `WsEmpty`, both block headers one `WsGroupHead`, and the shortcut declarations collapsed from five copies of the "web binding first, desktop fallback second" dance into one `register()`.

**1.4.4 — one appearance, a layout you can drag**

- **Card appearance settings removed**: no more tint or texture switches. Session cards, workspace cards, history rows and usage cards now share one surface — hairline edge, a barely-there vertical sheen, one elevation — with light and dark tokens.
- **Custom split layout**: a draggable divider between panes resizes columns and rows; arrow keys nudge, double-click restores even tracks, and the header's “等宽” button resets everything. Ratios persist with the board and survive a reload or a different pane count; narrow windows fall back to a single stacked column.
- **Left column**: opening the board never folds the workspace column, and it never opens a second workspace layer — new panes appear to the right of the existing layout.
- **Floating pieces removed**: the right-edge radar button and the floating session-tree button are gone. The radar opens from the Sidebar entry or its shortcut; the tree opens from the Sidebar tab, the split pane's branch icon and the radar's detail panel.
- **Sub-agent section in the tree**: sub-agent sessions are no longer mixed into the rounds; they get their own collapsible *sub-agent traces* section, labelled with their parent session and round, with a **Show** checkbox for the whole section.

**1.4.0 — session window system**

- New split board: up to six sessions side by side, every pane a real conversation (composer, approvals, streaming), with `Alt`+`1–6` to focus, `Alt`+`[` `]` to cycle, solo, 2/3 columns, and sessions added or removed at any time.
- Pinned sessions became browser chrome: a top tab strip plus a right dock. The old three quick-navigation modes (small bar / cards / icon buttons) are gone.
- The session tree gained a per-round diff strip and line-level diffs, plus **rewind to any round**: conversation only by default, or conversation and workspace files together (files backed up first, failures reported per file).
- New auto archive: archive after N idle days, delete after M archived days (30/30 by default, both configurable), with per-session lock-out.
- Slimmed: 49 unreferenced style rules, one-off scripts and stale tests removed; `pnpm verify` runs build, unit tests and the browser interaction check in one command.

**Upgrading from 1.3**: the old tree-entry preferences (`treeEntry` / `treeFabPos` / `treeFabYield`) are ignored. The tree entry is now the right Sidebar's tab, the split panes' branch icon and the radar's detail panel. Pins, the split layout and the archive ledger are kept, though archived panes drop out of an old split.

### License

MIT
