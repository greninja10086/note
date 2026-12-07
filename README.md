# 云笺 · 云端笔记

一个简洁的中文云端笔记应用，使用邮箱和密码登录，笔记存储在 Supabase Postgres 中。已配置 Row Level Security（RLS）：每个账号只能读取、创建、修改和删除自己的笔记。

## 功能

- 邮箱注册、登录和退出
- 云端笔记的创建、编辑、保存和删除
- 按标题与内容搜索
- 响应式布局
- 数据库 RLS 按用户隔离笔记

## 启动前配置

1. 创建一个 [Supabase](https://supabase.com/) 项目。
2. 打开 Supabase 项目的 **SQL Editor**，运行 [`supabase/schema.sql`](supabase/schema.sql)。这会创建笔记表和用户隔离策略。
3. 在项目设置中找到 Project URL 和 anon/public key。复制环境变量模板：

   ```bash
   cp .env.example .env.local
   ```

   在 `.env.local` 中填入对应值：

   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
   ```

4. 安装依赖并启动：

   ```bash
   npm install
   npm run dev
   ```

## 注册与访问控制

首次打开应用后创建账号。之后用该邮箱和密码登录；Supabase Auth 负责验证身份，数据库 RLS 保证用户只能访问自己的笔记。若启用了邮箱验证，请先完成邮件验证再登录。

如果你只想让自己注册，请在 Supabase **Authentication → Settings** 中关闭公开注册，之后由管理员在 Supabase 中创建用户。不要把 Supabase `service_role` key 放进浏览器代码、环境变量前缀 `VITE_` 下或公开仓库。

> 当前实现为服务端托管的云端数据，并通过 RLS 做账号级访问控制；它不是端到端加密，Supabase 项目管理员仍有权访问数据库内容。请勿存放高敏感信息。
