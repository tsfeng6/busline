#!/usr/bin/env python3
import hashlib
import json
import re
import secrets
import sqlite3
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from http.cookies import SimpleCookie
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_env(path):
    return dict(line.split("=", 1) for line in Path(path).read_text().splitlines()
                if "=" in line and not line.lstrip().startswith("#"))


def request(origin, path, key="", method="GET", body=None, token=None, headers=None, expected=200):
    options = {**(headers or {})}
    if key:
        options.update(apikey=key, Authorization="Bearer " + (token or key))
    if isinstance(body, dict):
        body = json.dumps(body).encode()
        options["Content-Type"] = "application/json"
    try:
        result = build_opener(NoRedirect()).open(Request(origin + path, data=body,
                                                         headers=options, method=method), timeout=15)
    except HTTPError as error:
        if error.code not in (expected if isinstance(expected, tuple) else (expected,)):
            raise RuntimeError(f"{method} {path.split('?')[0].rsplit('/', 1)[-1]} returned HTTP {error.code}") from None
        result = error
    with result as response:
        wanted = expected if isinstance(expected, tuple) else (expected,)
        if response.status not in wanted:
            raise RuntimeError(f"Unexpected HTTP status {response.status}")
        return response.headers, response.read(12 * 1024 * 1024)


def json_request(*args, **kwargs):
    return json.loads(request(*args, **kwargs)[1])


def sql(query):
    return subprocess.check_output(
        ["docker", "exec", "supabase-db", "psql", "-X", "-U", "supabase_admin", "-d",
         "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-c", query], text=True).splitlines()


def compare_and_copy(managed_env, local_env):
    hosted = managed_env["SUPABASE_URL"].rstrip("/")
    if not re.fullmatch(r"https://[a-z0-9]{20}\.supabase\.co", hosted):
        raise RuntimeError("Expected a managed Supabase project URL")
    hosted_key = managed_env["SUPABASE_SECRET_KEY"].strip('"')
    role = local_env["SERVICE_ROLE_KEY"]
    # Compare durable public records and the account directory. In-flight game
    # sessions and previous Auth access tokens are deliberately not migrated.
    for table in ("game_profiles", "wechat_bindings", "game_leaderboard_entries",
                  "game_contest_entries", "game_contest_suspensions", "game_leaderboards",
                  "game_runs", "ranked_game_state"):
        path = f"/rest/v1/{table}?select=*&limit=1000"
        source = json_request(hosted, path, hosted_key)
        target = json_request(LOCAL, path, role)
        canonical = lambda rows: sorted(json.dumps(row, sort_keys=True) for row in rows)
        if len(source) >= 1000 or canonical(source) != canonical(target):
            raise RuntimeError(f"Snapshot differs from hosted {table}")
        print(f"{table}: {len(source)} verified")
    path = "/auth/v1/admin/users?per_page=1000"
    def directory(origin, key):
        users = json_request(origin, path, key)["users"]
        fields = ("email", "phone", "user_metadata", "app_metadata",
                  "email_confirmed_at", "phone_confirmed_at", "banned_until")
        if len(users) >= 1000:
            raise RuntimeError("Account directory requires pagination")
        return {row["id"]: ([row.get(field) for field in fields], row) for row in users}

    source, target = directory(hosted, hosted_key), directory(LOCAL, role)
    if set(source) != set(target):
        raise RuntimeError(f"Account IDs differ (hosted {len(source)}, Tokyo {len(target)})")
    recent_sign_ins = 0
    for key in source:
        source_fields, remote_user = source[key]
        target_fields, local_user = target[key]
        if source_fields != target_fields:
            raise RuntimeError("Account profile, confirmed contacts, or flags changed")
        if remote_user["updated_at"] == local_user["updated_at"]:
            continue
        parse_time = datetime.fromisoformat
        signed_in = remote_user.get("last_sign_in_at")
        if not signed_in or signed_in == local_user.get("last_sign_in_at") or not (
            0 <= (parse_time(remote_user["updated_at"]) - parse_time(signed_in)).total_seconds() <= 1
            and parse_time(signed_in) > parse_time(local_user["updated_at"])
        ):
            raise RuntimeError("An account changed after the snapshot")
        recent_sign_ins += 1
    print(f"Account directory verified ({recent_sign_ins} newer sign-ins)")
    objects = json_request(hosted, "/storage/v1/object/list/game-avatars", hosted_key, "POST",
                           {"limit": 1000, "offset": 0, "prefix": ""})
    if len(objects) >= 1000:
        raise RuntimeError("Avatar directory requires pagination")
    paths = set(sql("SELECT DISTINCT avatar_path FROM public.game_profiles WHERE avatar_path IS NOT NULL"))
    for folder in objects:
        name = folder["name"]
        if not re.fullmatch(r"[a-f0-9-]{36}", name):
            raise RuntimeError("Unexpected avatar storage directory")
        children = json_request(hosted, "/storage/v1/object/list/game-avatars", hosted_key, "POST",
                                {"limit": 1000, "offset": 0, "prefix": name})
        paths.update(f"{name}/{child['name']}" for child in children)
    for path in sorted(paths):
        if not re.fullmatch(r"[a-f0-9-]{36}/avatar\.(webp|jpeg)", path):
            raise RuntimeError("Unexpected avatar object name")
        resource = "/storage/v1/object/game-avatars/" + path
        _, original = request(hosted, resource, hosted_key)
        kind = "image/" + path.rsplit(".", 1)[1]
        if not original or len(original) > 180 * 1024:
            raise RuntimeError("Unexpected avatar size")
        request(LOCAL, resource, role, "POST", original,
                headers={"Content-Type": kind, "x-upsert": "true"}, expected=(200, 201))
        _, copied = request(LOCAL, "/storage/v1/object/public/game-avatars/" + path, local_env["ANON_KEY"])
        if copied != original:
            raise RuntimeError("Copied avatar differs")
    print(f"Avatar files: {len(paths)} verified")


