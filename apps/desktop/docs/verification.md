# 验证记录

平台：macOS 27.2（arm64）。应用：Electron 45.6.1 / Node 24.23.0 / SQLite 3.54.1。日期：2026-12-04。

## 自动化结果

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm typecheck` | 通过，0 错误 |
| Lint | `pnpm lint`（oxlint `--deny-warnings` + tsc） | 通过，0 警告 |
| 单元 / 集成 | `pnpm test` | 5 个文件，31 个测试全部通过 |
| Electron E2E | `pnpm test:e2e` | 4 个测试全部通过（约 50s） |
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

## 失败路径矩阵（PRD 附录 E.3）

| # | 场景 | 状态 | 证据 |
| --- | --- | --- | --- |
| 1 | 上传成功、投稿超时 → 对账不重传 | 已自动验证 | E2E 2 |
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

方法：打包后的 `.app`，Playwright 启动后等待侧栏「总览」可见；用主进程 `process.uptime()` 计算「Main 启动 → 首屏可交互」，排除 Playwright/协议开销与 Main 之前的 OS 进程创建。

| 指标 | 结果 |
| --- | --- |
| 冷启动（3 次） | 2863 ms / 1866 ms / 1567 ms；中位 1866 ms |
| 空闲内存（窗口 + Browser + GPU + Utility） | 约 87 MB working set（启动 5 秒后采样） |
| 安装包（DMG） | 116 MiB |
| 解包后 `.app` | 264 MiB |

首次 2863 ms 包含构建后首次磁盘访问；第二次起低于 2.5 s 预算。内存低于 350 MB 预算。千行滚动帧率与 IPC P95 未测量。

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
| `00-setup.png` | 初始化 / CLI 与账号 |
| `01-login.png` | 扫码登录对话框 |
| `02-overview.png` | 总览 |
| `03-contents.png` | 作品库 |
| `04-comments.png` | 评论树与回复 |
| `05-discover.png` | 选题搜索 |
| `06-history.png` | 观看历史 |
| `07-avatar.png` | AI 分身 |
| `08-agent.png` | 自建 Agent |
| `09-publish.png` | 发布工作台 |
| `10-jobs.png` | 任务中心 |
| `11-job-detail.png` | 任务时间线与确认单 |
| `12-settings.png` | 设置 |

## 未验证 / 需真实环境

- 真实 `douyin-open-cli` 的版本、help、scope、JSON 字段与真实账号只读/写入。
- 真实二维码、登录续期、退出与跨账号切换。
- 真实上传（200 MiB 视频）、封面 image_id、评论审核延迟。
- 真实分身创建、音色生成、模板下载与部署。
- Windows / Linux 实机、签名、公证、自动更新与安装包体积。
- 冷启动、内存、千行滚动帧率等性能预算未做严谨测量。
