#!/usr/bin/env bash
set -euo pipefail
umask 077

gateway=/etc/busline-gateway.env
next=$(mktemp /etc/.busline-gateway.env.XXXXXX)
trap 'rm -f "$next"' EXIT

read -rsp '新的 Supabase Secret key: ' supabase_secret
printf '\n'
read -rsp '微信公众平台当前回调 Token: ' wechat_token
printf '\n'
read -rp '微信 AppID（可留空）: ' wechat_app_id
read -rsp '微信 AppSecret（可留空）: ' wechat_app_secret
printf '\n'
read -rsp '旧版管理员密钥（可留空）: ' legacy_admin_password
printf '\n'

if [[ ! "$supabase_secret" =~ ^sb_secret_[A-Za-z0-9_-]+$ ]] ||
   [[ ! "$wechat_token" =~ ^[A-Za-z0-9]{16,32}$ ]]; then
  printf '%s\n' 'Supabase Secret key 或微信回调 Token 格式不正确。' >&2
  exit 1
fi

write_value() {
  local name=$1 value=$2
  value=${value//\\/\\\\}
  value=${value//\"/\\\"}
  printf '%s="%s"\n' "$name" "$value"
}

sed -E '/^(SUPABASE_SECRET_KEY|WECHAT_CALLBACK_TOKEN|WECHAT_APP_ID|WECHAT_APP_SECRET|ADMIN_PASSWORD|ADMIN_SESSION_SECRET)=/d' "$gateway" > "$next"
{
  write_value SUPABASE_SECRET_KEY "$supabase_secret"
  write_value WECHAT_CALLBACK_TOKEN "$wechat_token"
  write_value WECHAT_APP_ID "$wechat_app_id"
  write_value WECHAT_APP_SECRET "$wechat_app_secret"
  write_value ADMIN_PASSWORD "$legacy_admin_password"
  write_value ADMIN_SESSION_SECRET "$(openssl rand -hex 32)"
} >> "$next"
mv -T "$next" "$gateway"
systemctl restart busline-gateway
printf '%s\n' '东京测试网关已加载配置。'