def smoke(local_env, gateway, editor=None):
    role, anon = local_env["SERVICE_ROLE_KEY"], local_env["ANON_KEY"]
    account = "migration_" + secrets.token_hex(6)
    email = "acct-" + hashlib.sha256(account.encode()).hexdigest()[:32] + "@login.busline.invalid"
    password = secrets.token_urlsafe(32)
    user = json_request(LOCAL, "/auth/v1/admin/users", role, "POST",
                        {"email": email, "password": password, "email_confirm": True,
                         "user_metadata": {"display_name": "迁移校验"}}, expected=(200, 201))
    try:
        headers, body = request(gateway, "/game-auth/password-login", method="POST",
                                body={"accountName": account, "password": password})
        if json.loads(body).get("account", {}).get("id") != user["id"]:
            raise RuntimeError("Gateway did not sign in the expected account")
        cookie = SimpleCookie(headers["Set-Cookie"])
        token = cookie["busline_game_session"].value
        profile = json_request(LOCAL, "/rest/v1/rpc/current_game_profile", anon, "POST", {}, token)
        if not profile:
            raise RuntimeError("Profile RPC returned no profile")
        link = json_request(LOCAL, "/auth/v1/admin/generate_link", role, "POST",
                            {"type": "magiclink", "email": email, "redirect_to": "https://busline.cc/?wechat=logged-in"})
        action = urlsplit(link["action_link"])
        if action.netloc != "busline.cc" or not action.path.endswith("/auth/v1/verify"):
            raise RuntimeError("Unexpected magic link destination")
        headers, _ = request(gateway, "/auth/v1/verify?" + action.query, expected=303)
        redirect = urlsplit(headers["Location"])
        if redirect.hostname != "busline.cc" or "access_token=" not in redirect.fragment:
            raise RuntimeError("WeChat post-login redirect failed")
        if not json_request(gateway, "/game-auth/me", anon, token=token).get("account"):
            raise RuntimeError("Gateway did not return an account")
        if editor:
            me = json_request(editor, "/route-editor/me", headers={"Cookie": "busline_game_session=" + token})
            if me.get("id") != user["id"]:
                raise RuntimeError("Route editor did not recognize the session")
        print("Password login, profile, and WeChat sign-in redirect verified")
    finally:
        try:
            if editor:
                with sqlite3.connect("file:/srv/busline-data/route-edits.sqlite?mode=rw", uri=True) as db:
                    db.execute("PRAGMA foreign_keys=ON")
                    db.execute("DELETE FROM edit_users WHERE id=? AND admin=0 AND suspended=0", (user["id"],))
        finally:
            request(LOCAL, "/auth/v1/admin/users/" + user["id"], role, "DELETE", expected=(200, 204))


LOCAL = "http://127.0.0.1:8790"
if __name__ == "__main__":
    local = read_env("/srv/busline-local-accounts/.env")
    if sys.argv[1] == "compare":
        compare_and_copy(read_env(sys.argv[2]), local)
    elif sys.argv[1] == "smoke":
        smoke(local, sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        sys.exit("Expected compare or smoke")
