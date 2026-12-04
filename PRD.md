# 抖音工作台 · 产品需求文档（PRD）

| 项 | 值 |
| --- | --- |
| 产品名 | 抖音工作台（Douyin Workbench） |
| 文档版本 | v1.0 |
| 文档状态 | 可开发（Ready for Engineering） |
| 编写日期 | 2026-12-04 |
| 能力基线 | `douyin-open-cli` 1.0.1（官方发行版，实验性） |
| 目标读者 | 前端 / Electron 工程师、Node 工程师、测试、发布负责人、后续接手的 coding agent |
| 交付形态 | macOS / Windows / Linux 桌面应用（本地优先），CLI 为唯一抖音能力层 |

> **文档定位**：这不是「论证要不要做」的 PM 提案，而是「按什么标准做、分几个模块做、怎么验收」的工程交付文档。所有抖音侧能力都以官方 `douyin-open-cli` 的**实际命令、参数、scope、限制**为准；产品侧的设计决策单独标注为「决策」，不与 CLI 事实混淆。

---

## 0. 阅读说明

### 0.1 事实来源与证据等级

本文档中的抖音能力描述来自三类证据，优先级从高到低：

1. **实测**：本机运行 `douyin-open-cli 1.0.1` 得到的 help、JSON 输出、退出码（2026-12-04）。
2. **官方发行物**：官方安装指南 `douyin-open-cli-installation-guide.md`，以及发行包内 `skills/douyin-open-cli/SKILL.md` 与 `references/*.md`（auth / video / search / comment / user / history / avatar / cli）。
3. **推断**：文档明确写「待确认 / 未验证 / 实验性」的部分。本文中凡涉及这些内容，均在原句标注 `[待确认]`，产品不得把它们当作稳定契约。

**必须记住的三个事实：**

- CLI 自述为「实验性客户端」，能否访问由**服务端渠道、应用权限、用户授权**共同决定；命令存在 ≠ 当前账号有权限。
- 官方文档明确：`help` 与本次实际安装版本是参数依据，**不得照搬旧 Skill 猜命令**。因此产品必须做启动时的能力探测，而不是硬编码假设。
- CLI 的写操作以 `--yes` 作为执行开关，但 `--yes` **不代替用户对具体操作的确认**。确认必须由产品在调用前完成并留痕。

### 0.2 术语

| 术语 | 含义 |
| --- | --- |
| CLI | `douyin-open-cli` 可执行文件 |
| 工作区（Workspace） | 一个本地数据域，包含账号档案、素材、任务、审计记录 |
| 账号档案（Profile） | 一份独立的 CLI 登录态目录（通过 `DOUYIN_OPEN_CLI_AUTH_DIR` 隔离） |
| 能力探测（Capability Probe） | 启动时对 CLI 版本、命令树、help 的解析与比对 |
| 确认单（Approval Ticket） | 一次写操作的可审计授权记录，绑定目标账号、参数哈希、内容摘要、有效期 |
| 对账（Reconciliation） | 写操作结果不确定时，用只读命令核对真实状态，禁止盲目重试 |
| 媒体 ID / 作品 ID | `video upload` 返回的加密媒体 ID（用于投稿）≠ 发布后的作品 ID（用于查询/评论） |
| 幂等键（Idempotency Key） | 本地生成的写操作唯一键，防止同一业务动作被重复提交 |

### 0.3 文档结构

- 第 1–5 章：产品定位、背景、用户、目标、价值主张（决策层）。
- 第 6 章：解决方案与功能范围（**开发主体**：架构、数据模型、CLI 适配、任务引擎、M0–M11 模块、验收标准）。
- 第 7–8 章：约束、风险、依赖与交付计划。
- 附录 A–J：CLI 能力矩阵、命令契约、错误码、开发规范、测试与 CI、发布运维、验收清单、开放问题、开发任务拆解、来源。

**目录**

