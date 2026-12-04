# Agent Runtime

本地优先的 Agent 运行时。模型负责理解与决策，抖音 CLI 负责真实数据与写入，SQLite 负责状态、缓存与记忆。

## 调用链

```
Renderer (Agent / 创作中心 / 自动化)
  → Preload window.wb (白名单)
  → IPC (zod strict)
  → AgentRuntime
      ├─ ModelService → OpenAI Compatible / Anthropic / Gemini
      └─ ToolRegistry → CliGateway → douyin-open-cli
  → Repos (SQLite)
```

- `AgentRuntime.send()` 立即返回 `{ threadId, runId }`，任务在后台执行；增量内容、工具状态和完成事件通过 `wb:agent:event` 推送到渲染层。
- 单次任务最多 8 步工具调用；历史窗口 32 条消息；单条工具结果截断 12 KB。
- 取消使用 `AbortController`，同时中止模型流与 CLI 子进程。
- 应用重启时 `running` 的 Agent 任务标记为失败（“应用重启，任务中断”），不会伪装成功。

## 模型接入

| Provider | 协议 | 流式 | 工具调用 |
| --- | --- | --- | --- |
| OpenAI / DeepSeek / 通义 / 智谱 / 自定义 | `/chat/completions` SSE | 是 | 是 |
| Gemini | OpenAI 兼容端点 | 是 | 是 |
| Anthropic | `/v1/messages` SSE | 是 | 是 |

- API Key 使用 Electron `safeStorage` 加密后写入 `model_config.key_cipher`；界面只显示末四位。系统安全存储不可用时拒绝保存，不降级为明文。
- 每次运行记录 prompt / completion / total tokens（`agent_run`），会话页显示上次用量。
- 未配置模型时，账号、作品、评论、发布等不依赖模型的功能照常工作。

## 工具

只读工具直接执行：

- `get_account_overview`
- `list_videos` / `get_video_detail` / `analyze_performance`
- `list_comments`
- `search_douyin`
- `refresh_account_data`
- `list_content_items` / `list_memories`
- `list_skills` / `get_skill`

本地写入：

- `save_content_item`：创作中心选题、脚本、草稿、计划。
- `save_memory`：账号定位、受众、风格、运营规则。

外部写入：

- `prepare_comment_reply` 只生成确认单，必须由用户在界面确认后才调用 CLI；工具结果会明确标记 `requiresApproval`。
- 发布仍走现有「预览 → 确认单 → 上传 → 投稿 → 对账」链路，Agent 不直接绕过。

## 账号同步

`SyncService` 是唯一同步入口：

- 首次登录、切换账号、应用启动、主动刷新、发布后核对时触发。
- 单飞锁 + CLI 网关并发限制，避免重复调用。
- `data.ts` 等价的读取顺序：先读 SQLite 镜像，后台刷新；刷新失败保留缓存并展示错误。
- `video list` 返回 `AwemeList` 与 `ItemIds`；缺失条目通过 `video get` 补全。每条作品缓存标题、描述、封面、时间、点赞/评论/分享/收藏、分享链接。
- 评论同步只读取最近 3 条作品，受接口权限限制时静默跳过，不影响作品同步。

### 已知接口限制

真实 CLI 1.0.6 的 `video list` 在当前账号只返回最近 6 个作品 ID，而 `user profile` 的 `AwemeCount` 为 93。应用只展示接口实际返回的作品，不绕过平台权限；账号卡片同时显示远端作品总数，便于识别差异。

## 可插拔 Skills

内置技能在 `src/main/agent/skills.ts`。外部技能放入：

```
<userData>/skills/<name>.json
```

```json
{
  "id": "my-skill",
  "name": "我的技能",
  "description": "用于什么场景",
  "category": "创作",
  "instructions": "分步骤的执行说明"
}
```

启动时加载，ID 重复或格式错误会被忽略。Agent 通过 `list_skills` / `get_skill` 发现并遵循技能步骤。

## 记忆

`memory_item` 按 workspace + account 隔离，类型区分：

- `fact`：来自真实数据
- `user`：用户明确提供
- `inference`：AI 推断，带 confidence

Agent 系统提示词注入最近 20 条记忆；用户可以查看、编辑、删除或清空。

## 自动化

`automation_task` 支持：

- `sync`：确定性刷新，不消耗模型 token。
- `agent`：按指令创建 Agent 会话。
- 间隔 5 分钟–7 天；应用运行期间每 60 秒检查一次；支持立即执行、启停和删除。

## 验证

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
```

E2E 覆盖：真实登录态夹具、历史作品、多步骤工具调用、草稿持久化、重启恢复、发布/评论确认、超时对账、分身协议、自建分身部署。

## CLI 能力矩阵（1.0.6 实测）

| 命令 | 状态 | 用途 |
| --- | --- | --- |
| `auth status` | 可用 | 登录态、open_id、scope |
| `user profile` | 可用 | 昵称、头像、粉丝/关注/获赞/作品数 |
| `user follower-count` | 可用 | 粉丝数 |
| `video list` | 可用（仅最近 6 条） | 作品 ID、列表 |
| `video get` | 可用 | 单作品详情 |
| `video text` / `parse` | 可用 | 文案提取 |
| `video upload` / `upload-image` / `publish` | 已接入，写操作需确认 | 投稿 |
| `comment list` / `reply-list` / `create` / `reply` | 已接入；评论数据受账号权限影响 | 评论 |
| `search all/video/image-text/users` | 可用 | 选题与竞品研究 |
| `history *` | 已接入 | 观看/直播/评论/搜索历史 |
| `avatar *` / `high-code-avatar *` | 已接入 | 分身与自建 Agent |
| `self update` | 已接入 | 组件更新 |

未验证：真实发布、公开回复、真实扫码在当前自动化中未执行；仍以人工确认链路为准。

## 第三方自媒体插件说明

需求中提到的 DSH（DeepSeek Harness）自媒体插件已核实的公开项目：

| 项目 | 许可证 | 可借鉴能力 | 本轮处理 |
| --- | --- | --- | --- |
| [forgeturl/dsh-douyin-creator](https://github.com/forgeturl/dsh-douyin-creator) | MIT | 官方资料检索、证据分层、选题评估、脚本审查、数据诊断、周计划 | 借鉴「真实数据 / 合理推断 / 运营建议 / 账号结论」分层与 SKILL 职责划分，未复制代码或知识库 |
| [woniuniuniu/dsh-media-desk](https://github.com/woniuniuniu/dsh-media-desk) | MIT | 灵感墙、内容、排期、复盘、风格卡 | 借鉴创作中心的信息架构与「从复盘生成规则」，未复制代码或素材 |

实现采用自建可插拔 Skills 协议（内置 + `userData/skills/*.json`）。未引入上述项目的依赖、生图服务或第三方账号服务；后续如需集成，应在确认许可证、依赖与数据处理条款后按 manifest 接入。
