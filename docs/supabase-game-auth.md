# 东京 Supabase 账号与巴士猜线

## 服务与部署

生产 Supabase 位于东京 `/srv/busline-local-accounts`，包括 Auth、PostgreSQL、PostgREST 和头像存储，通过 `http://127.0.0.1:8790` 供站内服务使用。东京账号网关 `busline-gateway.service` 监听 8472，线路编辑与审核服务 `busline-data.service` 监听 8471。浏览器从主站 `/account-gateway/` 访问账号及排行榜，公众号回调仍使用 `https://upload.busline.cc/wechat/callback`。

- 对现有生产环境，使用 [东京部署手册](../deploy/tokyo/README.md) 中的本地账号准备、备份和迁移流程。恢复已有数据库时先验证备份和头像文件，保留现行数据与密钥。
- 全新 Supabase 实例先应用 [账号 SQL](./supabase-game-auth.sql)，再应用 [竞赛 SQL](./supabase-ranked-game.sql)。已有环境按实际迁移状态应用缺失的 SQL。
- 两套东京服务使用 `BUSLINE_LOCAL_ACCOUNTS=true` 与 `SUPABASE_URL=http://127.0.0.1:8790`。`/etc/busline-gateway.env` 保存网关配置，包含 `SUPABASE_ANON_KEY` 和仅限服务端使用的 `SUPABASE_SECRET_KEY`，兼容 `SUPABASE_SERVICE_ROLE_KEY`。审核服务使用自己的环境文件及账号目录凭据。
- `deploy-tokyo.yml` 使用 `VITE_TOKYO_SAME_ORIGIN_ACCOUNT=true` 构建前端。Supabase 管理密钥、微信 AppSecret、会话签名密钥均保存在服务端。

## 微信公众号

在网关环境中设置 `WECHAT_CALLBACK_TOKEN`，并在微信公众平台配置相同 Token 和明文消息模式。微信公众号回调使用 `https://upload.busline.cc/wechat/callback`。`PUBLIC_APP_URL` 指向 `https://busline.cc`，`PUBLIC_GATEWAY_URL` 指向 `https://upload.busline.cc`。如需读取首次用户的微信昵称和头像，可设置 `WECHAT_APP_ID` 与 `WECHAT_APP_SECRET`。Supabase 的重定向白名单包含 `https://busline.cc/?wechat=logged-in`。

已注册用户发送「账户登录」可收到 5 分钟有效的 8 位验证码。首次用户可用 15 分钟有效的注册链接注册，再使用账号密码或微信验证码登录。浏览器使用安全的 HttpOnly 会话与刷新 Cookie。

## 验收

在测试环境用临时账号核对注册、密码或微信登录、刷新恢复会话、退出、头像和通知。进入 `/game/` 完成一局竞赛并核对对应榜单，再验证游客模拟。审核和后台权限另在 `/edit/` 与 `/admin` 检查。`npm run test:account-gateway` 覆盖网关协议、认证和计分等回归。
