# OpenTikTok · 抖音工作台

抖音自媒体运营工作台。底座来自 [Kiranism/next-shadcn-dashboard-starter](https://github.com/Kiranism/next-shadcn-dashboard-starter)（MIT），已移除 Clerk / Sentry / 聊天演示 / 示例页。

## 技术栈

- Next.js 16（App Router）+ React 19 + TypeScript
- shadcn/ui（Base UI）+ Tailwind CSS v4
- TanStack Query + TanStack Table + nuqs
- dnd-kit 看板、Recharts 图表

## 启动

```bash
npm install
npm run dev      # http://localhost:3000
```

其他命令：

```bash
npm run typecheck
npm run lint
npm run build
```

## 目录

```text
src/
├── app/                  # 路由（dashboard、API）
├── components/           # 布局、表格、表单、UI 基础组件
├── config/               # 导航与信息配置
├── features/             # 按业务域组织的页面与数据层
└── lib/                  # 工具与数据访问
```

现有 `features/products`、`features/users` 是模板示例，后续会被选题库、作品库等业务模块替换。

## 约定

- 表格：服务端预取 → React Query 缓存 → nuqs URL 状态，参考 `src/app/dashboard/product`。
- 看板：`src/features/kanban`，可直接改造成内容生产流水线。
- 新增页面请同时登记 `src/config/nav-config.ts` 与 `src/config/infoconfig.ts`。

## 许可

基底 MIT，见 [LICENSE](./LICENSE)。
