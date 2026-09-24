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

候选版本将 `WECHAT_MINIPROGRAM_STATE` 设为 `trial`，订阅消息跳转体验版；正式发布后才改为 `formal`。当前模板字段为 `thing1`、`thing4`、`thing15`、`time23`、`phrase9`，更换模板时需要同步核对服务端映射。登录使用 wx.login 换取 openid 建立账号，不申请或保存手机号。

### 从本地镜像离线部署

服务器无法访问镜像仓库时，先在本地构建与验证 amd64 镜像，再将代码包及镜像包上传至服务器。代码包不能包含 `.env`、`.env.production`、文档或数据库文件。

```bash
docker build --platform linux/amd64 --target runtime -t mifeng-api:prod .
docker save mifeng-api:prod | gzip > mifeng-api.tar.gz
# 在服务器导入镜像后执行：
docker load -i mifeng-api.tar.gz
docker compose --env-file .env.production -f compose.production.yaml -f compose.offline.yaml up -d --no-build --pull never
```

离线模式复用已验证包含 Prisma CLI 的运行镜像执行迁移。生产库只运行迁移，禁止执行 `db:seed`。容器日志限制为每个文件 10 MB、最多 3 个文件。

### 数据库备份

服务器部署路径为 `/opt/mifeng`。将 `deploy/mifeng-backup.service` 和 `deploy/mifeng-backup.timer` 安装到 `/etc/systemd/system/`，启用定时器后每日北京时间 03:15 左右保存备份到 `/opt/mifeng/backups`。可手动运行 `sudo /opt/mifeng/deploy/backup.sh`；脚本使用 PostgreSQL 自定义归档格式，并验证归档可读取。

备份保存在同一台服务器，不能替代异地备份。目前不自动清理旧备份，需根据最终数据保存政策制定保留期限，并监控磁盘空间。恢复测试应使用单独临时数据库，不能覆盖生产库。
