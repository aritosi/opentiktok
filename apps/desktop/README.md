# 抖音工作台 · Desktop

本地优先的抖音运营桌面应用。打开软件、点击连接、扫码授权即可开始工作，不需要终端、环境变量或手工安装 CLI。

![总览](docs/screenshots/12-overview.png)

## 产品体验

- **一次点击完成准备**：首次启动从抖音官方发行源下载连接组件，验证 SHA-256，解压到应用目录；不污染系统、不要求 Node.js。
- **扫码即连接**：二维码在应用内展示；关闭对话框立即停止轮询；支持过期刷新、重新连接与授权失效提示。
- **稳定的账号态**：登录、业务查询与写入固定同一组件、同一凭据目录；应用不会因为升级或重启切换登录身份。
- **面向运营的页面**：总览、发布、作品、评论、搜索、历史、AI 分身、Agent、任务和设置，全部使用短标题、渐进式信息与真实状态。
- **确认后才写入**：发布与评论先生成可核对的内容快照，10 分钟内有效；结果不确定时只做只读对账，不自动重发。
- **桌面级交互**：⌘K 命令面板、右键菜单、右侧检查器、滑动分段控件、封面帧滑杆、工具栏、统一骨架/空/错误/成功状态。

## Agent Native（1.2）

- **统一 Agent**：首页自然语言入口、独立会话工作区、多轮工具调用、流式输出、取消、会话历史；与「抖音分身」在同一入口下分工，不再出现两个 Agent。
- **真实数据闭环**：登录/启动/刷新/切换账号/发布后自动同步账号资料、作品、评论；SQLite 镜像先展示、后台更新。
- **BYOK**：OpenAI Compatible、Anthropic、Gemini；安全存储密钥、连接/模型列表/工具能力测试、Token 用量。
- **创作中心**：选题、脚本、草稿、计划、灵感、素材；Agent 生成内容直接落库。
- **账号记忆**：真实数据/用户设定/AI 推断分离，按账号隔离，可编辑、删除、清空。
- **自动化**：定时同步与定时 Agent 任务；应用内启停、立即执行。
- **可插拔 Skills**：内置账号诊断、选题策划、标题优化、评论处理、一周计划、内容复用；支持 `userData/skills/*.json`。

架构与工具清单见 [docs/agent-runtime.md](docs/agent-runtime.md)。

## 功能范围（M0–M11）

- CLI 发现、安装、更新、版本/命令树/协议探测、超时与取消、脱敏日志。
- 扫码登录、授权状态、多账号档案、独立登录态、退出与重新连接。
- 首页：真实账号资料、粉丝/关注/获赞/作品、最近作品、刷新、Agent 输入框、最近任务。
- Agent：多步骤工具调用、流式内容、工具状态、停止、历史会话、记忆、自动化。
- 创作中心：选题、脚本、草稿、计划、灵感、素材与发布跳转。
- 发布：素材快照与 SHA-256、封面（首帧/图片/时间点）、文案、可见范围、确认、上传/投稿拆分、对账、重复素材提醒。
- 作品与关系：分页、详情检查器、文本、作品 ID 复制、喜欢/收藏/互关/关注与导出。
- 评论：两级树、草稿自动保存、逐条确认、回复对账。
- 搜索：综合/视频/图文/用户、游标分页、沉淀、标注、CSV/JSON 导出。
- 历史：观看/直播/评论/搜索，单位提示与个人数据导出确认。
- AI 分身：判重、协议、人设、音色、场景、热切换。
- Agent：模板、ZIP 校验、上传、发布、部署状态匹配。
- 任务/审计：步骤时间线、确认记录、原始数据（脱敏）、取消、对账、重试、导出。
- 设置：连接组件、账号、外观、工作区、保留期、缓存、导出/删除、诊断包。

## 连接组件策略

采用 **方案 B + C**：用户点击「下载并连接」后，Main 进程从官方发行源下载当前平台归档和 `SHA256SUMS-<version>`，校验哈希，安全解压并原子安装到：

```text
userData/cli/versions/<version>/douyin-open-cli
userData/cli/config/        # CLI 配置（渠道等）
userData/cli/auth/          # 应用内登录态
```

