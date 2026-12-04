# 动效规范

全局唯一参数来源：`src/renderer/styles/globals.css` 的 `--motion-*` 变量。组件不得新增硬编码时长。

| 类型 | 时长 | Token | 用途 |
| --- | --- | --- | --- |
| 点击反馈 | 120ms | `--motion-click` | 按钮底色/边框、按压位移 0.5px |
| 淡入淡出 | 160ms | `--motion-fade` | Toast、遮罩 |
| 局部状态 | 200ms | `--motion-state` | Switch、侧栏宽度、Tab |
| 弹层 | 260ms | `--motion-overlay` | 对话框/检查器进入 |
| 页面导航 | 280ms | `--motion-nav` | 页面淡入 + 6px 上移 |
| 主题切换 | 200ms | `--motion-fade` | View Transitions 交叉淡入 |

曲线：

- 标准：`cubic-bezier(0.2, 0, 0, 1)`
- 展开/弹层：`cubic-bezier(0.32, 0.72, 0, 1)`

规则：

1. 页面切换只做 6px 位移 + 淡入，不做整树缩放；断点变化与窗口缩放不加动画。
2. 对话框只对 `opacity` / `transform` 动效；不使用布局属性过渡。
3. 列表不使用逐项交错动画，避免长列表持续占用合成。
4. 加载指示器允许无限旋转/脉冲；不使用装饰性循环动画。
5. `prefers-reduced-motion: reduce` 下所有进入动画降到 1ms，并移除位移/缩放。
6. Electron 下不为整个 `body` 添加 `transition: all`；侧栏宽度过渡是唯一布局动画，用于保持折叠连续性。
7. 检查器从右滑入 260ms，关闭反向；命令面板从顶部 4px + 淡入；两者都可被 Esc 立即中断。
8. 分段控件使用 transform 移动 thumb，不改变布局；主题切换使用 `document.startViewTransition`，减弱动效时直接切换。
9. 列表使用 `content-visibility: auto` 控制离屏绘制，不引入逐项动画。

验收：

- 快速连点、Esc 关闭、切换路由、长文本、空列表、深浅色下无闪烁/重影/跳帧。
- 键盘 Tab 可见焦点；读屏可读状态文案。
