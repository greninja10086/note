# 云笺 · 私人云端笔记

本项目使用一个统一的访问密码，不需要注册账号。笔记保存在 VPS 的 SQLite 数据库中，登录后的设备会自动保存；其他设备每 5 秒拉取更新。

## VPS 部署

需要 Node.js 20 或更高版本。先将仓库克隆到 VPS，然后：

```bash
cp .env.example .env
openssl rand -base64 48
```

编辑 `.env`：

- `NOTE_ACCESS_PASSWORD`：设置一个强度足够的独立访问口令（至少 12 个字符）。所有设备共用此口令。
- `SESSION_SECRET`：填入刚才 `openssl` 生成的随机值，至少 32 个字符。
- `PORT`：默认 3000；不与现有网站的 80 端口冲突。
- `DATABASE_PATH`：默认 `./data/notes.sqlite`。请把 `data` 目录纳入 VPS 备份。

安装依赖、构建并运行：

```bash
npm install
npm run build
npm start
```

服务只监听 `127.0.0.1:3000`。保留现有网站的 80/443 配置，在 Nginx 为新子域名新增一个虚拟主机，将请求反向代理到 `http://127.0.0.1:3000`。然后为子域名启用 HTTPS；生产环境的登录 Cookie 会设置为 `Secure`，请不要通过 HTTP 公开访问。

若希望服务在 VPS 重启后自动启动，建议用 systemd 或 PM2 管理进程。更新代码后重新运行 `npm install && npm run build`，再重启服务。

## 本地开发

复制 `.env.example` 为 `.env` 并填好两个密钥后执行 `npm run dev`。Vite 开发服务器会将 `/api` 请求代理到本地 Node 服务。

## 数据迁移与安全

首次在云端登录时，如果服务器数据库为空，程序会尝试把当前浏览器旧版网页的 `localStorage` 笔记导入数据库。请在切换前保留旧网页或导出重要笔记。

统一密码可以用于你自己设备之间共享笔记，但所有知道密码的人都能查看、编辑和删除全部笔记；访问密码不是每人独立账号。密码验证、会话和笔记 API 在 VPS 后端执行，不再把密码写进前端代码。请使用 HTTPS、设置强密码并定期备份 SQLite 数据库。