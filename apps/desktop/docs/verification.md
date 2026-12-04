# 验证记录

平台：macOS 27.2（arm64）。应用：1.1.0 / Electron 45.6.1 / Node 24.23.0 / SQLite 3.54.1。日期：2026-12-04。

## 自动化结果

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck` | 通过，0 错误 |
| Lint | `pnpm lint`（oxlint `--deny-warnings` + tsc） | 通过，0 警告 |
| 单元 / 集成 | `pnpm test` | 6 个文件，34 个测试通过；1 个真实网络安装用例默认跳过 |
| Electron E2E | `pnpm test:e2e` | 4 个测试全部通过；首用例使用 `FAKE_LOGIN_STATUS=success` + `FAKE_WRAP=1` |
| 构建 | `pnpm build` | main / preload / renderer 全部产出 |
| 打包 | `pnpm package` | `release/mac-arm64/抖音工作台.app`，未签名 |
| 打包后启动 | Playwright `_electron.launch` 指向 `.app` 可执行文件 | 窗口启动、DB v1、登录成功；`isPackaged=true` |
| DMG | `electron-builder --mac dmg` | `release/抖音工作台-1.0.0-arm64.dmg`，116 MiB（未签名） |
| fake-cli 排除 | `asar list` 检查 | 产物内无 `scripts/fake-cli` |

单测/集成覆盖：命令构造、稳定序列化、大整数 JSON 解码、schema 校验、脱敏、ZIP 校验、探测、网关真实子进程（成功、非 JSON、schema v2、超时、业务 unknown、升级提示、legacy 0.9.5、缺失二进制）。

## E2E 场景与观察结果

1. **首次启动 → 登录 → 只读页面 → 投稿 → 评论**
   - 首次窗口与初始化页可见；renderer 中 `process === undefined`（sandbox 生效）。
   - 扫码后总览显示账号；作品列表返回 19 位作品 ID，字符串精度保持不变。
   - 投稿：确认单 hash 校验；篡改文案后返回 `APPROVAL_MISMATCH`；正确确认后任务步骤为 `validate → upload → cover(skipped) → submit → verify` 全部成功。
   - 自定义封面投稿：`cover:succeeded`，扩展字段走 `--data`。
   - 评论回复：确认后任务成功，目标评论正文进入确认单。
   - 任务中心可见「端到端冒烟投稿」。
2. **投稿超时 → 待确认 → 只读对账**
   - `video publish` 超时后任务为 `unknown`。
   - 对账仅调用 `video list`，核对到作品后转 `succeeded`。
   - 全程 `upload` 步骤计数保持 1，没有重复上传。
3. **创建分身协议门槛**
   - 首次创建进入 `awaiting_approval`，显示协议链接与勾选框。
   - 未勾选时按钮禁用；勾选后调用 `avatar agreement confirm`，再以原参数继续一次创建；复核到人设后成功。
4. **自建 Agent**
   - 合法 ZIP 通过本地校验；上传后 `high-code-avatar get` 复核本次 Artifact URL。
   - 发布后第一次 `publish status` 为 `DEPLOYING`，第二次为 `DEPLOYED`；Version/ReleaseID 匹配，任务转 succeeded 且 `canSwitch=true`。

## 1.1 真实 CLI 与登录修复验证

- 本机安装官方 `douyin-open-cli 1.0.6`（darwin-arm64），SHA-256 与官方清单一致。
- 应用内一键安装流程实测：下载 → 校验 → 解压 → 能力探测 → 登录二维码；最终 `source=managed`、`version=1.0.6`、`writesEnabled=true`、`probeState=ready`，二维码图像成功展示。
- 真实 `auth login --begin` 使用应用内 auth 目录生成二维码；`--complete` 未扫码时保持 pending；QR 的 stderr 已从日志中剔除。
- 登录成功状态兼容 `logged_in` / `success` / `authorized` / `completed`；E2E 用 fake CLI 的 `FAKE_LOGIN_STATUS=success` 覆盖该分支。
- 真实响应包装兼容：`data.data`、`aweme_list`/`video_list`、`aweme_info`/`comment_info`/`user_info`；布尔 `0/1/"0"/"1"` 统一解析。
- 修复“扫码后什么都不显示”的三个根因：
  1. 真实 CLI 完成扫码可能返回 `status: success`，旧实现只认 `logged_in`；
  2. 仪表盘在 CLI 发现完成前读取，`auth.status` 抛 `CLI_NOT_FOUND` 被吞成 `auth=null`；
  3. 真实 OpenAPI 结果嵌套在 `data.data` / `aweme_list` / `aweme_info` 中，旧解析只读顶层。
- 现在业务读取先 `ensureReady()`；E2E 使用嵌套响应 + `success` 状态验证作品能正常展示。

## 失败路径矩阵（PRD 附录 E.3）

| # | 场景 | 状态 | 证据 |
| --- | --- | --- | --- |
| 1 | 上传成功、投稿超时 → 对账不重传 | 已自动验证 | E2E 2 |
| 1b | 登录返回 `success` 而非 `logged_in` | 已自动验证 | E2E 1（`FAKE_LOGIN_STATUS=success`） |
| 1c | 响应位于 `data.data.aweme_list` 且条目包在 `aweme_info` | 已自动验证 | E2E 1（`FAKE_WRAP=1`）+ mappers 单测 |
| 2 | 评论 unknown → 未找到保持 unknown | 实现，未自动验证 | `CommentsService.findReply` + `runReconcile` |
| 3 | 分身 `AGREEMENT_REQUIRED` 门槛 | 已自动验证 | E2E 3 |
| 4 | 音色 `resource_path` 与本次 key 不同 | 实现，未自动验证 | `queryVoice` / `runReconcile` 严格相等 |
| 5 | 部署状态 Version/ReleaseID 不匹配 | 实现，未自动验证 | `pollDeploy` / `runReconcile` |
| 6 | stderr 升级提示、stdout 非 JSON | 已自动验证 | 集成测试 |
| 7 | CLI 0.9.x 禁写 | 已自动验证 | 集成 `probeCli` |
| 8 | 数据库迁移失败 → 只读 | 实现，未自动验证 | `Db.migrate` 回滚并置只读 |
| 9 | 崩溃重启 running → unknown | 实现，未自动验证 | `recoverInterrupted` 启动调用 |
| 10 | 确认后修改文案 → mismatch | 已自动验证 | E2E 1 |

## 性能实测（非严谨基准）

方法：打包后的 `.app` + 独立 `WB_USER_DATA` + fake CLI；以主进程 `process.uptime()` 为起点，页面「连接抖音」标题可见为终点，排除 Playwright 协议开销。

| 指标 | 结果 |
| --- | --- |
| 首次打开（未签名包，macOS 校验） | 12.4 s |
| 已缓存后冷启动 | 1940 ms / 2494 ms（n=2） |
| 空闲工作集（主进程 + 渲染进程） | 约 102 MB |
| 安装包（DMG） | 116 MiB |
| 解包后 `.app` | 约 264 MiB |

首次 12.4s 是 macOS 对未公证应用做 Gatekeeper 校验，App 内没有可优化的空窗；后续启动约 2s，低于 2.5s 预算。内存低于 350MB 预算。千行滚动帧率与 IPC P95 未测量。

**启动优化**：v1.0 首次探测串行检查 PATH、`~/.local/bin`、应用目录与系统默认位置；v1.1 命中第一个可用 CLI 立即停止，外壳先渲染、探测在后台，登录状态持久化。E2E 单用例从约 50s 降到 25–30s。

## 安全与隐私

- `contextIsolation`、`sandbox`、`webSecurity`：开启；`nodeIntegration`：关闭。
- renderer 无 `process`；preload 只暴露 `window.wb`（无 `ipcRenderer`）。
- IPC handler 校验 sender 窗口、主 frame 与 URL；入参 zod `.strict()`。
- 生产 CSP：`default-src 'self'`、`script-src 'self'`；打包后注入内联脚本被阻止（`window.__inlineRan` 未设置）。开发环境不注入 meta，由 Main 的响应头放行 Vite HMR。
- 导航/弹窗/权限请求拒绝；`frame-ancestors` 仅由响应头下发（meta 不支持该指令）。
- 外链仅 https 且域名白名单。
- 日志、原始数据副本、诊断包在写出前脱敏；不包含 token、二维码内容、音频 Base64。
- ZIP 校验拒绝路径穿越、绝对路径、符号链接、`node_modules`、`.git`、加密条目、>20 MiB 与 >100:1 压缩比。
- 打包产物不包含 `scripts/fake-cli`（已用 asar 列表核对）。

## 截图

`docs/screenshots/`：

| 文件 | 页面 |
| --- | --- |
| `00-setup-install.png` | 首次连接：无 CLI 时的一键准备 |
| `01-install-progress.png` | 真实下载/校验/探测进度 |
| `02-qr.png` | 真实二维码与扫码说明 |
| `10-connect.png` | 已准备好的连接入口 |
| `11-connected.png` | 连接成功 |
| `12-overview.png` | 总览 |
| `13-command-palette.png` | ⌘K 命令面板 |
| `14-contents.png` | 作品 |
| `15-inspector.png` | 作品检查器 |
| `16-comments.png` | 评论树 |
| `17-discover.png` | 搜索 |
| `18-history.png` | 历史 |
| `19-avatar.png` | AI 分身 |
| `20-agent.png` | Agent |
| `21-publish.png` | 发布 |
| `22-jobs.png` | 任务 |
| `23-job-detail.png` | 任务详情 |
| `24-settings.png` | 设置 |
| `25-settings-advanced.png` | 技术信息 |
| `26-overview-dark.png` | 深色模式 |
| `12-settings.png` | 设置 |

## 未验证 / 需真实环境

- 真实 `douyin-open-cli` 的版本、help、scope、JSON 字段与真实账号只读/写入。
- 真实二维码、登录续期、退出与跨账号切换。
- 真实上传（200 MiB 视频）、封面 image_id、评论审核延迟。
- 真实分身创建、音色生成、模板下载与部署。
- Windows / Linux 实机、签名、公证、自动更新与安装包体积。
- 冷启动、内存、千行滚动帧率等性能预算未做严谨测量。

## 1.2 Agent Native 验证（2026-12-04）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck` | 通过 |
| Lint | `pnpm lint` | 通过（oxlint `--deny-warnings` + tsc） |
| 单元 / 集成 | `pnpm test` | 6 文件，38 通过，1 网络用例跳过 |
| Electron E2E | `pnpm test:e2e` | 6 个场景全部通过 |
| 真实 CLI | `douyin-open-cli 1.0.6` | `auth status`、`user profile`、`video list`、`video get`、`comment list` 实测成功 |

