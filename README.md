# 蜜蜂智囊团

微信原生小程序与本地 Node.js/Express 后端，使用 Prisma 和 PostgreSQL 保存家庭成员、育儿记录、计时、统计及提醒数据。

## 本地运行

环境要求：Node.js 24、Docker Desktop 和微信开发者工具。

```bash
npm ci
cp .env.example .env
# 为 SESSION_SECRET 填入至少 32 个字符的本地随机值
docker compose up -d postgres postgres-test
npm run db:migrate
npm run db:seed
npm run dev
```

在微信开发者工具中打开 `Frontend/`。本地后端默认使用 `.env` 中的配置。

## 常用命令

```bash
npm run typecheck   # 类型检查
npm run build       # 构建前后端
npm test            # 后端测试
npm run check       # 类型、源码边界和格式检查
```

数据库端口：开发库 `54329`，测试库 `54330`。实际密钥和本地环境文件不会提交到仓库。