- [0. 阅读说明](#0-阅读说明)
- [1. Summary](#1-summary)
- [2. Background & Problem](#2-background--problem)
- [3. Personas](#3-personas)
- [4. Goals & Success Metrics](#4-goals--success-metrics)
- [5. Value Proposition](#5-value-proposition)
- [6. Solution & Feature Scope](#6-solution--feature-scope)
  - [6.1 产品形态与边界](#61-产品形态与边界) · [6.2 系统架构](#62-系统架构) · [6.3 信息架构与路由](#63-信息架构与路由) · [6.4 领域模型与数据表](#64-领域模型与数据表) · [6.5 CLI 适配层规范](#65-cli-适配层规范唯一耦合点) · [6.6 任务引擎、确认单与对账](#66-任务引擎确认单与对账)
  - [6.7 功能模块](#67-功能模块)：[M0](#m0--cli-网关与诊断p0所有模块的前置) · [M1](#m1--账号与授权p0) · [M2](#m2--总览p1) · [M3](#m3--发布工作台p0核心) · [M4](#m4--作品库p1) · [M4b](#m4b--关系与收藏p2可与-m4-并行) · [M5](#m5--评论运营p0) · [M6](#m6--选题与搜索p1) · [M7](#m7--观看与互动历史p2) · [M8](#m8--ai-分身p1) · [M9](#m9--自建-agentp2) · [M10](#m10--任务中心与审计p0) · [M11](#m11--设置更新与数据p1)
  - [6.8 非功能需求](#68-非功能需求)
- [7. Constraints & Risks](#7-constraints--risks)
- [8. Delivery Plan & Dependencies](#8-delivery-plan--dependencies)
- [附录 A · CLI 能力矩阵](#附录-a--cli-能力矩阵v101) · [B · 命令契约](#附录-b--命令契约与参数约定) · [C · 错误码](#附录-c--错误码状态与文案) · [D · 开发规范](#附录-d--开发规范) · [E · 测试与 CI](#附录-e--测试策略与-ci) · [F · 安装与分发](#附录-f--安装分发与更新依据官方安装指南) · [G · 验收清单](#附录-g--验收清单ga-门槛) · [H · 开放问题](#附录-h--开放问题开发前需确认) · [I · 任务拆解](#附录-i--开发任务拆解可直接建-issue) · [J · 来源](#附录-j--来源)

---

## 1. Summary

抖音工作台是一个**本地优先的桌面工作台**，把官方 `douyin-open-cli` 已经提供的扫码授权、作品投稿、评论互动、搜索、历史记录、账号资料与 AI 分身管理能力，组织成「可预览、可确认、可追溯、可恢复」的日常运营工作流，服务 1–3 人的抖音创作者/运营小团队。它不重写抖音协议、不抓取网页、不绕过审核，所有动作都以 CLI 的 JSON 结果为唯一事实来源；每一次写操作在发送前必须生成确认单，发送后必须落审计记录，结果不确定时必须先对账而不是重试。产品成功的标志不是「命令能跑通」，而是：**发布一条视频从打开应用到确认提交 ≤ 3 分钟且零重复投稿；评论回复 100% 经人工确认；任何一次写入都能在 30 秒内回答「发没发出去、发的是哪一条」。**

---

## 2. Background & Problem

### 2.1 问题（用户视角）

一个日更或隔日更的创作者，今天的工作流是断裂的：

- **发布**：素材在 Finder/资源管理器，文案在备忘录，封面在另一个文件夹；上传视频、上传封面、填标题、选可见范围是四次独立操作，任何一步超时都不知道「到底传没传上去」。CLI 已经能完成这些动作，但命令行要求用户记住「媒体 ID 不是作品 ID」「封面必须先 `upload-image` 拿 image_id」「`--yes` 才能执行」，对非工程师是硬门槛。
- **评论**：`comment list` 能拉到评论，但分页、父评论/子回复层级、回复对象 ID 都要手工处理；复制错 `comment-id` 就会回复到错误的人。
- **选题**：综合搜索、视频搜索、图文搜索、用户搜索是四个不同命令，分页要手工带 `search_id` 与 `cursor`，结果无法沉淀，下次再从零开始。
- **分身**：创建、协议同意、场景开通、人设、音色、自建 Agent 发布是 12 条以上命令组成的长链路，中间任何一步 `WRITE_OUTCOME_UNKNOWN` 都可能让用户重复创建或重复部署。
- **账号安全**：CLI 的登录态由本机 Keychain/DPAPI/文件管理，token 不应被复制到聊天记录或第三方服务；但用户经常把命令输出整段贴给别人排查。

一句话：**能力已经存在，缺的是「面向人的编排、确认与恢复」。**

### 2.2 当前 workaround 及其不足

| 现做法 | 不足 |
| --- | --- |
| 直接在终端敲 CLI | 参数多、ID 易混、写操作无预览、失败无对账 |
| 用聊天机器人代跑命令 | 二维码/确认链路依赖对话宿主；写操作确认不可审计；输出含个人数据 |
| 用第三方「一键发布」工具 | 多为非官方协议/抓包，违反平台规则，账号风险高 |
| 手工记录发布情况 | 媒体 ID、作品 ID、封面 ID 散落，无法复盘与去重 |

### 2.3 为什么是现在

- 抖音官方已提供 `douyin-open-cli`，覆盖**发布、评论、搜索、历史、资料、AI 分身高代码部署**，能力边界第一次可以用官方命令行完整表达。
- CLI 自带结构化 JSON（`ok / data / error / meta.schema_version`）与明确的错误语义（`AUTH_REQUIRED`、`WRITE_OUTCOME_UNKNOWN` 等），使「程序化编排 + 人工确认」成为可能。
- 但 CLI 仍是实验性客户端、权限按 scope 开通、参数随版本演进，**这正是需要一个稳定工作台来吸收变化**的阶段。

### 2.4 本 PRD 故意不解决什么

- **不做**多账号矩阵刷量、自动养号、自动私信、无人值守自动评论/自动发布。
- **不做**网页抓取、去水印下载、签名逆向、非官方 OpenAPI 调用。
- **不做**直播推流、电商订单/带货、群聊场景（CLI 明确不支持 `im_group_chat`）。
- **不做**云端多租户 SaaS；v1 是单机本地应用，数据不出本机。
- **不做**视频转码/剪辑；只做上传前的校验与元数据读取。

---

## 3. Personas

### 3.1 Primary：内容运营「小林」

```
姓名：小林
身份：2 人内容团队的运营，负责 1 个蓝 V 账号，日更 1 条、每周 3 场直播切片
情境：上午选素材、写文案；下午发布并盯评论；晚上复盘数据、准备次日选题
JTBD：当我要在抖音发布一条已经剪好的视频时，我想一次性完成封面、文案、可见范围并确认提交，
      从而不用在终端和 Finder 之间来回切换，也不担心重复投稿。
当前 workaround：备忘录写文案 + 终端跑 CLI + 手工截图记录
痛点：ID 混淆、超时后不知道是否成功、评论回复怕回错人、分身配置链路太长
技术能力：会用终端复制命令，但不理解 scope、签名、Base64
```

### 3.2 Secondary：开发者「阿哲」

```
姓名：阿哲
身份：独立开发者，给自己的账号做自动化，也帮朋友维护分身
情境：需要批量拉取评论做语义分类、给自建 Agent 上传代码包、验证部署
JTBD：当我要把 CLI 能力接进自己的脚本时，我想有一个稳定的本地 API/任务记录，
      从而不用每次重写进程管理、超时、对账逻辑。
当前 workaround：自己写 shell 包装
痛点：错误码不统一、stdout/stderr 混在一起、写操作无法安全重试
```

### 3.3 这个产品不为谁做

不做给需要「无人值守批量操作几十个账号」的灰产/矩阵团队；产品的每一个写操作都要求具体的人看过具体的内容。

---

## 4. Goals & Success Metrics

### 4.1 产品目标

让一个非工程师创作者，在不接触终端、不理解 scope 的前提下，**安全地完成 90% 的日常抖音运营动作**，并且任何一次写操作都可追溯、可对账、不重复。

### 4.2 成功度量

| 指标 | 度量什么用户行为 | 目标值 | 时间窗 |
| --- | --- | --- | --- |
| 发布完成率 | 进入发布页后成功提交并核对到作品的比例 | ≥ 90% | 上线后 30 天 |
| 发布耗时 | 从选择文件到提交确认的中位时长 | ≤ 3 分钟 | 上线后 30 天 |
| 重复投稿率 | 同一素材 24h 内被提交两次的比例 | 0 | 持续 |
| 评论确认覆盖率 | 提交的回复中带确认单记录的比例 | 100% | 持续 |
| 写操作可解释率 | 结果不确定时，30 秒内能给出「已生效/未生效/待确认」结论的比例 | ≥ 95% | 上线后 60 天 |
| 崩溃/白屏率 | 会话中未捕获异常导致不可用的比例 | < 0.5% | 持续 |
| CLI 兼容率 | 启动能力探测通过（命令树与基线一致）的比例 | ≥ 99% | 持续 |

### 4.3 Anti-metrics（明确不优化）

- **不优化「单位时间发布条数」**：批量、无人值守发布会让审核与重复投稿风险失控。
- **不优化「自动回复率」**：回复必须逐条人工确认，机器的价值是减少操作成本，不是替人说话。
- **不优化「数据抓取量」**：只拉当前任务需要的页，不默认全量导出用户历史与关系链。

### 4.4 关键假设

> 如果官方 CLI 的 JSON 结构（`ok/data/error/meta`）与命令语义在未来 6 个月内保持向后兼容，本产品的适配层就能以低成本跟进；如果 CLI 改为流式/文本输出或大改参数，适配层需要重写——因此**适配层必须是唯一与 CLI 耦合的模块**（见 6.5）。

---

## 5. Value Proposition

**对小林**：

> 你终于可以像用普通桌面软件一样完成抖音发布与评论运营，而不必记住加密媒体 ID、scope 和 `--yes`，因为工作台把每条命令包装成「预览 → 确认 → 执行 → 对账」四步，并把你确认过的内容原样留痕。

**对阿哲**：

> 你终于可以把抖音操作当成一个本地、可观测的任务系统来用，而不必自己处理进程超时、错误分类和写操作对账，因为工作台提供统一的 Job/Step 模型、结构化错误与只读对账接口。

**差异化**：

- 竞品多在**协议层**做非官方抓取或「一键群发」；本产品在**官方 CLI 层**做编排，账号风险与合规边界清晰。
- 普通脚本只解决「调用」，本产品解决「调用前的人工确认」与「调用后的结果对账」——这两件事才是运营日常真正耗时的部分。
- 产物是本地 SQLite + 文件，数据可导出、可删除，不把用户 token 或原始个人数据上传到任何第三方。

---

## 6. Solution & Feature Scope

### 6.1 产品形态与边界

**形态**：单机桌面应用（Electron），本地 SQLite + 本地文件；无自建服务端；不要求用户安装 Node.js（应用自带运行时），但**要求用户安装官方 `douyin-open-cli`**（或在应用内引导安装）。

**为什么是桌面而不是 Web**：

- CLI 的登录依赖本机 PC 设备 SDK（macOS Keychain / Windows DPAPI / Linux 文件），扫码与设备身份都在本机完成；服务端多租户会引入代持凭据的合规风险。
- 素材是本地大文件（视频可达数百 MiB），本地上传避免二次转存。
- v1 明确**不做**云端同步、多人协作、远程任务。

**能力边界**：

| 层 | 产品做什么 | 产品不做什么 |
| --- | --- | --- |
| 抖音协议 | 只调用 CLI 子命令 | 不直接请求 OpenAPI、不签名、不抓网页 |
| 登录态 | 调用 `auth login/status/logout`，展示二维码 | 不读写 token、不复制凭据、不做「记住密码」 |
| 写操作 | 预览 + 确认单 + `--yes` + 对账 | 不无人值守、不自动重试写、不批量群发 |
| 数据 | 本地缓存查询结果、任务与审计 | 不上传云端、不默认全量导出 |
| 分身 | 管理配置与场景、上传发布代码包 | 不替分身发消息/评论（CLI 无此能力） |

**平台支持**：

| 平台 | 支持级别 | 说明 |
| --- | --- | --- |
| macOS 13+（arm64/x64） | P0 | 完整功能；Keychain 存储登录态 |
| Windows 10/11（x64/arm64） | P0 | 完整功能；CLI 不支持 `self update`，由应用引导手动更新 |
| Linux（x64） | P1 | 完整功能；PC 设备 SDK 不支持 Linux arm64，登录可能返回 `AUTH_DEVICE_UNAVAILABLE` |
| Linux arm64 | P2 | 仅只读能力可用；登录/续期受 SDK 限制 |

### 6.2 系统架构

```text
┌──────────────────────────────────────────────────────────────┐
│ Renderer（React + TS）                                        │
│  页面 / 组件 / TanStack Query / Zustand（仅 UI 状态）          │
└───────────────▲──────────────────────────┬───────────────────┘
                │ typed IPC（zod 校验）      │
┌───────────────┴──────────────────────────▼───────────────────┐
│ Preload（contextBridge，白名单 API，无 Node 暴露）              │
└───────────────▲──────────────────────────┬───────────────────┘
                │                          │
┌───────────────┴──────────────────────────▼───────────────────┐
│ Main（Node/Electron）                                          │
│  ├─ CliGateway      进程发现/探测/执行/取消/超时/脱敏           │
│  ├─ JobEngine       状态机/步骤/恢复/幂等/对账                  │
│  ├─ ApprovalService 确认单生成/校验/过期                        │
│  ├─ Repositories    SQLite（better-sqlite3，WAL）               │
│  ├─ MediaService    文件校验/哈希/缩略图/元数据                 │
│  ├─ AuditService    追加写审计日志                              │
│  ├─ SecretStore     safeStorage（仅存应用级密钥，不存 token）    │
│  └─ UpdateService   应用自更新（与 CLI 自更新分离）              │
└───────────────▲──────────────────────────┬───────────────────┘
                │                          │
┌───────────────┴──────────────────────────▼───────────────────┐
│ OS 层                                                          │
│  douyin-open-cli（唯一能力层） / 文件系统 / Keychain·DPAPI       │
└──────────────────────────────────────────────────────────────┘
```

**依赖方向（强制）**：`renderer → shared`、`preload → shared`、`main → shared`；`renderer` **禁止** import `main`/`node:*`/`electron` 的 Node 侧模块；`main` 不得 import `renderer`。共享类型与 zod schema 全部放 `src/shared`，作为唯一契约来源。

**技术选型（决策）**：

| 领域 | 选型 | 理由 |
| --- | --- | --- |
| 桌面壳 | Electron 33（major 锁定） | 单语言（TS）、进程管理成熟、打包/签名生态完整；避免 Rust 双栈 |
| UI | React 18.3 + Vite 5 + TypeScript 5.6（strict） |  boring、生态稳定、coding agent 熟悉 |
| 样式 | Tailwind CSS 3.4 + Radix Primitives | 无重型设计系统；Radix 保证键盘/焦点/无障碍 |
| 数据请求 | TanStack Query 5 | 缓存、失效、乐观更新边界清晰 |
| 客户端状态 | Zustand 5 | 只放 UI 状态；服务端状态不进 store |
| 数据库 | SQLite（better-sqlite3 11，WAL） | 单机、事务、可导出、无服务 |
| 校验 | zod 3 | IPC 边界、CLI 输出、表单三处复用 |
| 日志 | pino 9（JSON lines + 轮转） | 结构化、可脱敏 |
| 测试 | Vitest 2 + Playwright 1.4x | 单测/集成/E2E 分层 |
| 打包 | electron-builder 25 + electron-updater | 三平台产物与增量更新 |
| 包管理 | pnpm 9（`packageManager` 锁定） | 锁定 lockfile，CI 可复现 |

> 版本策略：只锁 major，具体 minor/patch 由 `pnpm-lock.yaml` 固定；升级 major 必须单独 PR 并跑完整回归。

### 6.3 信息架构与路由

| 路由 | 页面 | 主要模块 | 默认落地 |
| --- | --- | --- | --- |
| `/setup` | 首次启动向导 | CLI 检测、安装引导、登录、工作区创建 | 未完成初始化时强制进入 |
| `/` | 总览 | 账号卡片、今日任务、最近发布、待处理评论、能力状态 | 是 |
| `/publish` | 发布工作台 | 素材、封面、文案、可见范围、确认单 | |
| `/contents` | 作品库 | 作品列表、详情、文本、分页 | |
| `/comments` | 评论运营 | 作品选择、评论树、回复草稿、确认提交 | |
| `/discover` | 选题与搜索 | 综合/视频/图文/用户搜索、结果沉淀、导出 | |
| `/history` | 观看与互动 | 观看/直播/评论/搜索历史 | |
| `/avatar` | AI 分身 | 创建、人设、音色、场景开关、服务方式 | |
| `/avatar/code` | 自建 Agent | 模板下载、代码包上传、发布、部署状态 | |
| `/jobs` | 任务中心 | 任务列表、步骤时间线、错误详情、对账 | |
| `/settings` | 设置 | CLI 路径/版本、账号档案、数据保留、导出/删除、关于 | |

**全局壳**：左侧导航（可折叠）+ 顶部账号切换器 + 右下角任务指示器（运行中任务数、失败数）。所有页面必须支持键盘操作与 1280×800 最小窗口。

### 6.4 领域模型与数据表

SQLite 文件位于 `app.getPath('userData')/workbench.db`；素材位于 `userData/workspaces/<workspace_id>/media/`；导出位于用户选择目录。所有时间戳统一存 **Unix 毫秒（INTEGER）**，展示时本地化。

```sql
-- 工作区
CREATE TABLE workspace (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 账号档案（一个档案对应一个 CLI 登录态目录）
CREATE TABLE account (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  open_id TEXT,
  nickname TEXT,
  avatar_url TEXT,
  auth_dir TEXT,                 -- 绝对路径；NULL 表示使用 CLI 默认登录态
  last_status_json TEXT,         -- auth status 原始 JSON（脱敏后）
  last_checked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_account_open_id ON account(workspace_id, open_id);

-- CLI 安装记录
CREATE TABLE cli_installation (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  version TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'cli',
  platform TEXT NOT NULL,
  arch TEXT NOT NULL,
  help_fingerprint TEXT,         -- 命令树哈希，用于检测版本漂移
  last_verified_at INTEGER NOT NULL
);

-- 任务与步骤
CREATE TABLE job (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  type TEXT NOT NULL,            -- publish|comment_reply|avatar_create|...
  status TEXT NOT NULL,          -- queued|running|awaiting_approval|succeeded|failed|unknown|canceled
  idempotency_key TEXT NOT NULL,
  input_json TEXT NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  error_code TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE UNIQUE INDEX ux_job_idem ON job(idempotency_key);
CREATE INDEX ix_job_status ON job(status, updated_at);

CREATE TABLE job_step (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES job(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  name TEXT NOT NULL,            -- validate|upload_media|upload_cover|submit|verify
  status TEXT NOT NULL,          -- pending|running|succeeded|failed|unknown|skipped
  request_json TEXT,
  response_json TEXT,
  error_code TEXT,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE UNIQUE INDEX ux_step_seq ON job_step(job_id, seq);

-- 确认单
CREATE TABLE approval (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES job(id) ON DELETE CASCADE,
  payload_hash TEXT NOT NULL,    -- sha256(canonical JSON of final args)
  summary_json TEXT NOT NULL,    -- 展示给用户的字段快照
  approved_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  approved_by TEXT NOT NULL      -- OS 用户名 / 本地标识
);

-- 媒体
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,            -- video|image|audio|zip
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER, height INTEGER, duration_ms INTEGER,
  probe_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_media_hash ON media(workspace_id, sha256);

-- 发布记录
CREATE TABLE publish_record (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  media_id TEXT,
  remote_media_id TEXT,          -- video upload 返回的加密 ID
  cover_image_id TEXT,
  video_id TEXT,                 -- 发布后的作品 ID（若响应返回）
  text TEXT NOT NULL,
  private_status INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,          -- submitted|verified|unknown|failed
  response_json TEXT,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);

-- 评论快照与回复草稿
CREATE TABLE comment_snapshot (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  comment_id TEXT NOT NULL,
  parent_id TEXT,
  text TEXT NOT NULL,
  user_json TEXT,
  created_at INTEGER NOT NULL,
  raw_json TEXT
);
CREATE UNIQUE INDEX ux_comment ON comment_snapshot(account_id, comment_id);

CREATE TABLE reply_draft (
  id TEXT PRIMARY KEY,
  comment_snapshot_id TEXT NOT NULL REFERENCES comment_snapshot(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  status TEXT NOT NULL,          -- draft|approved|submitted|unknown|failed
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 搜索
CREATE TABLE search_query (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,            -- all|video|image_text|users
  params_json TEXT NOT NULL,
  search_id TEXT,
  cursor TEXT,
  has_more INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE search_result (
  id TEXT PRIMARY KEY,
  query_id TEXT NOT NULL REFERENCES search_query(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  title TEXT,
  author_json TEXT,
  stats_json TEXT,
  raw_json TEXT
);

-- 分身状态缓存（只读快照，写操作仍以 CLI 为准）
CREATE TABLE avatar_state (
  account_id TEXT PRIMARY KEY,
  has_avatar INTEGER,
  biz_json TEXT,
  profile TEXT,
  voice_json TEXT,
  publish_json TEXT,
  updated_at INTEGER NOT NULL
);

-- 审计（只追加）
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  request_hash TEXT,
  result TEXT NOT NULL,
  detail_json TEXT
);
CREATE INDEX ix_audit_ts ON audit_log(ts);

CREATE TABLE setting (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
```

**数据规则**：

- 迁移使用 `PRAGMA user_version`，**只前进不回滚**；每个迁移一个 `.sql` 文件并在事务内执行。
- 原始响应（`response_json`/`raw_json`）默认保留 **30 天**，到期由后台任务清理；用户可在设置中改为 7/30/90 天或永久。
- 审计日志**不清理**（体积以 KB 计），但只记录摘要与哈希，不记录 token、二维码内容、完整个人资料。
- 大整数 ID 一律以 **TEXT** 存取，禁止经过 JS `number`（超过 `2^53` 会丢精度）。

### 6.5 CLI 适配层规范（唯一耦合点）

#### 6.5.1 发现与探测

发现顺序（命中即停）：

1. 设置页显式配置的绝对路径（校验可执行 + `--version`）。
2. 环境变量 `DOUYIN_OPEN_CLI_BIN`。
3. `PATH` 中的 `douyin-open-cli`。
4. 平台默认安装位置：
   - macOS/Linux：`~/.local/bin/douyin-open-cli`
   - Windows：`%LOCALAPPDATA%\douyin-open-cli\bin\douyin-open-cli.exe`
5. 未找到 → 进入 `/setup` 安装引导（展示官方 `install.sh` / `install.ps1` 命令，不代下载执行）。

探测内容（应用启动 + 每日一次 + 执行前版本校验）：

```text
douyin-open-cli --version                      → 解析 semver
douyin-open-cli --help                         → 一级命令集合
douyin-open-cli <group> --help                 → 二级命令集合（按需）
douyin-open-cli auth status                    → 登录态（不发起网络）
```

结果写入 `cli_installation`，并计算 `help_fingerprint = sha256(规范化后的命令树)`。与基线（附录 A）不一致时：

- **新增命令**：不阻塞，标记「有新能力，待适配」。
- **缺失命令**：禁用对应页面入口，提示升级 CLI。
- **版本 < 1.0.1**：只读功能可用，写功能禁用并提示升级。

> 同一工作区**固定使用同一份 CLI**（同一路径、同一版本、同一系统用户）；禁止在一次任务中途切换二进制。

#### 6.5.2 进程执行规则

- 使用 `spawn(bin, args, { shell: false })`；**永不**拼接 shell 字符串，禁止 `exec`。
- 参数以数组传递；含空格/中文的路径天然安全。
- 环境变量：继承父进程，额外注入（按账号档案）：
  - `DOUYIN_OPEN_CLI_AUTH_DIR=<绝对路径>`（仅当档案使用独立目录）
  - `DOUYIN_OPEN_CLI_CONFIG_DIR=<绝对路径>`（需要隔离渠道标记时）
  - 不设置 `DOUYIN_OPEN_CLI_NO_UPDATE_CHECK`（该变量已失效，设置无意义）
  - 不覆盖 `METRICS_LOG_LEVEL`（尊重用户显式值）
- `stdout` 与 `stderr` 分离读取；**stdout 必须是单个 JSON 对象**，升级提示在 `stderr`，不得混入业务解析。
- 每次执行记录：命令（脱敏）、参数哈希、开始/结束时间、退出码、耗时、`log_id`、响应字节数。**不记录** token、二维码、完整个人数据、`--debug` 请求体。
- 取消：`SIGTERM` → 5s 后 `SIGKILL`（Windows 使用 `taskkill /T /F`）；取消后仍按「结果未知」处理写操作。
- 禁止使用 `--debug-unsafe`；`--debug` 仅在用户显式开启「诊断模式」时使用，且输出必须经过脱敏器。

#### 6.5.3 输出契约解析

实测 1.0.1 的输出：

```json
{"ok":true,"data":{...},"meta":{"schema_version":"1"}}
{"ok":false,"error":{"code":"INVALID_ARGUMENT","message":"...","retryable":false},"meta":{"schema_version":"1"}}
```

解析规则：

1. `stdout.trim()` 必须以 `{` 开头、以 `}` 结尾，且 `JSON.parse` 成功；否则 `CLI_PROTOCOL_ERROR`，保留原始字节供诊断（截断 8 KiB）。
2. `meta.schema_version !== "1"` → `CLI_SCHEMA_UNSUPPORTED`，禁用写操作并提示升级应用。
3. `ok === true` 不代表业务完成：仍需按命令语义检查 `data`（例如 `avatar create` 看 `BaseResp.StatusCode`，`publish status` 看 `Publish.Status`）。
4. `ok === false` 时保留 `error.details` 与服务端 `data`；错误码映射见附录 C。
5. 退出码：`0` = `ok:true`；`1` = `ok:false`。其他退出码（崩溃/被杀）→ `CLI_PROCESS_FAILED`。
6. 多步命令（如 `video publish --file`）内部已含上传；产品仍需把返回拆成步骤记录，便于恢复。

#### 6.5.4 超时、并发与重试

| 命令类型 | 超时 | 并发 | 重试 |
| --- | --- | --- | --- |
| `auth status` / `--version` / `--help` | 10s | 3 | 1 次（仅进程级失败） |
| 只读查询（list/get/search/history/profile） | 30s | 每账号 2 | 仅 `retryable:true` 且未收到响应时，最多 2 次，指数退避 + 抖动 |
| `video upload` / `upload-image` | 10 min | 每账号 1 | `--retries` 由 CLI 处理「传输前失败」；产品**不**二次重试 |
| `video publish` | 60s | 每账号 1（全局写串行） | **禁止自动重试** |
| `comment create/reply` | 30s | 每账号 1 | **禁止自动重试** |
| `avatar create` / `voice create` / `code upload` | 120s | 每账号 1 | **禁止自动重试** |
| `high-code-avatar publish start` | 60s | 每账号 1 | **禁止自动重试** |
| `publish status` 轮询 | 30s/次，间隔 15s，上限 10 min | 1 | 网络失败可继续轮询，不改状态 |

全局并发上限 4 个 CLI 进程；**同一账号的写操作全局串行**（队列），只读可并行但共享同一账号的请求节流（默认 2 req/s，可在设置调整，范围 1–5）。

#### 6.5.5 脱敏

统一脱敏器在日志/诊断/导出前执行：

- 移除：`access_token`、`refresh_token`、`Authorization`、`Cookie`、`Set-Cookie`、私钥、`qr_image_path` 之外的二维码内容、`voice_id`/`voice_ids`、音频 Base64、完整 `user_json`。
- 截断：任何字段值 > 256 字符 → 前 64 + `…` + 后 16。
- 路径：保留文件名与扩展名，用户目录替换为 `~`。
- 原始响应只在「任务详情 → 原始数据」中按需展开，默认折叠，并提供「复制脱敏副本」。

### 6.6 任务引擎、确认单与对账

#### 6.6.1 任务状态机

```text
queued ──▶ running ──▶ succeeded
   │           │
   │           ├──▶ awaiting_approval ──(批准)──▶ running
   │           │            └──(拒绝/过期)──▶ canceled
   │           ├──▶ unknown ──(对账：已生效)──▶ succeeded
   │           │            ├──(对账：未生效)──▶ failed
   │           │            └──(无法确认)──▶ unknown（保持，可人工重查）
   │           └──▶ failed
   └──▶ canceled
```

规则：

- 每个任务有 `idempotency_key = sha256(type + account_id + canonical(input))`；同一键在 **24h** 内只允许一个非 `failed/canceled` 任务。
- 任务步骤只追加，不修改历史；重跑生成新任务，并引用 `retry_of`。
- 进程崩溃后启动恢复：`running` 任务标记 `unknown` 并进入「需对账」，不自动重跑。
- 写任务在 `awaiting_approval` 前不得调用 CLI 的写命令（`--dry-run` 除外）。

#### 6.6.2 确认单（Approval Ticket）

生成时机：所有写操作执行前。内容必须包含：

| 字段 | 说明 |
| --- | --- |
| 目标账号 | 昵称 + `open_id` 后 6 位（不显示完整 ID） |
| 操作类型 | 发布 / 评论 / 回复 / 创建分身 / 开通场景 / 上传代码 / 发布 Agent |
| 具体内容 | 最终文案全文、作品标题、评论正文、人设文本、场景名 |
| 素材 | 文件名、大小、SHA-256 前 12 位、时长/分辨率（可读取时） |
| 范围 | 可见范围（公开/自见/好友）、封面来源（首帧/自定义） |
| 风险提示 | 「提交后需审核」「不可撤回」「可能产生重复」等按操作类型展示 |
| 有效期 | 10 分钟 |

校验：执行时重新计算 `payload_hash = sha256(稳定序列化后的最终参数)`，与确认单不一致 → `APPROVAL_MISMATCH`，拒绝执行并要求重新确认。**稳定序列化**定义为：对象键递归按 Unicode 码点升序排列、UTF-8 编码、无多余空白、数组保持顺序、`undefined` 省略、`null` 保留。用户修改任何字段（文件、文案、封面、可见范围）都使旧确认单失效。

#### 6.6.3 对账矩阵

| 写操作 | 不确定时的只读对账命令 | 判定 |
| --- | --- | --- |
| 视频投稿 | `video list --count 30 --min-time <提交前 10 分钟>` | 标题精确匹配 + 发布时间落在窗口 → `verified`；否则 `unknown` |
| 评论/回复 | `comment list --video-id <id> --page-size 50`（必要时翻页） | 正文 + 作者/父评论匹配 → `verified`；未找到 → `unknown`（审核延迟） |
| 创建分身 | `avatar biz list` + `avatar profile get` | 任一非空 → `verified` |
| 场景开通/关闭 | `avatar biz list` | 目标在/不在 `BizIdList` 且外部列表符合预期 → `verified` |
| 人设更新 | `avatar profile get` | `OnlineProfile` 与提交文本完全一致 → `verified` |
| 音色创建 | `avatar voice query` | `generate_status=2` 且 `has_avatar_voice=true` 且 `resource_path == 本次 tos_object_key` → `verified` |
| 代码上传 | `high-code-avatar get` | `CodeArtifactURL` 非空且与本次返回一致 → `verified` |
| Agent 发布 | `high-code-avatar publish status` | `Publish.Status=DEPLOYED` 且 Version/ReleaseID 匹配 → `verified` |
| 退出登录 | `auth status` | `logged_in=false` → `verified` |

**铁律**：对账只读；对账失败不得触发写重试；`unknown` 状态必须原样展示原始响应与 `log_id`，并用中文说明「暂时无法确认，请稍后重查」。

#### 6.6.4 审计

每次写操作追加一条 `audit_log`：`action`、`target`、`request_hash`、`result`（`approved/rejected/submitted/verified/failed/unknown`）、`detail_json`（确认单摘要 + `log_id`）。审计页支持按账号、操作、结果、时间筛选，导出 JSON/CSV。

### 6.7 功能模块

模块编号即开发顺序建议；每个模块的「验收标准」是 Definition of Done 的最小集合。

---

#### M0 · CLI 网关与诊断（P0，所有模块的前置）

**目标**：把 CLI 变成一个可发现、可探测、可观测、可取消的本地依赖。

**功能**：

1. 首次启动向导 `/setup`：
   - 自动探测 CLI；找到则展示路径、版本、平台、架构。
   - 未找到则展示官方安装命令（macOS/Linux 的 `install.sh`、Windows 的 `install.ps1 -AddToPath`）与「我已安装，重新检测」按钮；**不代下载、不代执行**。
   - 检测结果写入 `cli_installation`。
2. 能力探测：
   - 解析 `--help` 与各分组 help，生成命令树并计算 `help_fingerprint`。
   - 与基线（附录 A）比对：缺失命令 → 对应入口置灰并说明；新增命令 → 显示「未适配」。
   - 版本 `< 1.0.1` → 只读可用，写操作禁用。
3. 诊断页（设置 → 诊断）：
   - 一键复制「环境摘要」：应用版本、CLI 版本/路径、OS/架构、登录态摘要、最近 20 条任务错误码。
   - 查看最近执行记录（脱敏）。
   - 不包含 token、二维码、完整个人数据。
4. 进程看门狗：应用退出时终止所有子进程；异常退出后下次启动标记遗留任务为 `unknown`。

**关键规则**：

- 所有 CLI 调用必须经过 `CliGateway`，禁止任何模块直接 `spawn`。
- `--version` 与 `--help` 不触发网络；`auth status` 只读本地。
- 发现多个 CLI 安装时，以设置中的显式路径为准，并在诊断页列出全部候选。

**验收标准**：

- Given CLI 未安装，When 打开应用，Then 进入 `/setup` 并展示对应平台的官方安装命令，且「重新检测」在安装后能识别。
- Given CLI 版本为 0.9.x，When 进入发布页，Then 发布按钮禁用并提示「请升级 CLI 到 1.0.1+」。
- Given CLI 输出非 JSON（例如被 shell 包装污染），When 执行查询，Then 显示 `CLI_PROTOCOL_ERROR`，保留原始输出前 8 KiB，且不重试。
- Given 应用退出时仍有运行中的 CLI 进程，Then 进程在 5 秒内被终止，任务标记 `unknown`。

---

#### M1 · 账号与授权（P0）

**目标**：让用户完成扫码登录、理解当前账号与权限、在多账号间安全切换。

**依赖命令**：`auth login --begin|--complete|--force`、`auth status`、`auth logout`、`user profile`。

**功能**：

1. **扫码登录**：
   - 点击「登录」→ 调 `auth login --begin`。
   - 若返回「已有有效票据」→ 直接进入已登录态，不展示二维码。
   - 若 `pending` → 在页面中央展示 `data.qr_image_path` 指向的 PNG（通过 `file://` 或应用内协议加载），并展示官方提示文案：「请用抖音『扫一扫』扫描下方二维码，完成登录。使用前请阅读 [CLI 使用说明](https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html) 并知悉可能风险，完成后点击『我已扫码』。」
   - 点击「我已扫码」→ 调 `auth login --complete`；若仍 `pending`，按 `retry_after_seconds`（默认 2s，服务端返回优先）自动再查，**串行**，最长 3 分钟；超时后保留二维码与「继续检查」按钮。
   - 成功后调 `auth status` + `user profile`，写入 `account`（昵称、头像、open_id）。
   - 二维码只对当前窗口可见；关闭弹窗即停止轮询。
2. **权限状态**：
   - 解析 `auth status` 的 `logged_in`、`credential_status`、`expires_at`、`token_expired`、`scope_insufficient`、`missing_scopes`、`reauthorization_required`。
   - 页面展示「已授权 / 部分能力未授权 / 需重新登录」，并把 `missing_scopes` 映射为中文能力名（发布、评论、搜索、分身……）。
   - **不因缺少无关 scope 强迫重登**；仅当当前操作所需 scope 缺失时，在操作处提示「该功能需要重新授权」。
3. **多账号**：
   - 每个账号档案可指定独立 `DOUYIN_OPEN_CLI_AUTH_DIR`（工作区内绝对路径）。
   - 新建档案时默认使用 CLI 全局登录态；选择「独立登录态」则创建目录并提示：Linux 下该目录含**未加密** token，禁止放入仓库/共享目录。
   - 切换账号时，顶部账号切换器明确显示当前昵称；所有任务记录绑定 `account_id`。
4. **退出登录**：
   - 二次确认（说明会删除本地登录态）。
   - 调 `auth logout`；成功后调 `auth status` 核对 `logged_in=false`。
   - 不把 logout 作为普通错误排障手段。
5. **账号信息**：`user profile` 只读展示昵称、头像、简介；缓存 5 分钟。

**关键规则**：

- 不读取、不展示、不导出 token；二维码不写入日志、不进入截图诊断包。
- 同一任务固定同一账号；执行前校验 `job.account_id` 与当前账号一致。
- `AUTH_REQUIRED` → 引导登录；`AUTH_REFRESH_FAILED` → 展示原因并允许重试；`AUTH_DEVICE_UNAVAILABLE` → 说明设备 SDK 限制（Linux arm64 不支持）。

**验收标准**：

- Given 未登录，When 点击登录并扫码，Then 二维码在 1 秒内展示，`complete` 轮询为串行且遵守 `retry_after_seconds`。
- Given 扫码后仍未确认，When 用户关闭弹窗，Then 轮询停止，不产生后台请求。
- Given 已登录但缺少 `video.create`，When 进入发布页，Then 页面可用但提交按钮提示「缺少发布权限，请重新授权」，且不自动 logout。
- Given 账号 A 的任务在排队，When 切换到账号 B，Then A 的任务仍绑定 A，不会用 B 的登录态执行。
- Given Linux arm64 且无有效 token，When 登录，Then 展示 `AUTH_DEVICE_UNAVAILABLE` 的可读说明与替代方案（在支持的设备登录）。

---

#### M2 · 总览（P1）

**目标**：打开应用 5 秒内回答「我是谁、今天要做什么、有没有异常」。

**依赖命令**：`user profile`、`user follower-count`、`video list --count 10`、`auth status`、任务表。

**功能**：

- 账号卡片：昵称、头像、粉丝数（`follower-count`）、登录状态、权限缺口。
- 今日待办：草稿未发布、待确认回复、`unknown` 任务、部署中的 Agent。
- 最近作品：最近 10 条（封面、标题、发布时间、作品 ID），点击进入作品详情。
- 最近任务：最近 5 条任务及状态。
- 能力状态：只读/写入/分身各自的可用性（基于 scope + 探测）。
- 所有数据独立加载，单块失败不影响其他块（局部错误态 + 重试）。

**关键规则**：

- 只读；不触发任何写操作。
- `follower-count` 返回 0 是有效值；缺失/null/错误不得显示为 0。
- 作品列表为空时展示空状态，不推断「未登录」。

**验收标准**：

- Given 已登录，When 打开总览，Then 5 秒内展示账号昵称与最近作品（或明确的加载/错误态）。
- Given `follower-count` 请求失败，Then 粉丝数显示「—」并附重试，不影响其他卡片。
- Given 存在 `unknown` 任务，Then 总览顶部出现「有 1 个操作结果待确认」入口。

---

#### M3 · 发布工作台（P0，核心）

**目标**：把「选素材 → 封面 → 文案 → 可见范围 → 确认 → 提交 → 核对」做成一条不会重复、可恢复的流水线。

**依赖命令**：`video upload`、`video upload-image`、`video publish`、`video list`（对账）。

**流程（强制拆分上传与投稿）**：

```text
1. validate   本地文件存在、普通文件、非空、常见容器（mp4/mov/m4v/webm；产品侧保守校验，最终以服务端为准）
2. probe      可选：调用用户系统已安装/自行配置的 ffprobe 读取时长、分辨率、编码、码率；v1 不随包分发 ffprobe（避免许可证义务），失败不阻塞，仅提示
3. cover      可选：首帧（cover_tsp）或自定义图片（upload-image → image_id）
4. draft      文案（≤1000 字）、可见范围（0 公开 / 1 自见 / 2 好友）、下载权限（可选）
5. approve    生成确认单，用户勾选确认
6. upload     若无同 sha256 的可复用 remote_media_id：video upload --file --yes
7. cover-up   若自定义封面：video upload-image --file --yes
8. submit     video publish --video-id <media_id> --title <text> --yes
              或：video publish --data '{"video_id":"...","text":"...","custom_cover_image_url":"...","private_status":0}' --yes
9. verify     video list 时间窗口匹配
```

**为什么拆分**：`video publish --file` 是「上传 + 投稿」一体，超时后无法判断卡在哪一步，也无法复用已上传媒体。拆成 `upload` → `publish --video-id` 后，媒体 ID 可持久化，失败可从中断处继续，且不会重复上传。

**字段映射**：

| UI | CLI 参数 / 字段 | 约束 |
| --- | --- | --- |
| 视频文件 | `video upload --file` | 非空普通文件；上传超时 10 min |
| 标题/文案 | `video publish --title` → `text` | ≤1000 字；话题与 @ 原样保留 |
| 可见范围 | `private_status` | 0/1/2 |
| 封面帧 | `cover_tsp` | 秒，浮点；须 ≤ 视频时长 |
| 自定义封面 | `custom_cover_image_url` = `upload-image` 返回的 `image_id` | 不能传 URL/本地路径 |
| 下载权限 | `download_type` | 0 可下载 / 1 作者不允许 |
| 位置 | `poi_id` | 可选；v1 不提供搜索，仅接受已确认的 poi_id（高级） |
| 小程序/音乐/VR | 对应字段 | v1 不提供，保留原始 JSON 高级入口 |

**规则**：

- 默认可见范围「公开」，切换为「自见」时二次提示。
- **需要自定义封面、可见范围、下载权限或任何扩展字段时，必须走 `--data` 整体提交**（`video_id`、`text` 也放进 JSON），不能与 `--video-id`/`--title` flags 混用；不需要扩展字段时才用 flags。
- 同一 `sha256` 在 24h 内有成功发布记录 → 提交前警告并展示历史记录；用户可继续，但确认单显著标注「重复素材」。
- 上传成功但投稿失败：保留 `remote_media_id`，提供「仅重试投稿」（新任务，不重新上传）。
- 投稿结果 `unknown`：只读对账 `video list`；匹配标题 + 时间窗口；找不到则保持 `unknown`，提供「稍后重查」。
- **不自动重试投稿**；不因 `REQUEST_TIMEOUT`/`WRITE_OUTCOME_UNKNOWN` 自动重发。
- 素材文件在选择后复制到工作区 `media/`（内容寻址），避免用户移动原文件导致任务失败。

**验收标准**：

- Given 一个 200 MiB 的 mp4，When 完成确认并提交，Then 依次记录 `validate → upload → submit → verify` 四个步骤，任一步失败可在任务详情看到原始响应与 `log_id`。
- Given 上传成功后投稿超时，When 用户打开任务，Then 显示「媒体已上传，投稿结果待确认」，并提供「对账」按钮；点击后只执行 `video list`，不重新上传。
- Given 相同文件 24h 内再次进入发布页，Then 顶部出现重复素材警告，且确认单标注历史发布时间。
- Given 文案 1001 字，When 失焦，Then 阻止提交并提示上限 1000 字。
- Given 自定义封面，When 提交，Then 先调用 `upload-image` 并把返回的 `image_id` 填入 `custom_cover_image_url`，不传本地路径。
- Given 用户修改了文案但未重新确认，When 点击提交，Then 返回 `APPROVAL_MISMATCH` 并强制重新确认。
- Given 提交成功，When 对账在 10 分钟内未匹配到作品，Then 状态为 `unknown`，文案为「投稿已提交，暂时未在作品列表核对到，可能仍在审核」，不显示「发布成功」。

---

#### M4 · 作品库（P1）

**目标**：浏览、检索、查看自己的作品与文本，为发布复盘和评论运营提供入口。

**依赖命令**：`video list`、`video get`、`video text` / `video parse`。

**功能**：

- 列表：默认 `Count=20`，时间倒序；「加载更多」以服务端 `Cursor` 作为下一次 `MaxTime`，`MinTime` 保持不变；`HasMore` 控制是否继续。
- 筛选：时间范围（今天/7 天/30 天/自定义）；媒体类型筛选 **v1 隐藏**（`--type image` 文档标注「尚未确认支持」）。
- 详情：作品 ID、标题、发布时间、封面、互动数据、作者；`video get` 支持一次最多 20 个 ID。
- 文本：`video text --video-id` 获取 `high_quality_text`；`video parse` 同接口，不在 UI 重复暴露，仅在诊断中说明。
- 复制：作品 ID 一键复制（用于评论/查询）。
- 空态：区分「没有更多」与「查询失败」。

**规则**：

- 作品 ID 是 int64，前端以字符串处理；禁止 `parseInt`。
- 列表接口过滤后可能少于 `Count`，不得据此判断登录失效。
- 不默认抓取全部作品；分页由用户触发。

**验收标准**：

- Given 25 条作品，When 首次加载，Then 展示 20 条并提供「加载更多」；点击后使用 `Cursor` 续拉且不重复。
- Given 作品 ID 为 `7412345678901234567`，When 展示与复制，Then 字符串完全一致，无精度丢失。
- Given 选择「图文」筛选，Then 该筛选项不可见（v1）。
- Given `video text` 返回空文本，Then 显示「该作品暂无可用文本」，不编造内容。

---

#### M4b · 关系与收藏（P2，可与 M4 并行）

**目标**：查看当前账号的喜欢、收藏、互关与关注列表；只读、隐私优先。

**依赖命令**：`user likes`、`user favorites`、`user mutuals`、`user following`。

**功能**：

| Tab | 命令 | 分页 | 单位/语义 | 限制 |
| --- | --- | --- | --- | --- |
| 喜欢 | `user likes` | `Cursor` 作下次 `MaxTime` | 毫秒；`[Min,Max)` | Count 1–30 |
| 收藏 | `user favorites` | 同上 | **微秒**；字段说明含「包含」歧义 | Count 1–30 |
| 互关 | `user mutuals` | `offset += count` | `has_more` / `total` | 只返回同样授权的用户 |
| 关注 | `user following` | `Cursor` 作下次 `MaxTime`（秒） | `MaxTime` 包含、`MinTime` 不包含 | Count 由服务端 |

**规则**：

- 喜欢 ≠ 收藏，UI 分 Tab，不合并。
- 互关列表中的空对象表示对方未授权展示，显示「该用户未授权展示」，不视为错误。
- 关注列表的 `Users` 与 `CreateTimeList` 同序，按索引配对，不重新排序。
- 默认只展示昵称/头像/摘要；完整 `user_json` 不展示、不导出。
- 空列表是有效结果，不提示未登录。
- CLI 无关注/取关写入命令，UI 不提供此类按钮。

**验收标准**：

- Given 收藏列表，When 翻页，Then 时间单位为微秒，且以上一页 `Cursor` 作为 `MaxTime`，不与喜欢列表混用。
- Given 互关列表含空对象，Then 渲染占位说明，页面不崩溃。
- Given 关注列表，When 翻页，Then `Cursor` 按秒使用，`MinTime` 保持不变。
- Given 用户点击导出关系列表，Then 二次确认并说明包含个人关系数据。

---

#### M5 · 评论运营（P0）

**目标**：把评论查询、层级展示、回复草拟、逐条确认与提交做成不会回错人的流程。

**依赖命令**：`comment list`、`comment reply-list`、`comment create`、`comment reply`。

**功能**：

1. **选作品**：从作品库选择或粘贴作品 ID（校验正整数）。
2. **评论列表**：`comment list --video-id --page-size 20 --page-token 0`；页大小 1–50；游标为非负数字字符串；「加载更多」使用返回游标。
3. **层级**：一级评论 + 「查看回复」→ `comment reply-list --video-id --comment-id --page-size --page-token`；最多展示两层，第三层折叠为「回复 @xxx」。
4. **回复**：
   - 一级评论 → `comment reply --video-id --comment-id --text`（映射 `ReplyId`）。
   - 回复的回复 → 使用 `--data` 传 `ItemId`、`ReplyId`（一级评论）、`ReplyToReplyId`（被回复的回复），UI 明确展示回复目标。
   - 草稿自动保存；提交前必须展示：目标作品标题、目标评论原文与作者、回复正文全文。
5. **确认与提交**：确认单 → `--yes`；成功后用 `comment list`/`reply-list` 对账。
6. **草稿箱**：按作品聚合，支持编辑/删除；删除需确认。

**规则**：

- 禁止仅凭昵称猜 `comment-id`；ID 必须来自列表或用户显式粘贴。
- `comment create` 快捷方式只创建一级评论；不要用它回复。
- 提交成功 ≠ 审核通过/公开可见；文案统一为「已提交」。
- 结果未知时对账；未找到不重复提交。
- 批量操作 v1 不支持「一键回复全部」；最多支持「逐条确认队列」，每条独立确认单。

**验收标准**：

- Given 一条一级评论，When 回复并确认，Then 调用 `comment reply` 且 `ReplyId` 等于该评论 ID；任务记录目标评论原文。
- Given 一条二级回复，When 回复它，Then 请求体包含 `ReplyId`（一级）与 `ReplyToReplyId`（二级），UI 显示「回复 @用户」。
- Given 回复提交后 30 秒内列表未出现，Then 状态 `unknown`，提示可能审核延迟，不自动重发。
- Given 用户只写了草稿未确认，Then 不产生任何写请求。
- Given 评论正文超过本地保守上限（2000 字），Then 阻止提交并提示长度限制；最终以服务端返回为准。

---

#### M6 · 选题与搜索（P1）

**目标**：把四类 V3 搜索变成可复用的选题工作流：一次查询、持续翻页、结果沉淀、可导出。

**依赖命令**：`search all`、`search video`、`search image-text`、`search users`（`search vision` 见规则）。

**功能**：

1. **搜索类型**：
   - 综合（`search all`）：结果可能同时含作品与直播，UI 按 `type` 分组展示，不统一叫「视频」。
   - 视频（`search video`）：展示 `video_list` 与 `high_quality_text`。
   - 图文（`search image-text`）：固定 `content_type=2`；结果字段较少（无发布时间/完整互动计数），UI 不展示不存在的字段。
   - 用户（`search users`）：昵称、头像、简介、计数；`--filter` 仅作为「高级筛选字符串」原样透传，不提供未确认语义的快捷筛选。
2. **筛选**：
   - 排序：综合 / 最多点赞 / 最新（0/1/2）。
   - 发布时间：不限 / 一天 / 七天 / 半年（0/1/7/180）。
   - 时长：不限 / 1 分钟内 / 1–5 分钟 / 5 分钟以上（空 / `0` / `1~5` / `5~10000`）。**仅综合搜索支持**；视频/图文不借用。
3. **分页**：首屏保存 `search_id`；后续请求携带 `search_id` + `cursor`；`has_more=false` 停止；每页 `count` 默认 5（可调 5/10/20）。
4. **沉淀**：查询与结果写入 `search_query` / `search_result`；相同 `item_id` 去重；支持标注（收藏/忽略）。
5. **导出**：CSV（标题、作者、点赞、发布时间、链接/ID）与 JSON（原始脱敏）；导出前展示条数与字段。
6. **图片搜索（vision）**：v1 **默认隐藏**，仅在「实验室」中开启。原因：该命令要求用户提供**真实移动设备上下文**（品牌、ABI、分辨率、OS 等 14 个字段），CLI 明确禁止套用 Mac 信息或猜值；产品不得伪造设备数据。开启后要求用户粘贴合法 JSON，缺失字段直接报错，不发送图片。

**规则**：

- 服务端可能对每页条数有上限，UI 不得声称「最多 30 条」。
- 结果为空是有效结果，不提示「未登录」。
- 请求节流：同一账号搜索 2 req/s；翻页需用户触发，不自动无限拉取。
- 不默认导出用户搜索历史；导出仅限当前查询结果。

**验收标准**：

- Given 综合搜索第一页，When 点击「加载更多」，Then 请求同时携带首屏 `search_id` 与上一页 `cursor`，结果按 `item_id` 去重。
- Given 选择「视频」类型，Then 时长筛选不可见（该 V3 契约不支持）。
- Given 图文结果缺少发布时间，Then UI 显示「—」而不是伪造时间。
- Given 开启 vision 但设备上下文缺字段，Then 在本地阻止请求并列出缺失字段，图片不上传。
- Given 导出 200 条结果，Then CSV 表头固定且 ID 为字符串，Excel 打开不丢精度（必要时加 `="..."` 包裹）。

---

#### M7 · 观看与互动历史（P2）

**目标**：只读查看当前账号的观看、直播、评论与搜索历史，用于复盘；默认最小化展示。

**依赖命令**：`history video`、`history live`、`history comment`、`history search`。

**功能与单位**：

| Tab | 命令 | 分页 | 时间单位 | 限制 |
| --- | --- | --- | --- | --- |
| 观看 | `history video` | `Cursor` 作下一次 `MaxTime` | 毫秒 | Count 1–30 |
| 直播 | `history live` | `cursor` / `AfterCursor` | — | Count 1–20 |
| 评论 | `history comment` | 无明确游标 | **未确认** | Count；起止时间 |
| 搜索词 | `history search` | `next_cursor` / `has_more` | 秒 | Count；起止时间 |

**规则**：

- 评论历史的时间单位官方标注「尚待接口负责人确认」，UI 必须显示「单位未确认，按原值提交」并使用原始数字输入，不自动换算。
- 默认只展示摘要（标题、时间、作品 ID）；完整个人数据需用户点击「查看详情」。
- 导出需二次确认，并在文件名标注「个人数据」。
- 空列表 ≠ 未登录。

**验收标准**：

- Given 观看历史，When 翻页，Then 保持同一 `MinTime`，以上一页 `Cursor` 作为 `MaxTime`。
- Given 评论历史，Then 页面明确提示时间单位未确认，且不自动把「秒」换算成「毫秒」。
- Given 用户点击导出，Then 弹出确认，说明包含个人观看/搜索记录。

---

#### M8 · AI 分身（P1）

**目标**：把 12+ 条分身命令组织成「先查现状 → 创建/配置 → 开通场景 → 端内体验」的引导式流程，避免重复创建与误开通。

**依赖命令**：`avatar biz list`、`avatar profile get`、`avatar voice query`、`high-code-avatar get`、`avatar create`、`avatar agreement confirm`、`avatar profile update`、`avatar voice config/create/preview`、`avatar biz activate/close/runtime update`。

**状态模型**：

```text
unknown ──(查询成功)──▶ none ──(创建成功)──▶ created
  │                        │                    │
  │                        └──(协议拒绝)──▶ blocked
  └──(查询失败)──▶ unknown（不得据此创建）
created ──(开通场景)──▶ active(scene, runtime)
active ──(热切换)──▶ active(scene, runtime')
```

**功能**：

1. **现状面板**（只读）：
   - `avatar biz list` → 已开通场景与外部服务子集。
   - `avatar profile get` → 在线人设。
   - `avatar voice query` → 音色状态（`generate_status` / `has_avatar_voice`）。
   - `high-code-avatar get` → 是否存在自建代码、模板/代码包链接、最近发布。
   - 四者独立失败，不互相推断。
2. **创建分身**：
   - 判重：`BizIdList` 非空，或 `OnlineConfigKey`/`OnlineProfile` 非空 → 直接复用，不创建。
   - 两者均成功且为空 → 允许创建。
   - 查询失败/结构不可读 → 暂停创建并说明原因。
   - 人设：自填（`--profile` + `--async-generate-profile=false`）或按视频异步生成（默认）；异步前必须提示「创建分身需要几分钟，请稍等」。
   - CLI 先创建 Passport 对话 bot，再创建分身，一次 `--yes` 覆盖两步；前置失败或状态未知即停止，**不自动重试整条链路**。
   - `AGREEMENT_REQUIRED`：展示服务端协议链接原文，要求用户勾选「我已阅读并同意」，再调 `avatar agreement confirm --agreed --yes`，成功后**原参数**重试创建一次。
   - 创建结果未知：只读复查 `biz list` + `profile get`，不重跑创建。
3. **人设编辑**：展示当前人设 → 编辑 → 确认 → `avatar profile update --profile --yes`；审核拒绝时原样展示 `StatusMessage`，不自动改写重试。
4. **音色**：
   - `avatar voice config` 获取录音文案 → 用户上传 m4a/mp3/wav（≤8 MiB；非 m4a 必须显式格式）。
   - `avatar voice create --audio-data @file --audio-format --audio-text --yes`；仅 `accepted=true` 且 `tos_object_key` 非空算受理。
   - 保存本次 `tos_object_key`；`avatar voice query` 仅在 `generate_status=2 && has_avatar_voice=true && resource_path == tos_object_key` 时判定完成。
   - 试听：用户明确点击后才调 `avatar voice preview`；展示 `audio_url`。
5. **场景管理**：
   - 场景映射：`comment`=评论、`format`=AI 聊天、`im_doppe_single_chat`=私聊；**不提供群聊**。
   - 注意：1.0.1 的 `avatar biz activate --help` 文本仍列出 `im_group_chat（群聊）`，但官方 Skill 明确要求「严禁传入或试探开通群聊」；以 Skill 为准，UI 不展示、路由层拦截。
   - 开通：默认内部服务；选择自建服务前必须确认 `Publish.Status=DEPLOYED`，再传 `--is-douyin-cli-external-biz-id=true`。
   - 关闭：仅当场景在 `BizIdList` 中才调用；不在则提示已关闭。
   - 热切换：必须显式传 true/false；`Changed=false` 视为成功；保留开通状态。
   - 每次写后复查 `biz list`。
6. **互动边界**：页面明确说明「分身对话/私信/评论只能在抖音 App 内触发，CLI 不支持主动发送」；不提供发送入口。

**验收标准**：

- Given 已有分身，When 进入分身页，Then 直接展示已开通场景与人设，不显示「创建」主按钮。
- Given 查询分身状态失败，When 用户点击创建，Then 阻止创建并提示「暂时无法确认是否已有分身」。
- Given 创建返回 `AGREEMENT_REQUIRED`，Then 展示协议链接且「同意并继续」在未勾选时为禁用；拒绝则不调用 `agreement confirm`。
- Given 音色查询返回 `generate_status=2` 但 `resource_path` 与本次 `tos_object_key` 不同，Then 继续显示「生成中」，不把旧音色当新音色。
- Given 未部署自建代码，When 选择「自建服务」开通，Then 阻止并跳转自建 Agent 页面。
- Given 请求开通群聊，Then 入口不存在；直接访问路由时提示不支持。

---

#### M9 · 自建 Agent（P2）

**目标**：完成「下载模板/代码包 → 本地开发 → 上传 ZIP → 发布 → 等待部署 → 切流」的可观测链路，且**绝不执行用户代码**。

**依赖命令**：`high-code-avatar get`、`code upload --file`、`publish start --code-artifact-url`、`publish status`。

**功能**：

1. **来源**：`high-code-avatar get` 返回 `TemplateCodeURL` 或 `CodeArtifactURL`（签名链接，会过期）；展示过期时间与「重新获取」。
2. **下载**：下载到 `workspaces/<id>/agent/<timestamp>/`，解压前校验 ZIP 结构；展示文件树与 README 摘要。
3. **本地开发**：提供「在文件管理器中打开」「复制本地路径」；应用不内置编辑器、不执行 `npm install`、不运行 `node`。
4. **打包校验**（上传前本地执行）：
   - ZIP ≤ 20 MiB（20,971,520 字节）。
   - 核心文件位于 ZIP 根目录（不强制具体文件名，但警告 `node_modules/`、`.git/`、日志、`.env`、含 `API_KEY`/`SECRET`/`TOKEN` 的文件）。
   - 拒绝空 ZIP、损坏 ZIP、路径穿越条目（`../`）、绝对路径条目。
5. **上传**：`high-code-avatar code upload --file <zip> --yes`；保存返回的 `CodeArtifactURL` / `CodeArtifactSHA256`。
6. **发布**：`publish start --code-artifact-url <本次 URL> --yes`；保存 `Version` / `ReleaseID`。
7. **部署状态**：每 15s 查询一次 `publish status`，最长 10 分钟；`DEPLOYING` 继续，`DEPLOYED` 成功，`FAILED` 展示 `Publish.Message` 并停止；匹配本次 `Version`/`ReleaseID` 才算本次完成。
8. **切流**：部署成功后提示「尚未自动绑定」，提供跳转到场景管理；用户确认后热切换。

**规则**：

- 不上传旧包/模板 URL；必须使用本次上传返回的 URL。
- `DEPLOYING` 期间禁止重复上传或重复发布。
- 不自动轮询超过 10 分钟；超时后保留「继续查询」。
- `data={}` / `INVALID_RESPONSE` → 显示「本次未取得发布状态」，保留 `log_id`。

**验收标准**：

- Given ZIP 内含 `node_modules/`，When 选择上传，Then 本地阻止并列出原因，不发送请求。
- Given ZIP 为 21 MiB，Then 阻止并提示 20 MiB 上限。
- Given 发布返回 `DEPLOYING`，Then 每 15s 轮询且不重复 `publish start`；10 分钟后停止并保留手动查询。
- Given 状态返回其他 `Version`，Then 不判定本次成功，只展示「最近一次发布」。
- Given `FAILED`，Then 展示 `Message`，不自动切流。

---

#### M10 · 任务中心与审计（P0）

**目标**：任何一次操作都能回答「做了什么、做到哪、结果是什么、证据在哪」。

**功能**：

- 任务列表：类型、账号、状态、创建时间、耗时；筛选（状态/类型/账号/时间）。
- 任务详情：
  - 步骤时间线：每步请求摘要（脱敏）、响应摘要、错误码、耗时。
  - 确认单快照：内容、哈希、确认时间。
  - 原始数据：折叠展示 `data`/`error.details`/`log_id`，提供「复制脱敏副本」。
  - 操作：取消（仅 queued/running）、对账（仅写任务）、重试（生成新任务，需重新确认）、导出。
- 审计：只追加，不可编辑；支持导出 JSON/CSV。
- 全局任务指示器：运行中/待确认/失败角标。

**规则**：

- 重试永远创建新任务，保留 `retry_of`；不复用旧确认单。
- `unknown` 任务不能被标记为成功，只能通过对账变为 `succeeded`/`failed`。
- 取消写任务后仍按 `unknown` 对账。

**验收标准**：

- Given 一次发布任务，When 打开详情，Then 可按顺序看到 validate/upload/submit/verify 四步及各自耗时。
- Given 任务 `unknown`，When 点击对账，Then 只执行只读命令，并在时间线追加「对账」步骤。
- Given 导出审计，Then 不包含 token 与完整个人资料。
- Given 应用崩溃后重启，Then 运行中的任务显示为 `unknown`，不自动重跑。

---

#### M11 · 设置、更新与数据（P1）

**目标**：让依赖、账号、数据与更新都可控，且不把 CLI 更新与应用更新混在一起。

**功能**：

1. **CLI**：路径、版本、渠道、探测结果、重新探测；`self update --check` 查看最新版；`self update` 升级（macOS/Linux）。
   - Windows：隐藏 `self update`，展示官方 `install.ps1 -Force -AddToPath` 指引与「复制命令」。
   - 升级前提示「升级期间不要执行写操作」；升级后重新探测。
2. **应用更新**：electron-updater，检查/下载/重启安装；与 CLI 更新独立展示。
3. **账号档案**：新增/重命名/删除；删除时选择是否删除对应 `auth_dir`（默认保留，需二次确认）。
4. **数据**：
   - 原始响应保留期：7/30/90/永久。
   - 导出工作区（SQLite + 媒体清单 + 审计，JSON）。
   - 删除工作区（二次输入名称确认）。
   - 清空缓存（保留任务与审计）。
5. **诊断**：日志级别（info/debug）、打开日志目录、导出诊断包（脱敏）。
6. **关于**：应用版本、CLI 基线版本、开源许可、官方文档链接。

**验收标准**：

- Given Windows，When 打开设置 → CLI 更新，Then 只显示手动更新指引，不调用 `self update`。
- Given 用户把保留期改为 7 天，Then 后台任务在 24 小时内清理超过 7 天的 `response_json`/`raw_json`，审计不受影响。
- Given 删除工作区，Then 需输入工作区名称确认，删除后账号档案与素材不可恢复。
- Given 导出诊断包，Then 包内不含 token、二维码、完整个人资料与 `--debug` 请求体。

---

### 6.8 非功能需求

#### 6.8.1 性能预算

| 指标 | 预算 | 测量方式 |
| --- | --- | --- |
| 冷启动到总览可交互 | ≤ 2.5s（SSD） | 启动打点 |
| 路由切换 | ≤ 150ms | PerformanceObserver |
| 作品列表 1000 行滚动 | 稳定 60fps | 手动 + DevTools |
| IPC 往返（本地读） | P95 ≤ 50ms | 主进程埋点 |
| 内存占用（空闲） | ≤ 350MB | 活动监视器 |
| 安装包 | macOS ≤ 120MB | 构建产物 |
| 日志写入 | 异步，不阻塞 UI | pino transport worker |

#### 6.8.2 可靠性

- 所有写操作：确认单 → 执行 → 对账 → 审计，四者缺一不可。
- 任何未捕获异常必须进入错误边界，展示「复制诊断信息」，不白屏。
- 数据库开启 WAL 与 `busy_timeout=5000`；写入使用事务；迁移失败则回滚并进入只读模式。
- 网络/CLI 故障不影响已加载的本地数据。

#### 6.8.3 安全（Electron 加固，强制）

- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`。
- `preload` 只暴露白名单 API；每个 IPC handler 校验 `event.senderFrame.url` 属于应用自身。
- 禁止 `shell.openExternal` 任意 URL：仅允许 `https://` 且在域名白名单（`open.douyin.com`、`developer.open-douyin.com`、官方 CDN）。
- 禁止 `will-navigate` 跳出应用；`setWindowOpenHandler` 一律 `deny`。
- CSP：`default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self'`。
- 文件路径校验：所有用户选择的路径经 `realpath` 后必须位于允许目录（工作区/用户显式选择）；ZIP 条目拒绝路径穿越。
- 不在渲染进程持有任何文件系统能力；不做 `eval`/动态 `Function`。
- `safeStorage` 仅用于应用级非敏感配置加密；**不存 token**（token 由 CLI 管理）。

#### 6.8.4 隐私与合规

- 本地优先：不上传任何数据到第三方；应用自身不采集遥测（v1）。
- CLI 的 Metrics 行为由 CLI 控制，应用不改写 `METRICS_LOG_LEVEL`；在「关于」中说明。
- 个人数据最小化：列表默认摘要；详情按需；导出需确认。
- 数据删除：工作区删除 = SQLite 记录 + 素材 + 日志；提示 `auth_dir` 需单独处理。
- 遵循抖音平台规则：不批量、不自动化互动、不绕过审核；界面固定展示「内容仍需平台审核」。

#### 6.8.5 无障碍与国际化

- 键盘可达：所有操作可 Tab 到达；焦点可见；Esc 关闭弹层；Enter 提交确认。
- 对比度 ≥ 4.5:1；不只靠颜色表达状态（图标 + 文案）。
- 屏幕阅读器：表单 label、错误 `aria-describedby`、任务状态 `aria-live=polite`。
- v1 仅简体中文；文案集中在 `src/renderer/i18n/zh-CN.ts`，禁止硬编码散落。

#### 6.8.6 可观测性

- 日志：JSON lines，字段 `ts/level/module/job_id/account_id/action/duration_ms/error_code`；按天轮转，保留 14 天，单文件 ≤ 10MB。
- 脱敏在写入前完成，不是展示时。
- 关键路径埋点：启动、探测、登录、每次 CLI 调用、对账、导出。

---

## 7. Constraints & Risks

### 7.1 技术约束（不可协商）

| 约束 | 说明 | 产品应对 |
| --- | --- | --- |
| CLI 是实验性客户端 | 官方自述「能否访问由服务端渠道、应用权限和用户授权决定」 | 能力探测 + 按 scope 降级 + 清晰错误文案；不承诺「一定有权限」 |
| scope 需服务端准入 | 「API/scope 在线不等于能力绑定已准入」 | 首次使用逐能力探测；失败展示「需要开通」而非「登录失效」 |
| 输出 schema v1 | `ok/data/error/meta.schema_version` | 适配层严格校验；不兼容则禁用写 |
| 命令参数随版本演进 | 官方要求以实际 `help` 为准 | 启动解析 help；不硬编码未确认参数 |
| 写操作不可盲目重试 | `WRITE_OUTCOME_UNKNOWN` / 超时后重发可能重复 | 只读对账 + 人工决策 |
| 大整数 ID | 作品/评论 ID 可能超过 `2^53` | 全链路字符串 |
| 时间单位不统一 | 观看/喜欢=ms，收藏=µs，关注=秒，评论历史未确认 | 按命令分别处理，UI 标注单位，禁止全局换算 |
| 平台差异 | Windows 无 `self update`；Linux arm64 无 PC 设备 SDK | 平台分支 + 明确提示 |
| 无主动分身消息 | CLI 只能管理配置，不能在端内发消息 | UI 明确边界，不提供发送入口 |
| 群聊不支持 | 仅评论/AI 聊天/私聊 | 拦截并说明 |
| 文件限制 | 图片 ≤300 MiB、语音 ≤8 MiB、ZIP ≤20 MiB、`--data` ≤1 MiB（语音 12 / 代码 32） | 本地前置校验，避免无效上传 |
| 审核不可控 | 投稿/评论/人设均需平台审核 | 文案统一「已提交」，不承诺可见 |

### 7.2 设计约束

- 写操作必须「先预览、后确认」，确认单是硬门槛，不可用「记住我的选择」跳过。
- 不用红色/绿色单独表达状态；所有状态有文字。
- 不使用「一键发布全部」「自动回复」等暗示无人值守的文案。
- 所有抖音专有名词使用官方中文：作品、投稿、可见范围、AI 聊天、私聊、评论、人设、音色、场景。

### 7.3 数据与隐私

- 涉及个人数据：昵称、头像、open_id、作品、评论、观看/搜索历史、互关/关注列表、粉丝数、人设、音色。
- 存储位置：本机 `userData`；不加密 SQLite（依赖 OS 磁盘加密）；设置页明示。
- 保留期：原始响应默认 30 天；审计永久；用户可导出/删除。
- 禁止：把 token、二维码、完整个人数据写入日志、诊断包、崩溃报告。
- 合规：遵循《个人信息保护法》最小必要原则；不向第三方提供数据。

### 7.4 风险表

| 风险 | 可能性 | 影响 | 缓解 |
| --- | --- | --- | --- |
| CLI 输出/命令在升级后不兼容 | 中 | 高 | 适配层唯一耦合；schema/help 探测；不兼容时只读降级 |
| 账号实际无目标 scope | 高 | 中 | 逐能力探测；错误映射为「需开通」；提供申请指引 |
| 投稿结果不确定导致重复 | 中 | 高 | 拆分上传/投稿；持久化媒体 ID；禁止自动重试；只读对账 |
| 评论回复错对象 | 中 | 高 | ID 来自列表；确认单展示目标原文；回复的回复用 `ReplyToReplyId` |
| 分身重复创建 | 中 | 高 | 双重判重（biz list + profile get）；查询失败即暂停 |
| 自建 Agent 部署失败 | 中 | 中 | 匹配 Version/ReleaseID；展示 Message；不自动切流 |
| 用户伪造 vision 设备上下文 | 低 | 中 | v1 默认隐藏；要求真实字段；缺字段即阻止 |
| 大文件上传超时 | 中 | 中 | 10 分钟超时；进度；复用已上传媒体 |
| 应用崩溃导致任务悬挂 | 低 | 中 | 启动恢复为 `unknown`；不自动重跑 |
| Windows 用户无法自升级 CLI | 高 | 低 | 设置页展示官方手动命令 |
| 平台审核延迟被误判为失败 | 高 | 中 | `unknown` 状态 + 「可能仍在审核」文案 + 稍后重查 |

### 7.5 关键假设

> 假设一：官方 CLI 在未来 6 个月保持 JSON schema v1 与命令语义向后兼容。若破坏，适配层需版本分支；产品以「只读降级 + 明确提示」兜底。
>
> 假设二：目标用户愿意在首次使用时完成一次扫码与 CLI 安装。若安装门槛导致流失，二期再评估内置 CLI 分发（涉及签名与升级责任，v1 不做）。

---

## 8. Delivery Plan & Dependencies

### 8.1 外部依赖

| 依赖 | 用途 | 获取方式 | 失败时 |
| --- | --- | --- | --- |
| `douyin-open-cli` ≥1.0.1 | 全部抖音能力 | 官方 CDN 安装脚本 | 引导安装；应用只读可用 |
| 抖音账号与 scope | 实际调用 | 用户在开放平台申请/授权 | 功能降级并提示 |
| 官方 CDN（安装包/模板） | 安装、模板下载 | HTTPS | 展示手动下载地址 |
| ffprobe（可选） | 媒体元数据 | 系统已安装或用户配置路径；v1 不随包分发 | 跳过探测，不阻塞发布 |

**无自建后端**：v1 不依赖任何服务端；如未来增加团队协作，再单独立项。

### 8.2 工作分解与顺序

| 阶段 | 范围 | 依赖 | 出口标准（Exit Criteria） |
| --- | --- | --- | --- |
| P0 基建（约 1 周） | 仓库、Electron 壳、IPC 契约、SQLite 迁移、日志、错误边界、CI | 无 | `pnpm dev` 可启动；单测/类型检查/构建通过 |
| P1 网关（约 1 周） | M0 CLI 网关、探测、进程执行、超时/取消、脱敏 | P0 | 假 CLI 集成测试通过；诊断页可用 |
| P2 账号（约 1 周） | M1 登录/状态/多档案/退出 | P1 | 真机扫码成功；二维码流程与轮询符合验收 |
| P3 只读（约 1.5 周） | M2 总览、M4 作品库、M7 历史 | P2 | 只读页面在真实账号可用；空/错态完整 |
| P4 发布（约 2 周） | M3 发布流水线、确认单、对账、M10 任务中心 | P2 | 端到端发布一条测试视频；超时场景可对账；无重复 |
| P5 评论（约 1.5 周） | M5 评论树、草稿、逐条确认、回复对账 | P3 | 一级/二级回复正确；未知结果不重发 |
| P6 搜索（约 1 周） | M6 搜索、分页、沉淀、导出 | P3 | 四类搜索可用；vision 默认隐藏 |
| P7 分身（约 2 周） | M8 分身全链路；M9 自建 Agent | P2、P4 | 创建判重、协议、音色、场景、部署全链路可演练 |
| P8 硬化（约 1.5 周） | M11 设置/更新/数据、无障碍、性能、安全审计、打包签名 | 全部 | 三平台安装包产出；验收清单全绿 |

> 以上为相对工作量，不是承诺日期；每个阶段结束必须有一次真实账号的冒烟（写操作使用测试内容并人工确认）。

### 8.3 仓库结构（强制）

```text
.
├─ package.json
├─ pnpm-lock.yaml
├─ tsconfig.json                 # strict, noUncheckedIndexedAccess
├─ electron.vite.config.ts
├─ src/
│  ├─ main/
│  │  ├─ index.ts                # app lifecycle, window, security
│  │  ├─ ipc/                    # 每个 domain 一个 handler 文件
│  │  ├─ cli/
│  │  │  ├─ discover.ts          # 路径发现
│  │  │  ├─ probe.ts             # 版本/help/schema
│  │  │  ├─ gateway.ts           # spawn/超时/取消/并发
│  │  │  ├─ parse.ts             # JSON 契约解析
│  │  │  └─ redact.ts            # 脱敏
│  │  ├─ jobs/
│  │  │  ├─ engine.ts            # 状态机
│  │  │  ├─ publish.ts
│  │  │  ├─ comment.ts
│  │  │  ├─ avatar.ts
│  │  │  └─ reconcile.ts
│  │  ├─ db/
│  │  │  ├─ database.ts
│  │  │  ├─ migrations/
│  │  │  └─ repositories/
│  │  ├─ media/
│  │  ├─ security/
│  │  ├─ logging/
│  │  └─ update/
│  ├─ preload/
│  │  └─ index.ts                # contextBridge 白名单
│  ├─ renderer/
│  │  ├─ app/                    # 路由与布局
│  │  ├─ pages/                  # 每个路由一个目录
│  │  ├─ components/
│  │  ├─ hooks/
│  │  ├─ i18n/zh-CN.ts
│  │  └─ styles/
│  └─ shared/
│     ├─ contracts/              # IPC 请求/响应 zod schema + 类型
│     ├─ errors.ts               # 错误码与中文映射
│     ├─ commands.ts             # CLI 命令构造（纯函数）
│     └─ types.ts
├─ tests/
│  ├─ unit/
│  ├─ integration/               # fake-cli 驱动
│  └─ e2e/                       # Playwright
├─ scripts/
│  └─ fake-cli/                  # 仅测试用，绝不打包进产物
└─ build/                        # 图标、entitlements、公证配置
```

**模块边界**：

- `shared/commands.ts` 只负责「业务意图 → 参数数组」，不做 IO；必须可单测。
- `main/cli/gateway.ts` 是唯一 `spawn` 点。
- `main/jobs/*` 不得直接拼 CLI 参数，必须调用 `commands.ts` + `gateway`。
- `renderer` 不得出现任何 CLI 命令字符串。

### 8.4 工程脚本与约定

```json
{
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "package": "electron-builder --dir",
    "dist": "electron-builder",
    "typecheck": "tsc --noEmit",
    "lint": "eslint . --max-warnings=0",
    "format": "prettier --check .",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "db:migrate": "tsx scripts/migrate.ts"
  }
}
```

- Node 20 LTS，pnpm 9；`.nvmrc` 与 `packageManager` 双锁定。
- 分支：`main` 保护；功能分支 `feat/<module>-<short>`；修复 `fix/<issue>`。
- 提交：Conventional Commits（`feat(m3): ...`），一个 PR 只做一件事。
- PR 必须：类型检查 + lint + 单测 + 相关集成测试通过；UI 变更附截图/GIF；写操作变更附对账说明。
- 禁止提交：真实 token、二维码截图、用户数据、`node_modules`、构建产物。

### 8.5 Definition of Done（每个模块）

1. 功能按验收标准通过（手工 + 自动化）。
2. 空态、加载态、错误态、`unknown` 态齐全。
3. 所有写路径有确认单与审计。
4. 日志脱敏验证通过。
5. 单元测试覆盖命令构造、解析、状态机分支；集成测试覆盖至少一条失败/超时路径。
6. 文档更新：本 PRD 对应章节、README 的运行说明。
7. 无新增 `any`、无 `@ts-ignore`、无 `eslint-disable`（除非 PR 说明理由）。

### 8.6 发布节奏

| 阶段 | 范围 | 门槛 |
| --- | --- | --- |
| Alpha（内部） | P0–P4，macOS | 发布/对账跑通；仅测试账号 |
| Beta（邀请） | +M5/M6，macOS/Windows | 10 名创作者试用；重复投稿=0；崩溃<1% |
| GA | 全模块，三平台 | 验收清单全绿；安全自查；安装包签名/公证 |

版本号：应用 SemVer；CLI 版本单独展示；应用更新与 CLI 更新互不阻塞。

---

## 附录 A · CLI 能力矩阵（v1.0.1）

> 读/写列：R=只读，W=写入（必须 `--yes`）。scope 为 CLI 文档登记值；实际可用性由服务端准入决定。

### A.1 账号

| 命令 | 读/写 | scope | 关键参数 | 说明 |
| --- | --- | --- | --- | --- |
| `auth login` | W | 默认全部 | `--begin` / `--complete` / `--no-wait` / `--force` / `--key-dir` | 扫码；Agent 用 begin/complete 非阻塞 |
| `auth status` | R | — | 无 | 只查本地票据与权限元数据，不发起授权/续期，不访问业务接口 |
| `auth logout` | W | — | 无 | 删除本地登录态与 pending |

### A.2 作品与投稿

| 命令 | 读/写 | scope | 关键参数 | 限制 |
| --- | --- | --- | --- | --- |
| `video list` | R | `user.video.list.info` | `--count` 1–30、`--min-time`、`--max-time`、`--extra`、`--type` | 时间毫秒；`[MinTime, MaxTime)`；`Cursor` 作下次 `MaxTime`；`--type image` 未确认 |
| `video get` | R | `user.video.engagement.records` | `--video-id`；或 `--data` 的 `VideoIds[]` | 最多 20 个 int64 作品 ID |
| `video text` | R | `user.video.engagement.records` | `--video-id` / `item_id` | 返回 `high_quality_text` |
| `video parse` | R | 同上 | 同上 | 与 `video text` 同接口 |
| `video upload` | W | `video.create` | `--file` / `--data`、`--retries` 0–3 | 返回加密媒体 ID（非作品 ID） |
| `video upload-image` | W | `video.create` | `--file` / `--data` | 图片 ≤300 MiB；返回 `image_id` |
| `video publish` | W | `video.create` | `--file` 或 `--video-id` + `--title`；或 `--data` | `text` ≤1000 字；`private_status` 0/1/2 |

### A.3 搜索

| 命令 | 读/写 | scope | 关键参数 | 限制 |
| --- | --- | --- | --- | --- |
| `search all` | R | `aweme.dy.search_v3` | keyword、count、cursor、search_id、sort_type、publish_time、duration | 结果可能含直播 |
| `search video` | R | `aweme.dy.video_search_v3` | 同上（无 duration） | V3 契约不支持时长 |
| `search image-text` | R | `aweme.experience.search_v3` | `content_type=2` 固定 | 无发布时间/完整计数 |
| `search users` | R | `aweme.discover.search_v3` | keyword、count、cursor、search_id、`--filter` | filter 语法未确认 |
| `search vision` | R | `vision.search_v3` | `--image`、`--device-context` | 图片 ≤5 MiB；需真实移动设备 14 字段 |

### A.4 评论

| 命令 | 读/写 | scope | 关键参数 | 限制 |
| --- | --- | --- | --- | --- |
| `comment list` | R | `user.video.list.info` | video-id、page-size、page-token | page-size 1–50；游标数字字符串 |
| `comment reply-list` | R | `user.video.list.info` | video-id、comment-id、page-size、page-token | 同上 |
| `comment create` | W | `douyin_comment_write` | video-id、`--text` / `--text-file` | 只发一级评论；`ReplyId`/`ReplyToReplyId` 走 `--data` |
| `comment reply` | W | `douyin_comment_write` | video-id、comment-id、text | `--data` 可指定回复的回复 |

### A.5 用户与关系

| 命令 | 读/写 | scope | 关键参数 | 限制 |
| --- | --- | --- | --- | --- |
| `user profile` | R | `user.video.list.info` | `--extra` | 当前授权账号 |
| `user likes` | R | `user.video.engagement.records` | count 1–30、min/max-time | 毫秒；`[Min,Max)` |
| `user favorites` | R | `user.video.engagement.records` | count 1–30、min/max-time | **微秒**（与 likes 不同） |
| `user mutuals` | R | `friend.list` | count、offset | 仅返回同样授权的互关用户 |
| `user following` | R | `user.following.list` | count、max-time、min-time | 秒；MaxTime 包含 |
| `user follower-count` | R | `follower.count` | 无 | 当前公开粉丝数；0 有效 |

### A.6 历史

| 命令 | 读/写 | scope | 关键参数 | 限制 |
| --- | --- | --- | --- | --- |
| `history video` | R | `user.video.engagement.records` | count 1–30、min/max-time | 毫秒 |
| `history live` | R | `user.live.view.history` | count 1–20、cursor | `AfterCursor` |
| `history comment` | R | `user.video.engagement.records` | count、start/end-time | **时间单位未确认** |
| `history search` | R | `user.serach.history_words` | count、start/end-time | 秒；`next_cursor`/`has_more` |

### A.7 AI 分身（12 条）

| 命令 | 读/写 | scope | 关键约束 |
| --- | --- | --- | --- |
| `avatar create` | W | `aweme_ai.avatar.openapi_create_avatar` | `Source` 固定 `douyin_cli`；自填人设须 `--async-generate-profile=false` |
| `avatar agreement confirm` | W | 同上 | 必须 `--agreed --yes`；不能代替用户同意 |
| `avatar biz list` | R | `aweme_ai.avatar.openapi_biz` | 默认 `Source=3` |
| `avatar biz activate` | W | `aweme_ai.avatar.openapi_biz_write` | 仅 `comment` / `format` / `im_doppe_single_chat` |
| `avatar biz close` | W | 同上 | 已关闭不重复调用 |
| `avatar biz runtime update` | W | `aweme_ai.avatar.openapi_create_avatar` | 必须显式 true/false；`Changed=false` 仍成功 |
| `avatar profile get` | R | `aweme_ai.avatar.openapi_profile` | 返回 `OnlineConfigKey`/`OnlineProfile` |
| `avatar profile update` | W | `aweme_ai.avatar.openapi_profile_write` | 审核拒绝保留 `StatusMessage` |
| `avatar voice config` | R | `aweme_ai.avatar.openapi_voice` | 返回 `record_text`/`preview_text` |
| `avatar voice create` | W | `aweme_ai.avatar.openapi_voice_write` | 音频 ≤8 MiB；m4a/mp3/wav；Base64 |
| `avatar voice query` | R | `aweme_ai.avatar.openapi_voice` | 需 `generate_status` + `has_avatar_voice` + `resource_path` 匹配 |
| `avatar voice preview` | R | `aweme_ai.avatar.openapi_voice` | `--input` ≤500 字符；返回 `audio_url` |

### A.8 自建 Agent（4 条）

| 命令 | 读/写 | scope | 关键约束 |
| --- | --- | --- | --- |
| `high-code-avatar get` | R | `aweme_ai.avatar.manage` | `TemplateCodeURL` / `CodeArtifactURL` 会过期 |
| `high-code-avatar code upload` | W | 同上 | ZIP ≤20 MiB；Base64 后 ≤27,962,028 字节 |
| `high-code-avatar publish start` | W | 同上 | 必须用本次上传返回的 URL |
| `high-code-avatar publish status` | R | 同上 | 只查最近一次；匹配 `Version`/`ReleaseID` |

### A.9 管理

| 命令 | 读/写 | 说明 |
| --- | --- | --- |
| `self update --check` | R | 只查版本，不替换文件 |
| `self update` | W | macOS/Linux 更新 CLI+Skill；Windows 不支持 |
| `help [路径...]` | R | 逐层帮助；不联网 |

**统计**：10 个一级分组，47 条命令（含 help）。其中有副作用/写入命令 17 条（登录、退出、上传、投稿、评论、分身配置、代码上传/发布、CLI 自更新），其余为只读/管理。

---

## 附录 B · 命令契约与参数约定

### B.1 通用调用约定

| 约定 | 规则 |
| --- | --- |
| 输出 | 默认且仅支持 JSON（`--output json`） |
| 原始输入 | `--data 'JSON'` / `--data @FILE` / `--data -`；单 UTF-8 对象；≤1 MiB；不允许重复键；保留嵌套与整数精度 |
| 互斥 | `--data` 与业务字段 flags 互斥；`video publish` 的 `--file` 与 `--video-id` 互斥；`--text` 与 `--text-file` 互斥 |
| 默认值 | 原始 JSON **不补**快捷参数默认值；使用 `--data` 时必须自行给全 `Count`/`MaxTime` 等必填字段 |
| 预览 | `--dry-run` 仅本地预览，不证明服务端接受；不上传、不调用设备 SDK |
| 写入 | 必须 `--yes`；失败也检查 `data`、`error.details`、`log_id` |
| 调试 | `--debug` 输出脱敏请求；**禁止** `--debug-unsafe` |

### B.2 ID 语义（最容易出错）

| ID | 来源 | 用途 | 禁止 |
| --- | --- | --- | --- |
| 加密媒体 ID | `video upload` 返回的 `video_id` | `video publish --video-id` | 当作作品 ID 去评论/查询 |
| 作品 ID | `video list` / 发布结果 | `video get`、`comment list`、`video text` | 当作上传媒体 ID |
| `image_id` | `video upload-image` 返回 | `custom_cover_image_url` | 传本地路径或普通 URL |
| `comment_id` | `comment list` / `reply-list` | `comment reply --comment-id` | 用昵称猜 |
| `tos_object_key` | `avatar voice create` 返回 | 与 `voice query` 的 `resource_path` 比对 | 展示给最终用户 |

### B.3 时间单位

| 命令 | 单位 | 区间语义 |
| --- | --- | --- |
| `video list` / `user likes` / `history video` | 毫秒 | `[MinTime, MaxTime)` |
| `user favorites` | **微秒** | `[MinTime, MaxTime)`；字段说明写「包含」，以文档正文为准并实测 |
| `user following` | 秒 | `MaxTime` 包含；`MinTime` 不包含 |
| `history search` | 秒 | 闭区间 |
| `history comment` | **未确认** | 不换算，原值透传 |
| `cover_tsp` | 秒（浮点） | 视频帧位置 |

> `history video` 的字段说明写 `MaxTime`「包含」，但命令正文写 `[MinTime, MaxTime)`，存在歧义；实现按正文左闭右开，并用真实数据校验。

### B.4 分页模式

| 模式 | 命令 | 下一页 |
| --- | --- | --- |
| Cursor 作为时间上界 | `video list`、`user likes/favorites`、`history video`、`user following` | 保留 `MinTime`，`MaxTime = Cursor` |
| Cursor + search_id | `search *` | 同时带首屏 `search_id` 与本页 `cursor`；`has_more` 判断 |
| 数字游标 | `comment list/reply-list` | 返回的下一页 token |
| Offset | `user mutuals` | `offset += count` |
| AfterCursor | `history live` | `AfterCursor = 返回 cursor` |

---

## 附录 C · 错误码、状态与文案

### C.1 CLI 错误（实测/文档）

| code | 来源 | 可重试 | 产品动作 | 用户文案 |
| --- | --- | --- | --- | --- |
| `INVALID_ARGUMENT` | 实测 | 否 | 修正参数；不重登 | 「参数不合法：{message}」 |
| `AUTH_REQUIRED` | 文档 | 否 | 引导登录 | 「登录已失效，请重新扫码」 |
| `AUTH_REFRESH_FAILED` | 文档 | 视原因 | 展示详情；临时故障稍后重试 | 「登录续期失败：{原因}」 |
| `AUTH_DEVICE_UNAVAILABLE` | 文档 | 否 | 说明设备限制 | 「当前设备无法完成抖音设备校验」 |
| `REQUEST_TIMEOUT` | 文档 | 写：否；读：是 | 写→对账；读→退避重试 | 「请求超时，正在核对结果」 |
| `REQUEST_CANCELED` | 文档 | 否 | 按 unknown 处理 | 「请求已取消」 |
| `WRITE_OUTCOME_UNKNOWN` | 文档 | 否 | 只读对账 | 「暂时无法确认是否成功」 |
| `INVALID_RESPONSE` | 文档 | 否 | 保留原始响应 | 「服务返回无法解析，请稍后重查」 |
| `API_ERROR` | 文档 | 视 `retryable` | 展示服务端原文 | 「抖音服务返回错误：{message}」 |

### C.2 本地错误（应用定义）

| code | 触发 | 用户文案 | 处理 |
| --- | --- | --- | --- |
| `CLI_NOT_FOUND` | 未发现可执行文件 | 「未找到抖音 CLI」 | 进入安装引导 |
| `CLI_VERSION_UNSUPPORTED` | <1.0.1 | 「CLI 版本过低」 | 禁用写，提示升级 |
| `CLI_PROTOCOL_ERROR` | stdout 非 JSON/多段 | 「CLI 输出无法解析」 | 保留前 8 KiB；不重试 |
| `CLI_SCHEMA_UNSUPPORTED` | `schema_version != 1` | 「CLI 协议版本不兼容」 | 只读降级 |
| `CLI_PROCESS_FAILED` | 崩溃/非 0/1 退出 | 「CLI 进程异常退出」 | 展示退出码 |
| `APPROVAL_REQUIRED` | 无确认单 | 「请先确认本次操作」 | 打开确认单 |
| `APPROVAL_EXPIRED` | 超过 10 分钟 | 「确认已过期，请重新确认」 | 重新生成 |
| `APPROVAL_MISMATCH` | 参数哈希不一致 | 「内容已变更，请重新确认」 | 阻止执行 |
| `PRECONDITION_FAILED` | 判重/部署未就绪等 | 具体原因 | 跳转前置步骤 |
| `FILE_INVALID` | 不存在/空/超限/类型不符 | 具体原因 | 阻止上传 |
| `RATE_LIMITED` | 本地节流 | 「操作过于频繁」 | 自动排队 |

### C.3 任务状态语义

| 状态 | 含义 | 可否重试 | UI |
| --- | --- | --- | --- |
| `queued` | 等待执行 | 可取消 | 队列中 |
| `running` | 执行中 | 可取消 | 进度 |
| `awaiting_approval` | 等待确认 | 可拒绝 | 高亮 |
| `succeeded` | 已确认成功 | — | 绿色 + 结果 |
| `failed` | 明确失败 | 可新建任务 | 红色 + 原因 |
| `unknown` | 结果不确定 | 只能对账 | 黄色 + 「待确认」 |
| `canceled` | 用户取消 | 可新建 | 灰色 |

---

## 附录 D · 开发规范

### D.1 TypeScript

- `strict: true`、`noUncheckedIndexedAccess: true`、`exactOptionalPropertyTypes: true`、`noImplicitOverride: true`。
- 边界禁止 `any`：IPC 入参/出参、CLI JSON、表单值全部经 zod 解析后再进入领域层。第三方无类型时用 `unknown` + 类型守卫。
- 领域 ID 一律 `type VideoId = string & { readonly __brand: 'VideoId' }` 之类的 branded type，禁止裸 `string` 混用。
- 时间统一 `type UnixMs = number`；禁止在领域层出现 `Date`（展示层再转）。
- 金额/计数可能超过 `2^53` 时用 `string`。
- 错误用可辨识联合：

```ts
type AppError =
  | { kind: 'cli'; code: CliErrorCode; message: string; details?: unknown; logId?: string }
  | { kind: 'local'; code: LocalErrorCode; message: string }
  | { kind: 'validation'; issues: z.ZodIssue[] };
```

- 禁止 `@ts-ignore`；必要时 `@ts-expect-error` 并附原因。
- 导出函数必须有显式返回类型（公共 API）；内部可推断。

### D.2 IPC 契约

- 通道命名：`wb:<domain>:<action>`，例如 `wb:auth:status`、`wb:publish:submit`、`wb:jobs:list`。
- 所有 handler 使用统一包装：

```ts
type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };
```

- 入参：`z.object({...}).strict()`；禁止透传任意对象到 CLI。
- 出参：只返回渲染层需要的字段；原始响应单独走 `wb:jobs:raw` 且默认折叠。
- handler 内必须校验 sender：

```ts
if (!isTrustedFrame(event.senderFrame)) throw new Error('UNTRUSTED_FRAME');
```

- 渲染层不直接调用 `ipcRenderer`；通过 `preload` 暴露的领域 API（`window.wb.auth.status()`）。
- 新增/修改 IPC 必须同步更新 `src/shared/contracts` 与本文档。

### D.3 命令构造（`shared/commands.ts`）

- 纯函数：输入业务对象，输出 `{ binArgs: string[]; redactedArgs: string[]; stdin?: string }`。
- 禁止在构造器里读文件、读环境、生成时间；时间/路径由调用方传入，保证可测试。
- 每个命令一个 builder，命名 `buildVideoPublish`、`buildCommentReply`。
- 布尔参数显式写 `--flag=true|false`，不使用「有= true」的隐式写法（跨平台更稳）。
- 路径一律绝对路径；Windows 反斜杠由 `spawn` 处理，不手工转义。
- `--data` 模式与 flags 模式二选一，builder 负责断言互斥。
- 单元测试必须覆盖：最小参数、完整参数、互斥报错、中文/空格路径、超长文本。

示例：

```ts
export function buildVideoPublish(input: PublishInput): CommandSpec {
  if (input.videoId) {
    return {
      binArgs: ['video', 'publish', '--video-id', input.videoId,
        '--title', input.text, '--yes'],
      redactedArgs: ['video', 'publish', '--video-id', '<media>',
        '--title', '<text>', '--yes'],
    };
  }
  throw new ValidationError('videoId required');
}
```

### D.4 数据库

- 只通过 repository 访问；禁止在 handler/组件里写 SQL。
- 每个写操作一个事务；跨表写（job + step + audit）必须原子。
- 迁移文件命名 `0001_init.sql`、`0002_xxx.sql`；启动时按 `user_version` 顺序执行。
- 查询必须显式列名，禁止 `SELECT *`。
- JSON 字段只存「原始响应/扩展」，可检索字段必须建列。
- 删除使用外键 `ON DELETE CASCADE`；审计表不设外键，防止任务删除后审计丢失。
- 大文本（原始响应）超过 256 KiB 时截断存储，并在 UI 标注「已截断」。

### D.5 错误处理

- 禁止吞异常；每个 `catch` 必须：映射为 `AppError`、记录日志、返回用户可读文案。
- 用户文案不出现英文错误码、堆栈、`WRITE_OUTCOME_UNKNOWN`；技术细节放「详情」。
- 写操作 catch 到超时/unknown 时，**只能**进入对账流程，不得调用写命令。
- 只读重试必须满足：`retryable === true`、未收到响应、次数 ≤2、指数退避（500ms/1500ms + 0–250ms 抖动）。
- 对账失败不改变任务状态，只追加一条 `reconcile_failed` 步骤。

### D.6 日志与脱敏

- 使用 pino；字段固定，禁止拼接字符串日志。
- 级别：`error`（需人工处理）、`warn`（降级/重试）、`info`（状态迁移）、`debug`（仅诊断模式）。
- 脱敏在 logger serializer 中统一执行，业务代码不得自行拼接敏感字段。
- 不记录：stdout 全文、`--data` 原文、文件内容、二维码、token、音频 Base64、`user_json`。
- 记录：命令名、参数名（非值）、参数哈希、耗时、退出码、`log_id`、错误码。
- 诊断包：`diagnostics-<timestamp>.zip`，含环境摘要、最近 200 条日志（已脱敏）、最近 20 个任务摘要；不含数据库与素材。

### D.7 UI/UX 规则

- 每个数据页面必须有四态：loading（骨架）、empty（说明 + 下一步）、error（原因 + 重试）、success。
- 写操作按钮文案使用动词 + 对象：「提交投稿」「提交回复」「开通 AI 聊天」，禁止「确定」。
- 确认单必须展示**最终**内容，不允许「见上方」；长文本可滚动但默认展开前 6 行。
- 危险操作（退出登录、删除工作区、关闭场景）使用二次确认；删除工作区需输入名称。
- 不用 toast 承载错误详情；toast 只做「已复制」等轻提示，错误进入页面内错误区或任务详情。
- 状态颜色 + 图标 + 文案三重编码；`unknown` 永远不用绿色。
- 表单校验在 blur 与 submit 双触发；错误定位到字段。
- 所有时间显示本地时区，并附相对时间（如「3 分钟前」）；原始时间在 tooltip。
- 列表默认 20 条，虚拟滚动阈值 200 条。

### D.8 安全编码

- 渲染进程禁止 `require`、`process`、`fs`；仅使用 preload 暴露 API。
- 禁止把用户输入拼进 CLI 参数以外的任何命令；CLI 参数用数组。
- 文件选择必须经 `dialog.showOpenDialog`；不信任前端传来的任意路径。
- 上传前用 `realpath` + 允许目录校验；符号链接解析后校验。
- ZIP 解压/校验拒绝：`../`、绝对路径、符号链接、超大解压比（>100:1）。
- 外部链接白名单校验后再 `shell.openExternal`。
- 应用启动时检查 `app.isPackaged` 决定是否允许 DevTools；生产禁用。
- 依赖审计：`pnpm audit --prod` 纳入 CI；高危阻断发布。

### D.9 Code Review Checklist

- [ ] 是否有新的 CLI 调用绕过 `CliGateway`？
- [ ] 写路径是否有确认单、审计、对账？
- [ ] 是否把大整数 ID 转成了 `number`？
- [ ] 时间单位是否与该命令一致？
- [ ] 是否误用媒体 ID / 作品 ID？
- [ ] 是否捕获并映射了 `unknown`？
- [ ] 日志是否可能泄露 token/个人数据？
- [ ] IPC 是否做了 zod 校验与 sender 校验？
- [ ] 失败态是否有用户可执行的下一步？
- [ ] 是否新增了未在 PRD/契约中的字段或命令？

---

## 附录 E · 测试策略与 CI

### E.1 测试金字塔

| 层 | 工具 | 覆盖 | 是否进 CI |
| --- | --- | --- | --- |
| 单元 | Vitest | 命令构造、JSON 解析、脱敏、校验、状态机转移、时间/ID 工具 | 是 |
| 集成 | Vitest + fake-cli | CliGateway 的超时/取消/非 JSON/schema 不符；JobEngine 的 resume/reconcile | 是 |
| 组件 | Vitest + Testing Library | 确认单、评论树、四态页面 | 是 |
| E2E | Playwright（Electron） | 首次启动、登录（mock）、发布 happy path、发布超时对账、评论回复、分身协议门槛 | 是（无真实写） |
| 真机冒烟 | 手工脚本 | 真实账号只读 + 测试内容写入 | 发布前人工 |

### E.2 fake-cli 规范

`scripts/fake-cli` 是一个 Node 脚本，行为由环境变量控制：

```text
FAKE_SCENARIO=ok|error|timeout|unknown|non_json|schema2|upgrade_notice|slow
FAKE_FIXTURE=<path>          # 返回固定 JSON
```

要求：

- 输出到 stdout 的 JSON 必须与真实 CLI 同构（`ok/data/error/meta`）。
- `upgrade_notice` 场景在 stderr 输出版本提示，stdout 仍为业务 JSON。
- `timeout` 场景睡眠超过应用超时，用于验证取消与 `unknown`。
- `unknown` 场景返回 `WRITE_OUTCOME_UNKNOWN` 且 `data` 保留部分响应。
- 测试夹具全部脱敏，禁止真实用户数据。

### E.3 必测失败路径

1. `video upload` 成功、`video publish` 超时 → 任务 `unknown`，对账只调 `video list`，不重复上传。
2. `comment reply` 返回 `WRITE_OUTCOME_UNKNOWN` → 对账未找到 → 状态保持 `unknown`，提供「稍后重查」。
3. `avatar create` 返回 `AGREEMENT_REQUIRED` → 未勾选协议时无法继续；勾选后 confirm 成功再 create。
4. `avatar voice query` 的 `resource_path` 与本次 `tos_object_key` 不同 → 不判定完成。
5. `high-code-avatar publish status` 返回其他 Version → 不判定本次成功。
6. CLI stdout 含升级提示（非 JSON）→ `CLI_PROTOCOL_ERROR`，不误判业务成功。
7. CLI 版本 0.9.x → 写操作禁用。
8. 数据库迁移失败 → 只读模式 + 可导出。
9. 应用在执行中崩溃 → 重启后任务 `unknown`，不自动重跑。
10. 确认单生成后修改文案 → `APPROVAL_MISMATCH`。

### E.4 CI 流水线

```yaml
# .github/workflows/ci.yml（示意）
jobs:
  verify:
    strategy:
      matrix:
        os: [macos-14, ubuntu-22.04, windows-2022]
    steps:
      - pnpm install --frozen-lockfile
      - pnpm typecheck
      - pnpm lint
      - pnpm test -- --coverage
      - pnpm build
      - pnpm test:e2e   # 使用 fake-cli，禁止真实账号
```

门槛：

- 单测行覆盖 ≥ 80%（`shared/` 与 `main/jobs` ≥ 90%）。
- 类型检查、lint 零警告。
- E2E 在 macOS 与 Windows 必跑；Linux 允许仅单测（性能考虑）。
- `pnpm audit --prod` 无 high/critical。
- 构建产物大小超预算 → 警告不阻断；连续两次超 20% → 阻断。

### E.5 测试数据

- 所有夹具放 `tests/fixtures/`，命名 `<command>.<scenario>.json`。
- 禁止提交真实昵称、open_id、评论正文、头像 URL。
- 大文件测试用生成器（`ffmpeg -f lavfi`）而不是提交二进制。

---

## 附录 F · 安装、分发与更新（依据官方安装指南）

### F.1 官方安装方式（应用只展示，不代执行）

**macOS / Linux**

```sh
tmp_dir="$(mktemp -d)"
curl --fail --location --proto '=https' --proto-redir '=https' \
  'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh' \
  --output "$tmp_dir/install.sh" &&
sh "$tmp_dir/install.sh"
```

- 默认二进制：`~/.local/bin/douyin-open-cli`
- 默认 Skill：`~/.agents/skills/douyin-open-cli/`
- PATH：`export PATH="$HOME/.local/bin:$PATH"`
- 自定义：`--bin-dir`、`--skills-dir`

**Windows**

```powershell
$installer = Join-Path $env:TEMP "douyin-open-cli-install.ps1"
Invoke-WebRequest -UseBasicParsing `
  "https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.ps1" `
  -OutFile $installer
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -AddToPath
```

- 默认二进制：`%LOCALAPPDATA%\douyin-open-cli\bin\douyin-open-cli.exe`
- 默认 Skill：`%USERPROFILE%\.agents\skills\douyin-open-cli\`
- `-AddToPath` 仅追加用户级 PATH；无需管理员权限。

**渠道安装**：`channels/<channel>/install.sh` 或 `-Channel <channel>`。支持值：`aihsx`、`kaka`、`zhendi`、`kpznx`、`syhcb`；非法/缺失按 `cli`。渠道写入配置目录 `douyin-open-cli/channel`，升级保留。`DOUYIN_OPEN_CLI_CONFIG_DIR` 可指定绝对配置目录，安装后不要随意改动。

**Windows ZIP 手动安装**：从 `https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/` 下载 `douyin-open-cli-<version>-windows-<arch>.zip`，用同目录 `SHA256SUMS-<version>` 校验后解压。

### F.2 CLI 自更新行为（应用必须理解）

- 普通命令每 24h 通过 `https://open.douyin.com/api/douyin/v1/cli/version/` 检查；发现新版后从发行 CDN 下载并校验。
- macOS/Linux：更新二进制与 Skill 后**用新版执行原命令**，无需另行确认；升级提示写 stderr，stdout 仍是业务 JSON。
- 可修复失败会刷新元数据、重新下载并重试一次；仍失败则提示手动升级，旧版继续执行。
- Windows：不支持自升级；提示用 `install.ps1 -Force` 更新，同时继续旧版命令。
- `help`、`--version`、`self update --check` 不触发自动安装；离线不阻止业务；`DOUYIN_OPEN_CLI_NO_UPDATE_CHECK` 已不再关闭检测。
- 显式 `self update` 失败仍返回错误。

**产品规则**：

- 不把 stderr 的升级提示当作业务失败。
- 不因升级提示重新授权或重复写入。
- 升级进行中禁止发起写操作（应用侧加锁）。
- 应用设置页展示 CLI 当前版本/最新版本/更新按钮；Windows 隐藏按钮。

### F.3 应用分发

| 平台 | 产物 | 签名 | 更新 |
| --- | --- | --- | --- |
| macOS | `.dmg`（arm64/x64 或 universal） | Developer ID + 公证 +  hardened runtime | electron-updater（zip） |
| Windows | NSIS `.exe`（x64/arm64） | Authenticode | electron-updater |
| Linux | AppImage / deb | 可选 GPG | 手动/包管理器 |

- 应用更新与 CLI 更新完全独立；设置页分开显示。
- 首次启动不自动下载 CLI；只做检测与引导。
- 卸载应用不删除 CLI 与登录态；设置页提供清理入口。

---

## 附录 G · 验收清单（GA 门槛）

### G.1 功能

- [ ] M0 首次启动可检测/引导安装 CLI，版本过低时只读降级。
- [ ] M1 扫码登录、状态、权限缺口、退出、多档案全部通过。
- [ ] M2 总览四块数据独立加载，局部失败不影响全局。
- [ ] M3 发布：拆分上传/投稿、封面、可见范围、确认单、对账、重复素材警告。
- [ ] M4 作品库：分页、详情、文本、ID 精度。
- [ ] M5 评论：两级树、回复目标、草稿、逐条确认、对账。
- [ ] M6 搜索：四类、筛选、分页、沉淀、导出；vision 默认隐藏。
- [ ] M7 历史：四类、单位标注、隐私确认。
- [ ] M8 分身：判重、协议、人设、音色、场景、热切换、边界说明。
- [ ] M9 自建 Agent：模板、ZIP 校验、上传、发布、轮询、切流提示。
- [ ] M10 任务中心：时间线、确认单、原始数据、对账、重试、审计。
- [ ] M11 设置：CLI/应用更新、数据保留、导出、删除、诊断。

### G.2 可靠性

- [ ] 所有写操作 100% 有确认单与审计记录。
- [ ] 所有超时/unknown 场景只对账，不自动重发。
- [ ] 崩溃恢复后无自动重跑。
- [ ] 重复素材 24h 内被识别并警告。

### G.3 安全与隐私

- [ ] contextIsolation/sandbox/CSP/IPC sender 校验全部开启。
- [ ] 日志、诊断包、导出文件均通过脱敏测试。
- [ ] 外部链接白名单生效。
- [ ] 卸载/删除工作区行为符合说明。

### G.4 质量

- [ ] 三平台安装包可启动、可登录、可发布（测试账号）。
- [ ] 单测覆盖率达标；E2E 全绿。
- [ ] 冷启动 ≤2.5s；列表滚动 60fps。
- [ ] 无 P0/P1 缺陷；P2 有明确排期。

---

## 附录 H · 开放问题（开发前需确认）

| # | 问题 | 影响 | 当前处理 |
| --- | --- | --- | --- |
| 1 | CLI 输出 schema 的正式兼容承诺与版本策略 | 适配层稳定性 | 按 v1 解析；不兼容即只读降级 |
| 2 | 各 scope 的开通流程与审批时长 | 功能可用性 | 逐能力探测；失败提示「需开通」 |
| 3 | 平台对发布/评论的速率限制 | 节流参数 | 默认 2 req/s，可配置 1–5 |
| 4 | `video list --type image` 是否可用 | 图文筛选 | v1 隐藏 |
| 5 | `history comment` 时间单位 | 历史评论查询 | 原值透传 + 明确提示 |
| 6 | `user favorites` 时间单位（µs vs 包含语义） | 收藏分页 | 按文档 µs，实测校验 |
| 7 | `search vision` 的移动设备上下文是否接受 PC 身份组合 | 图搜可用性 | 默认隐藏，仅实验室 |
| 8 | Windows CLI 自升级的后续计划 | 更新体验 | 手动指引 |
| 9 | Linux arm64 PC SDK 支持计划 | 登录可用性 | 只读降级 |
| 10 | 自建 Agent 模板的 Node 版本与依赖策略 | 本地开发体验 | 只提供下载/上传，不执行 |
| 11 | 抖音审核延迟的典型时长 | `unknown` 文案 | 统一「可能仍在审核」 |
| 12 | 是否允许应用内直接分发 CLI | 安装门槛 | v1 不内置，避免签名/升级责任 |

---

## 附录 I · 开发任务拆解（可直接建 Issue）

> 估时为单人净开发时间（人日），不含等待权限/审核；依赖列中的任务必须先完成。每个任务以「可演示 + 有测试」为完成标准。

### I.1 任务列表

| ID | 模块 | 任务 | 主要产出 | 依赖 | 估时 |
| --- | --- | --- | --- | --- | --- |
| T01 | 基建 | 仓库脚手架 | pnpm/Electron/Vite/TS/Tailwind/目录结构 | — | 1 |
| T02 | 基建 | Electron 安全基线 | contextIsolation/sandbox/CSP/导航拦截/IPC sender 校验 | T01 | 1 |
| T03 | 基建 | IPC 契约 | `shared/contracts` zod schema + `IpcResult` + preload 白名单 | T01 | 2 |
| T04 | 基建 | 数据库与迁移 | `workbench.db`、schema、repository 基类、迁移执行器 | T01 | 2 |
| T05 | 基建 | 日志与脱敏 | pino、轮转、redactor、诊断导出骨架 | T02 | 1.5 |
| T06 | 基建 | CI | 三平台矩阵、typecheck/lint/test/build/e2e | T01 | 1 |
| T07 | M0 | CLI 发现 | 路径优先级、版本读取、安装引导页 | T02 | 1 |
| T08 | M0 | 能力探测 | help 解析、命令树、fingerprint、基线比对 | T07 | 2 |
| T09 | M0 | CLI 网关 | spawn、超时、取消、并发队列、环境注入 | T07 | 3 |
| T10 | M0 | 输出解析与错误映射 | schema v1 校验、错误码映射、原始输出保留 | T09 | 1.5 |
| T11 | M0 | fake-cli | 场景化假 CLI + fixtures | T10 | 2 |
| T12 | M1 | 扫码登录 | begin/complete、二维码展示、串行轮询 | T09 | 2.5 |
| T13 | M1 | 登录状态与权限 | status 解析、能力缺口映射 | T12 | 1.5 |
| T14 | M1 | 多账号档案 | auth_dir 隔离、切换器、任务绑定校验 | T13 | 2 |
| T15 | M1 | 退出登录 | 二次确认、logout、状态复核 | T13 | 0.5 |
| T16 | M2 | 总览 | 账号卡、粉丝数、最近作品、待办、能力状态 | T13, T17 | 2 |
| T17 | M4 | 作品列表 | 分页、时间筛选、空/错态 | T10 | 2 |
| T18 | M4 | 作品详情与文本 | get（≤20）、text、ID 精度 | T17 | 1 |
| T19 | M3 | 发布表单与校验 | 文件选择、哈希、文案、可见范围、ffprobe 可选 | T09 | 2 |
| T20 | M3 | 视频上传步骤 | upload、超时、媒体 ID 持久化、复用 | T19, T26 | 2 |
| T21 | M3 | 封面上传 | upload-image、image_id 映射 | T20 | 1 |
| T22 | M3 | 投稿提交 | publish --video-id、参数构造、确认后执行 | T21, T23 | 2 |
| T23 | M3 | 确认单 | 生成/展示/哈希/过期/校验 | T03, T19 | 2 |
| T24 | M3 | 对账 | video list 时间窗口匹配、unknown 处理 | T22 | 2 |
| T25 | M3 | 重复素材防护 | sha256 24h 检测、历史提示 | T20 | 1 |
| T26 | M10 | 任务引擎 | 状态机、步骤、恢复、幂等键 | T04 | 3 |
| T27 | M10 | 任务中心 UI | 列表、时间线、原始数据、重试/取消 | T26 | 2.5 |
| T28 | M10 | 审计 | 追加写、筛选、导出 | T26 | 1 |
| T29 | M5 | 评论列表与树 | list/reply-list、两级树、分页 | T10 | 2.5 |
| T30 | M5 | 回复草稿 | 自动保存、编辑、删除 | T29 | 1.5 |
| T31 | M5 | 回复提交与对账 | reply/create、ReplyId/ReplyToReplyId、confirm、verify | T30, T23 | 2.5 |
| T32 | M6 | 综合/视频搜索 | 参数、分页 search_id+cursor、结果分组 | T10 | 2 |
| T33 | M6 | 图文/用户搜索 | content_type=2、filter 原样、字段缺失处理 | T32 | 1.5 |
| T34 | M6 | 搜索沉淀与导出 | 去重、标注、CSV/JSON | T32 | 1.5 |
| T35 | M7 | 历史四类 | 单位标注、分页、隐私确认 | T10 | 2 |
| T36 | M8 | 分身现状面板 | biz list/profile/voice/high-code 聚合 | T10 | 2 |
| T37 | M8 | 创建与协议 | 判重、异步人设、AGREEMENT_REQUIRED、复查 | T36, T23 | 3 |
| T38 | M8 | 人设编辑 | 展示/更新/审核拒绝处理 | T37 | 1 |
| T39 | M8 | 音色 | config/create/query/preview、tos_object_key 匹配 | T37 | 2 |
| T40 | M8 | 场景管理 | 开通/关闭/热切换、前后置校验 | T37 | 2.5 |
| T41 | M9 | 代码包获取 | get、下载、解压预览、链接过期 | T10 | 1.5 |
| T42 | M9 | ZIP 校验与上传 | 大小/结构/敏感文件/穿越校验、upload | T41 | 2 |
| T43 | M9 | 发布与部署状态 | publish start/status、Version 匹配、轮询 | T42 | 2 |
| T44 | M11 | CLI 更新 | check/update、Windows 分支、升级锁 | T08 | 1 |
| T45 | M11 | 数据管理 | 保留期、导出、删除工作区 | T04 | 2 |
| T46 | M11 | 诊断包 | 环境摘要、日志打包、脱敏校验 | T05 | 1 |
| T47 | 质量 | 无障碍 | 键盘、焦点、aria、对比度 | 各页面 | 2 |
| T48 | 质量 | 性能 | 启动、列表虚拟化、IPC 埋点 | T16, T17 | 2 |
| T49 | 发布 | 打包签名 | dmg/nsis、公证、自动更新 | 全部 P0 | 3 |
| T50 | 质量 | E2E 套件 | 登录/发布/超时对账/评论/分身协议 | T12–T43 | 4 |

**合计**：约 93 人日（不含等待权限与真实账号联调）。2 人并行约 9–10 周；3 人并行约 6–7 周（需按依赖切分）。

### I.2 首批 10 个 Issue（建议顺序）

1. T01 仓库脚手架
2. T02 Electron 安全基线
3. T03 IPC 契约
4. T04 数据库与迁移
5. T07 CLI 发现
6. T09 CLI 网关
7. T10 输出解析与错误映射
8. T11 fake-cli
9. T12 扫码登录
10. T26 任务引擎

> 前 8 项完成前不要开始任何业务页面；否则会在错误的抽象上返工。

### I.3 里程碑检查点

| 检查点 | 必须演示 | 通过标准 |
| --- | --- | --- |
| CP1（T01–T11） | 用 fake-cli 跑通一次查询、一次超时、一次非 JSON | 错误可解释、日志已脱敏 |
| CP2（T12–T18） | 真实账号登录 + 作品列表 + 文本 | 二维码流程正确、ID 无精度丢失 |
| CP3（T19–T28） | 真实发布一条测试视频 + 超时对账 | 零重复上传、确认单可追溯 |
| CP4（T29–T35） | 评论回复 + 搜索/历史 | 回复目标正确、单位无误 |
| CP5（T36–T43） | 分身创建/场景/部署演练 | 判重、协议、部署状态全部正确 |
| CP6（T44–T50） | 三平台安装包 + 全量 E2E | 验收清单全绿 |

---

## 附录 J · 来源

1. 抖音开放 CLI 安装指南（官方）：`https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/douyin-open-cli-installation-guide.md`
2. `douyin-open-cli` 1.0.1 发行包内 Skill：`skills/douyin-open-cli/SKILL.md`
3. Skill 参考：`references/auth.md`、`references/cli.md`、`references/video/read.md`、`references/video/publish.md`、`references/search.md`、`references/comment.md`、`references/user.md`、`references/history.md`、`references/avatar.md`
4. 本机实测（2026-12-04）：`douyin-open-cli --version`、`--help`、`auth status`、`video list --dry-run`、非法参数退出码。
5. 版本接口：`https://open.douyin.com/api/douyin/v1/cli/version/`（实测返回 `latest_version: 1.0.1`）。

> 本文档中标注 `[待确认]` 的内容，开发时必须以当时安装版本的 `--help` 与真实响应为准；发现与本文不一致时，先更新本文档与测试夹具，再改代码。

<!-- END -->

