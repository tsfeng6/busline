#!/usr/bin/env bash
set -euo pipefail
umask 077

root=/srv/busline-local-accounts
tag=self-hosted/v0.8.6
[[ $EUID == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
command -v docker >/dev/null
docker compose version >/dev/null
install -d -m 700 "$root"

if [[ ! -f "$root/docker-compose.yml" ]]; then
  staging=$(mktemp -d "$root/upstream.XXXXXX")
  trap 'rm -rf "$staging"' EXIT
  git -C "$staging" init -q
  git -C "$staging" remote add origin https://github.com/supabase/supabase.git
  git -C "$staging" sparse-checkout set docker
  git -C "$staging" fetch --depth 1 --filter=blob:none origin "refs/tags/$tag"
  git -C "$staging" checkout --quiet FETCH_HEAD
  cp -a "$staging/docker/." "$root/"
fi

cd "$root"
# Bind-mounted upstream configuration must be readable by container processes.
chmod a+r volumes/db/*.sql volumes/api/envoy/*
if [[ ! -f .env ]]; then
python3 - <<'PY'
from pathlib import Path
import base64, hashlib, hmac, json, secrets, time

def token(role, secret):
    def encode(value):
        return base64.urlsafe_b64encode(json.dumps(value, separators=(',', ':')).encode()).rstrip(b'=')
    now = int(time.time())
    payload = encode({'alg': 'HS256', 'typ': 'JWT'}) + b'.' + encode(
        {'role': role, 'iss': 'supabase', 'iat': now, 'exp': now + 157680000})
    return (payload + b'.' + base64.urlsafe_b64encode(
        hmac.digest(secret.encode(), payload, hashlib.sha256)).rstrip(b'=')).decode()

secret = secrets.token_hex(48)
origin = 'https://busline.cc'
overrides = {
    'POSTGRES_PASSWORD': secrets.token_hex(32),
    'JWT_SECRET': secret,
    'ANON_KEY': token('anon', secret),
    'SERVICE_ROLE_KEY': token('service_role', secret),
    'DASHBOARD_PASSWORD': secrets.token_hex(32),
    'SITE_URL': origin,
    'SUPABASE_PUBLIC_URL': origin + '/account-gateway',
    'API_EXTERNAL_URL': origin + '/account-gateway',
    'ADDITIONAL_REDIRECT_URLS': origin + '/?wechat=logged-in',
    'PGRST_DB_SCHEMAS': 'public',
    'ENABLE_PHONE_SIGNUP': 'false',
    'ENABLE_ANONYMOUS_USERS': 'false',
    'SMTP_HOST': '127.0.0.1',
    'SMTP_PORT': '2525',
    'SMTP_USER': '',
    'SMTP_PASS': '',
}
lines = [line for line in Path('.env.example').read_text().splitlines()
         if line.partition('=')[0] not in overrides]
lines += [f'{key}={value}' for key, value in overrides.items()]
Path('.env').write_text('\n'.join(lines) + '\n')
PY
fi

cat > busline.compose.yml <<'YAML'
services:
  api-gw:
    ports: !override
      - 127.0.0.1:8790:8000/tcp
    mem_limit: 150m
  db:
    mem_limit: 470m
    command:
      - postgres
      - -c
      - config_file=/etc/postgresql/postgresql.conf
      - -c
      - shared_buffers=64MB
      - -c
      - work_mem=2MB
      - -c
      - max_connections=35
  auth:
    mem_limit: 180m
    environment:
      GOTRUE_DB_MAX_POOL_SIZE: "4"
      GOTRUE_DB_MAX_IDLE_POOL_SIZE: "2"
  rest:
    mem_limit: 120m
    environment:
      PGRST_DB_POOL: "4"
  storage:
    mem_limit: 260m
    depends_on: !override
      db:
        condition: service_healthy
    environment:
      ENABLE_IMAGE_TRANSFORMATION: "false"
      DATABASE_MAX_CONNECTIONS: "4"
YAML
docker compose --progress quiet --project-name busline-accounts -f docker-compose.yml -f busline.compose.yml \
  up -d --wait --wait-timeout 120 db auth rest storage api-gw
python3 - <<'PYTHON'
from pathlib import Path
from urllib.request import Request, urlopen
key = next(line.split('=', 1)[1] for line in Path('.env').read_text().splitlines() if line.startswith('ANON_KEY='))
with urlopen(Request('http://127.0.0.1:8790/auth/v1/health', headers={'apikey': key}), timeout=5) as response:
    if response.status != 200:
        raise SystemExit('Local Auth health check failed.')
PYTHON
echo 'Local auth stack is running; hosted production is unchanged.'