新增 E2E：

- Agent 两步工具调用：`analyze_performance` → `save_content_item`，工具状态均为 succeeded，选题写入创作中心且 `source=agent`。
- 重启恢复：账号登录态、模型配置（安全存储密文）、草稿、会话在第二次启动后仍可读取，DB 版本 ≥ 3。
- 既有发布/评论/超时对账/分身/自建分身链路保持通过。

真实账号同步实测（复制的用户数据目录，不修改原库）：

- 账号：`muon（AGI版）`，粉丝 1,026，关注 58，获赞 35,946，远端作品 94。
- 登录态：`logged_in=true`，`credential_status=valid`。
- 同步作品：6 条（`AwemeList` + `ItemIds` + `video get` 补全），含图文作品标题、封面、点赞/评论/分享/收藏、分享链接。
- 刷新由首页按钮触发，完成后 `video_sync_state.last_synced_at` 更新；页面先渲染 SQLite 镜像。

已知限制：

- `video list` 当前只返回最近 6 个作品 ID，账号作品总数为 94。应用只展示接口实际返回的数据，不做绕过。
- 评论区在该账号返回 0 条；解析器支持 `comments` / `comment_info` / PascalCase 字段，待有评论的账号复核。
- 真实发布、公开回复、扫码登录仍需目标账号人工确认；本轮未执行真实写入。
