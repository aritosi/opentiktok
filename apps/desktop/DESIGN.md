# DESIGN.md · 抖音工作台

桌面端、本地优先、信息密度中等。目标是「像系统自带的专业工具」：克制配色、清晰层级、真实状态、不靠装饰制造高级感。

## 视觉方向

- **基底**：macOS 原生窗口感 + 蓝白强调色。中性灰背景、白色内容面、1px 发丝线。
- **强调色**：`#0B63F6`（浅色）/ `#4D8DFF`（深色），只用于主按钮、选中导航、焦点与可交互强调。
- **不用**：品牌渐变、发光、彩色插画、玻璃卡片、装饰性动效、模板化大圆角卡片网格。
- **层级**：优先用字重、字号、留白与发丝线，而不是阴影。卡片阴影仅为 1px 级。
- **圆角**：控件 8px、卡片 12px、弹层 14px、胶囊 999px。
- **字体**：`-apple-system` / SF Pro Text / PingFang SC；正文 13px，辅助 11–12px，页标题 21px，行高 1.55。

## Tokens

全部定义在 `src/renderer/styles/globals.css`。组件只引用语义 token。

| 组 | Token | 浅色 | 深色 |
| --- | --- | --- | --- |
| 背景 | `--wb-bg` | `#f4f4f6` | `#17181b` |
| 内容面 | `--wb-surface` | `#ffffff` | `#202226` |
| 次级面 | `--wb-surface-2` | `#f7f7f9` | `#26282d` |
| 主文字 | `--wb-text` | `#16181d` | `#f0f1f3` |
| 次文字 | `--wb-muted` | `#6b7078` | `#a0a4ab` |
| 弱文字 | `--wb-faint` | `#686d76` | `#8a8f98` |
| 线 | `--wb-line` | `#e4e5e8` | `#32343a` |
| 强调 | `--wb-accent` | `#0b63f6` | `#4d8dff` |
| 成功 | `--wb-success` | `#0f7a4d` | `#5ccf9a` |
| 待确认 | `--wb-warn` | `#8a5a00` | `#e2b45c` |
| 危险 | `--wb-danger` | `#b42318` | `#ff8177` |

对比度（WCAG，浅色）：主文字 17.76:1，次文字 4.98:1，弱文字 5.20:1，强调 5.09:1，成功 4.8:1，危险 5.75:1。深色弱文字 5.46:1。

## 布局

- 最小窗口 1280×800；默认 1440×920。
- 侧栏 228px，可收起 66px；顶栏 52px，作为窗口拖拽区（可交互元素 `no-drag`）。
- 主内容最大宽度 1120px，左右 32px；页头与内容之间 24px。
- 页面滚动只发生在主内容区，切换路由回到顶部。
- 列表行高约 52–64px；卡片头部 52px。

## 组件状态

每个数据页面必须实现四态：骨架、空、错误、成功。写操作额外有：待确认、执行中、结果待确认、失败。

- 状态三重编码：文字 + 图标 + 颜色。`unknown` 永远不是绿色。
- 按钮使用动词 + 对象：「生成确认单」「确认提交回复」「开通内部」，不用「确定」。
- 错误详情留在页面/任务详情，toast 只做「已复制」类轻提示。
- 表单在 blur 与 submit 双触发校验；错误定位到字段。
- 焦点环 2px 强调色；弹层 Esc 关闭；隐藏 checkbox 保留原生语义。

## 动效

见 `docs/motion-guidelines.md`。原则：只动 `transform`/`opacity`，时长 120–320ms，尊重 `prefers-reduced-motion`。

## 参考

见 `docs/design-resources.md`。已采用/否决的案例见 `docs/design-decisions.md`。

## 审计

- `audit_ui.py`：无 high/critical；中风险为 Tailwind 任意值使用较多（刻意保持 px 精确度）、侧栏宽度过渡、加载动画无限循环。
- 焦点、`prefers-reduced-motion`、发丝线、四态页面均有实现。
- 已知接受项与原因记录在 `docs/design-decisions.md`。

## 1.1 组件补充

| 组件 | 规范 |
| --- | --- |
| Segmented | 3px 内边距、滑动 thumb、200ms；用于封面来源、可见范围、主题、搜索类型、请求节流 |
| Command Palette | 560px、顶部 16%、⌘K 开关、↑↓/Enter/Esc、分组与快捷键提示 |
| Inspector | 右侧 460–520px 抽屉，260ms 滑入，Dialog 焦点陷阱与 Esc |
| Row Menu | Base UI Menu，右键或「⋯」触发，危险项使用 danger 色 |
| Slider | 原生 range + accent 进度轨道，用于封面帧；数值实时显示 |
| Toolbar | 44px 高、发丝线分隔、筛选与计数右对齐 |
| Search Field | 8px 圆角、前置图标、可选快捷键提示 |
| Progress | 2px 轨道；确定进度用宽度过渡，能力检查用不定进度 |
| Page Skeleton | 标题 + 描述 + 首屏卡片，尺寸接近最终布局 |

交互状态：所有控件具备 hover / active / focus-visible / disabled / loading；Segmented 与 Tabs 使用 `aria-pressed` 或 `data-active`，菜单与弹层由 Base UI 提供键盘与焦点语义。

图标：全部经 `src/renderer/components/icons.tsx` 语义化导出，页面不得直接依赖图标包。

## 1.1 布局调整

- 顶部工具栏不再重复页面标题；页面标题只出现一次。
- 侧栏底部表达「抖音已连接 / 等待连接 / 需要准备连接」，不暴露 CLI 版本。
- 设置页把路径、协议、指纹、请求节流收进「技术信息」折叠区。
- 首次连接为独立全屏路由，不显示工作台侧栏，只有一个主行动。
- 历史类型改为 2×2 选择块，避免窄侧栏内换行。

## 1.1 内容规则

- 页面标题用名词（作品、评论、搜索、历史、任务），不使用「管理 / 运营 / 工作台」后缀。
- 删除解释显而易见的副标题；保留审核、不可逆、权限与异常说明。
- 技术术语（CLI、schema、response_json、tos_object_key）只出现在高级/诊断层。
