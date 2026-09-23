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

## Ubuntu 24.04 云端候选版

生产候选版使用 Docker Compose 管理 PostgreSQL、API 和 Caddy HTTPS。服务器上仅创建 `.env.production`，不要把真实密钥写入仓库：

```bash
cp .env.production.example .env.production
# 填写数据库密码、SESSION_SECRET、微信 AppSecret 和订阅模板 ID
docker compose --env-file .env.production -f compose.production.yaml build
docker compose --env-file .env.production -f compose.production.yaml up -d
curl -fsS https://bttlove.cn/health
```

DNS 应将 `bttlove.cn` 指向服务器公网 IP，Caddy 会自动申请 HTTPS 证书。微信后台需要将 `https://bttlove.cn` 配置为 request 合法域名；上传小程序前，在 `Frontend/services/config.ts` 填入微信订阅消息模板 ID、运营主体、联系方式和数据保存期限，并执行 `npm run build` 生成微信开发者工具所需文件。真实 AppSecret、数据库密码和会话密钥只在服务器 `.env.production` 中填写。
