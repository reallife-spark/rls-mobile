# Phone daemon proxy

The rls-ui daemon is deliberately loopback-only (`127.0.0.1:8787`) and refuses
non-loopback origins. The phone reaches it through a phone-only nginx listener
on the WireGuard address; the listener rewrites `Host`/`Origin` to loopback so
the daemon’s CORS and WebSocket checks pass, while the `allow` list keeps the
port off the LAN.

Config on `raxxar` (`/etc/nginx/conf.d/rls-daemon-phone.conf`, mode 644):

```nginx
server {
    listen 10.66.0.4:8788;
    server_name _;

    allow 10.66.0.5;
    allow 10.66.0.4;
    deny all;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host 127.0.0.1:8787;
        proxy_set_header Origin http://127.0.0.1:8787;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

`$connection_upgrade` is the map defined by `opencode-phone.conf`; both files
are in the nginx `http` context.

## Verification

From `raxxar`:

```bash
curl -sS -H 'Origin: http://127.0.0.1:8787' http://10.66.0.4:8788/health
curl -sS -H 'Origin: http://127.0.0.1:8787' http://10.66.0.4:8788/api/repos
```

Expected: `files`, `graph`, `pty`, `opencode`, `office`, `telemetry` in
`capabilities`, and the four repos (`home`, `rls-ui`, `rls-mobile`,
`gitea-forge-tools`).

The app uses the Settings daemon URL when set; when it is blank it derives
`http://<active-openCode-host>:8788`. On the S24 the active connection is
`http://10.66.0.4:4097` (the phone proxy also serves 4098), so Files, Graph and
Studio use `http://10.66.0.4:8788` automatically.

## OpenCode phone proxy and boot order

`/etc/nginx/conf.d/opencode-phone.conf` listens on `10.66.0.4:4097` and
`:4098`, proxies to the durable `rls-opencode.service` on `127.0.0.1:4096`, and
injects `Authorization: Basic opencode:<password>` from
`~/.config/opencode/server-auth.env`. If that password rotates, regenerate the
header; a stale header leaves the app in a reconnect loop even though the port
is reachable. The API itself lives under `/api/*`.

All phone listeners bind the WireGuard address, so nginx must start after
`wg-quick@wg0`. Without ordering it fails at boot with
`bind() ... Cannot assign requested address` and stays down. Drop-in on
`raxxar` (`/etc/systemd/system/nginx.service.d/wg-after.conf`):

```ini
[Unit]
After=wg-quick@wg0.service
Wants=wg-quick@wg0.service
```

Then `systemctl daemon-reload` and `systemctl restart nginx`.

## Service data-dir parity

`rls-opencode.service` must mirror the interactive vault environment. A user
systemd unit does not source `~/.bashrc`, so without explicit variables it
serves `/home/raxxar/.local/share/opencode` — a small legacy store whose
sessions all point at `/tmp/commander-work`. The TUI uses the vault store, so
the app appears to have a different (and stale) session library even though the
connection is healthy.

Drop-in on `raxxar`
(`~/.config/systemd/user/rls-opencode.service.d/data-dir.conf`):

```ini
[Service]
WorkingDirectory=/mnt/knowledge/home
Environment=XDG_CONFIG_HOME=/mnt/knowledge/.config
Environment=XDG_DATA_HOME=/mnt/knowledge/.local/share
Environment=XDG_CACHE_HOME=/mnt/knowledge/.cache
Environment=OPENCODE_DATA_DIR=/mnt/knowledge/.local/share/opencode
```

Then `systemctl --user daemon-reload` and
`systemctl --user restart rls-opencode.service`. Verify
`curl http://10.66.0.4:4098/api/location` returns
`"directory":"/mnt/knowledge/home"` and `/api/session?limit=500` returns the
current vault session count. Keep `WorkingDirectory` on the default vault so
directory-less creates from the phone land in `home` rather than
`/home/raxxar`.

## Boundary

This is a trusted WireGuard-network exposure, not a public service. The daemon
still has no application auth; the nginx `allow 10.66.0.5` is the boundary. Do
not move this listener to a public interface without a separate auth decision.
