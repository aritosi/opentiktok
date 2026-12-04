# 抖音工作台 · Desktop

![总览](docs/screenshots/02-overview.png)

本地优先的抖音运营工作台。Electron Main 拥有全部文件、SQLite、子进程与写入调度能力，Renderer 只通过 sandbox Preload 暴露的 `window.wb` 具名方法调用。抖音业务只走官方 `douyin-open-cli`。

## 已实现范围

- **M0** CLI 发现、版本/命令树/协议探测、安装引导、诊断、超时/取消、脱敏日志、fake-cli。
- **M1** 扫码登录、登录状态与 scope 缺口、多账号档案、独立登录态目录、退出登录。
- **M2** 总览：账号、粉丝数、最近作品、最近任务、能力状态，各区块独立加载。
- **M3** 发布：素材快照与 SHA-256、封面（首帧/自定义/时间点）、文案、可见范围、确认单、上传/投稿拆分、只读对账、24h 重复素材提醒。
- **M4 / M4b** 作品分页、详情、文本、作品 ID 复制；喜欢/收藏/互关/关注与单位标注、关系导出。
- **M5** 两级评论树、回复草稿自动保存、逐条确认、`ReplyId` / `ReplyToReplyId`、回复对账。
- **M6** 综合/视频/图文/用户搜索、`search_id + cursor` 分页、去重沉淀、标注、CSV/JSON 导出；vision 默认隐藏。
- **M7** 观看/直播/评论/搜索历史，单位提示与个人数据导出确认。
- **M8** 分身现状、双查询判重、协议门槛、人设更新、音色创建/查询/试听、场景开通/关闭/热切换、自建服务部署前置校验。
- **M9** 模板下载、ZIP 本地校验（20 MiB、路径穿越、符号链接、node_modules、敏感文件名）、上传、发布、部署轮询与 Version/ReleaseID 匹配。
- **M10** 任务状态机、步骤时间线、确认单快照、原始数据（脱敏）、取消、对账、重试、审计与导出。
- **M11** CLI 更新（Windows 手动指引）、账号与工作区管理、保留期、缓存清理、工作区导出/删除、诊断、主题与节流。

## 技术栈（实际锁定）

| 项 | 版本 / 说明 |
| --- | --- |
| Electron | 45.6.1（当前受支持稳定线；Node 24.23.0） |
| SQLite | Electron 内置 `node:sqlite`，SQLite 3.54.1，WAL + `foreign_keys=ON` + `busy_timeout=5000` |
| Renderer | React 19.3、Vite 8、Tailwind CSS 4、Base UI 1.9 |
| 数据 | TanStack Query 5；Zustand 仅保存侧栏等 UI 状态 |
| 校验 | zod 3（仅 Main/IPC 边界） |
| 测试 | Vitest 5（31 个单元/集成）、Playwright 1.65 + Electron（4 个 E2E） |
| 打包 | electron-builder 26，`asar`，产物排除 `src/ scripts/ tests/` |

### 与 PRD 基线的差异

1. Electron 33 已结束维护，改用 Electron 45.6.1；已验证 Electron 窗口、sandbox Preload、`node:sqlite` 与打包启动。
2. 数据库改用 Electron 内置 `node:sqlite`，避免 `better-sqlite3` 的 Electron ABI 重编译；迁移、事务、WAL 与唯一约束行为一致。
3. UI 采用仓库现有的 React 19 + Base UI + Tailwind 4 组合，而不是 PRD 建议的 React 18 + Radix + Tailwind 3；产品契约不变。
4. `exactOptionalPropertyTypes` 未启用（跨 IPC/zod/React 的可选属性成本过高）；`strict` 与 `noUncheckedIndexedAccess` 保留。

## 开发与运行

```bash
cd apps/desktop
pnpm install --frozen-lockfile
pnpm dev          # electron-vite dev
```

开发环境未检测到真实 CLI 时，会自动使用 `scripts/fake-cli/` 作为演示 CLI（侧栏显示「演示模式」）。生产包不包含该目录。

```bash
pnpm typecheck
pnpm lint         # oxlint --deny-warnings + tsc
pnpm test         # 单元 + fake-cli 集成
pnpm test:e2e     # 构建后启动真实 Electron 窗口
pnpm build
pnpm package      # electron-builder --dir
```

真实 CLI 使用 `DOUYIN_OPEN_CLI_BIN=/absolute/path/to/douyin-open-cli` 或设置页绝对路径接入。

## 关键工程约束

- **唯一 spawn 点**：`src/main/cli/gateway.ts`。参数由 `src/shared/commands.ts` 纯函数生成，`shell: false`，禁止 shell 拼接。
- **JSON 首次解码保精度**：`src/main/cli/parse.ts` 在 `JSON.parse` 前把超出安全整数范围的整数字面量转为字符串；19 位作品/评论 ID 全链路为字符串。
- **业务错误不再当作成功**：网关在 `ok:false` 时抛结构化 `AppError`；写操作超时/取消/未知只进入 `unknown`，只允许只读对账。
- **确认单**：10 分钟有效，`payload_hash` 绑定最终语义输入；确认后修改文案、文件、封面或可见范围会触发 `APPROVAL_MISMATCH`。
- **幂等**：`sha256(type + account + canonical(input))`，24h 内相同操作在运行/待确认时阻断；成功投稿再次提交只警告并由用户重新确认。
- **恢复**：应用启动时把遗留 `running` 转为 `unknown`，不自动重跑。
- **IPC**：`wb:<domain>:<action>`，每个 handler 校验 sender 主 frame 与可信 URL，入参 zod `.strict()`，返回 `IpcResult<T>`。
- **窗口**：`contextIsolation`、`sandbox`、`webSecurity` 开启，`nodeIntegration` 关闭，导航/弹窗/权限请求拒绝，CSP 分离开发与生产。
- **文件**：只经系统选择器或工作区媒体目录；ZIP 校验拒绝路径穿越、符号链接、超大压缩比；外链走 https 域名白名单。
- **脱敏**：日志、原始数据副本、诊断在写出前脱敏；不记录 token、二维码内容、音频 Base64、完整用户 JSON。

## 目录

```text
apps/desktop/
  src/main/       窗口、IPC、CLI 网关、任务引擎、SQLite、媒体、日志
  src/preload/    contextBridge 白名单（无 Node 暴露）
  src/shared/     contracts / commands / errors / types / canonical
  src/renderer/   页面、组件、主题、i18n
  scripts/fake-cli/  场景化假 CLI（开发/测试，生产排除）
  tests/          unit / integration / e2e
  docs/           设计系统、动效、决策、验证记录
```

## 已知未验证项

- 本机没有真实 `douyin-open-cli`，所有 CLI 契约按 PRD 附录与 fake-cli 验证；真实版本/help/JSON 需在目标账号上复核。
- 分身音色试听、模板下载依赖真实签名 URL 与网络，演示 CLI 返回占位地址。
- 应用自动更新未配置发布源；设置页明确说明不会自动替换应用。
- 代码签名、公证与 Windows/Linux 实机产物未在本机生成。
- macOS 产物为未签名目录与 DMG（约 116 MiB）；签名、公证与自动更新需在发布流水线配置。
