# FocusOS

专注个人目标与任务管理的生产力工作台，基于 Next.js、TypeScript、Prisma 和 SQLite。

## 本地启动

推荐 Node.js 20+。

```bash
npm install
cp .env.example .env
npm run db:push
npm run dev
```

打开 http://localhost:3000。Windows PowerShell 可使用 `Copy-Item .env.example .env`。

## 已实现

- 响应式工作台，显示任务总数、未完成数量与完成率
- 创建、编辑、完成、重新开启和删除任务
- 任务优先级、按完成状态筛选
- SQLite 持久化存储
- 项目、目标、习惯、专注记录的数据模型
- GitHub Actions 持续集成工作流

## 本地检查

```bash
npm run typecheck
npm run build
```

## 安全说明

当前是个人本地开发版本，尚无身份认证和访问控制。**不得将服务直接暴露到公网或不可信网络**。在添加单用户认证、安全检查以及部署配置后，才适合部署至服务器。

## 开发计划

1. 单用户登录与 API 访问保护
2. 项目、目标、任务关联及完整操作页面
3. 日历、习惯追踪、图表分析
4. Docker Compose、备份恢复和自动化测试