- 不随安装包分发 CLI，避免签名、许可与版本责任。
- 发现顺序：手动指定路径 → 应用内安装 → `DOUYIN_OPEN_CLI_BIN` → PATH → 系统默认位置 → 开发演示 CLI。
- 已存在系统 CLI 时优先复用，不重复下载；应用内安装用于没有 CLI 的普通用户。
- 升级由应用重新下载并原子切换；系统 CLI 仍使用官方 `self update`（Windows 给出手动指引）。
- 归档条目拒绝路径穿越、绝对路径、符号链接与非文件/目录条目；解压后再次校验可执行文件位于暂存目录内。

## 技术栈

| 项 | 版本 |
| --- | --- |
| Electron | 45.6.1（Node 24.23，SQLite 3.54.1） |
| Renderer | React 19.3、Vite 8、Tailwind CSS 4、Base UI 1.9 |
| 数据 | TanStack Query 5、Zustand（仅 UI 状态） |
| 校验 | zod 3（IPC 边界） |
| 测试 | Vitest 5（34 通过 / 1 个网络用例默认跳过）、Playwright 1.65 + Electron（4 个 E2E；含真实登录状态与嵌套响应夹具） |
| 打包 | electron-builder 26、asar、自定义应用图标 |

数据库使用 Electron 内置 `node:sqlite`，WAL + `foreign_keys=ON` + `busy_timeout=5000`。

## 开发

```bash
cd apps/desktop
pnpm install --frozen-lockfile
pnpm dev
```

开发环境没有真实 CLI 时使用 `scripts/fake-cli/`，侧栏显示「演示模式」；生产包不包含该目录。

```bash
pnpm lint        # oxlint --deny-warnings + tsc
pnpm test        # 单元 + fake-cli 集成
pnpm test:e2e    # 构建后启动真实 Electron 窗口
pnpm build
pnpm package     # electron-builder --dir
pnpm dist        # 平台安装包
```

网络安装自测（可选）：

```bash
WB_TEST_NETWORK=1 pnpm vitest run tests/integration/installer.test.ts
```

## 工程约束

- Renderer 只通过 sandbox Preload 的 `window.wb` 调用；IPC 校验窗口、主 frame、URL，并经 zod `.strict()`。
- `CliGateway` 是唯一 `spawn` 点；参数来自纯函数 builder，`shell:false`。
- 首次 JSON 解码保留 int64 原始精度；响应解析支持 `data`/`data.data`/`business_data` 包装与 `aweme_info`/`comment_info` 解包。
- 写操作：预览 → 确认记录（10 分钟、参数哈希）→ 执行 → 对账 → 审计；超时/取消/未知写入进入 `unknown`。
- 启动恢复 `running → unknown`；同一操作 24h 内运行/待确认时阻断。
- 生产 CSP 在构建时注入；开发环境由 Main 响应头放行 Vite HMR。已验证内联脚本被阻止。
- 日/写前能力探测；managed CLI 启动先用安装记录呈现状态，能力探测在后台完成并通过事件更新。

## 目录

```text
src/main/      窗口、安全 IPC、CLI 安装/网关、Agent Runtime/工具/技能、同步、任务引擎、SQLite、媒体、日志
src/preload/   contextBridge 白名单
src/shared/    contracts / commands / errors / types
src/renderer/  应用壳、页面、组件、设计 tokens、i18n
scripts/fake-cli/
tests/         unit / integration / e2e
docs/          设计系统、动效、决策、验证、截图
```

## 升级与重新连接

如果从 1.0.x 升级后仍显示未连接，或扫码后页面没有数据：

1. 打开「设置 → 连接与诊断」，点击「重新检测」。
2. 回到连接页点击「扫码连接抖音」重新授权一次。
3. 旧版本曾只识别 `status: logged_in`，真实 CLI 返回 `status: success` 时会误判为未完成；1.1.0 已修复，并兼容 `data.data` / `aweme_info` 等真实响应包装。
4. 仍无法恢复时，在设置中导出诊断包（已脱敏），不要粘贴登录二维码或 token。

## 未验证项

- 真实账号的扫码完成、作品/评论/搜索字段与 scope 仍需要在目标账号复核；当前本机已实测官方 1.0.6 安装、探测与二维码生成，未完成真实扫码。
- 模板下载、音色试听依赖真实签名 URL；发布/评论真实写入需测试账号并人工确认。
- 应用自动更新、代码签名、公证与 Windows/Linux 实机产物未配置。
- 冷启动/内存已做一次打包实测，千行滚动帧率与 IPC P95 未做严谨基准。
