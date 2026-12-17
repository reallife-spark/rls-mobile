# VM noVNC and Desktop Collabora surfaces

The mobile cockpit keeps the two non-Studio workspaces as real surfaces:

- **VM** attaches the daemon’s Docker desktop sandbox through its noVNC
  WebSocket (`/api/desktop/sandboxes`, `/ws/desktop/{id}`).
- **Desktop** embeds the local Collabora editor through the WOPI host
  (`/hosting/discovery`, `/manifest.json`, `/wopi/files/{id}`).

Both are phone-only behind the WireGuard nginx listeners on `raxxar`.

## VM desktop sandbox

The daemon needs a VNC image and an enabled desktop config. The local image is
built from a minimal Debian base with Xvfb, x11vnc, fluxbox and xterm:

```dockerfile
FROM debian:bookworm-slim
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      xvfb x11vnc fluxbox xterm dbus-x11 fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
ENV DISPLAY=:1
EXPOSE 5900
CMD ["sh", "-c", "Xvfb :1 -screen 0 1280x800x24 -nolisten tcp & sleep 1; fluxbox -display :1 & xterm -display :1 -maximized -fa 'DejaVu Sans Mono' -fs 12 & x11vnc -display :1 -forever -shared -nopw -rfbport 5900 -noxdamage & wait"]
```

The terminal is maximized so the 1280x800 desktop is actually used; without it
the xterm only covers about half the framebuffer width and reads as a small
window on the phone.

Build and install as `rls-ui/desktop:latest` from the Dockerfile above (the
Docker daemon needs host network for apt on this host):

```bash
mkdir -p /tmp/rls-desktop && cp Dockerfile /tmp/rls-desktop/
docker build --network host -t rls-ui/desktop:latest /tmp/rls-desktop
```

`/etc/rls-ui/desktop.json` (mode 644):

```json
{
  "enabled": true,
  "runtime": "docker",
  "image": "rls-ui/desktop:latest",
  "seatPool": ["desk-1"],
  "vncPortRange": [5900, 5999],
  "sharedRepoRoot": "/mnt/knowledge/home",
  "snapshotDir": "/mnt/knowledge/home/desktop-snapshots",
  "ui": { "placeholder": "Desktop sandbox offline", "modeLabel": "Visual mode", "noVncAssetPath": "./novnc/" }
}
```

`sudo systemctl restart rls-daemon`. The health endpoint then advertises
`desktop`; `GET /api/desktop/sandboxes` starts `rls-desktop-desk-1` and returns
`proxyUrl` such as `http://10.66.0.4:8788/ws/desktop/desk-1`.

The phone proxy must preserve the host and port so that `proxyUrl` is
phone-reachable:

```nginx
server {
    listen 10.66.0.4:8788;
    allow 10.66.0.5;
    allow 10.66.0.4;
    deny all;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host:$server_port;
        proxy_set_header Origin http://127.0.0.1:8787;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_buffering off;
        proxy_read_timeout 3600s;
    }
}
```

The VM header shows the daemon seat (`noVNC · desk-1`) and the driver reported
for that sandbox (`no driver`, `you are driving`, `AI driving`). The strip under
the header states the human-priority rule: raw VNC input always wins over an AI
driver. The mobile app never starts AI input itself; the driver field reflects
the daemon's last input attribution (for example a host-side visual session).

The app bundles noVNC 1.7.0 (MPL-2.0) as an offline ESM string in
`src/lib/cockpit/novnc-bundle.ts`; `VmLeaf` connects it to the sandbox
`proxyUrl` with `scaleViewport` on and `resizeSession` off, because x11vnc
refuses remote resolution changes (`Resize is administratively prohibited`).
The page is loaded with the sandbox origin as `baseUrl` so the WebSocket is not
opened from the opaque `about:blank` origin, and the canvas is forced to
`width:100%; height:auto` so the 1280x800 desktop fills the phone width.

## Desktop Collabora

The local Collabora/WOPI stack is the compose stack in
`rls-ui/deploy/office/`. The ignored `.env` must point the editor at the
phone-only listener and keep the internal WOPI alias for Collabora:

```bash
RLS_EDITOR_PUBLIC_URL=http://10.66.0.4:9983
RLS_WOPI_PUBLIC_URL=http://wopi:8092
RLS_COLLABORA_INTERNAL_URL=http://collabora:9980
```

Recreate the stack with `docker compose -f deploy/office/compose.yml up -d`.
The WOPI discovery now rewrites `urlsrc` to `10.66.0.4:9983`; the app builds the
editor URL with `WOPISrc=http://wopi:8092/wopi/files/<manifest id>` (Collabora
reaches the WOPI container by its Docker alias) and the existing `rls-local`
token. `DesktopLeaf` picks the first Word document from `/manifest.json`.

Nginx listeners:

- `10.66.0.4:9983` -> `127.0.0.1:9982` (Collabora), allow 10.66.0.5/10.66.0.4,
  WebSocket upgrade, `Host $host:$server_port`.
- `10.66.0.4:8094` -> `127.0.0.1:8092` (WOPI), allow 10.66.0.5/10.66.0.4 and
  the compose bridge `172.18.0.0/16` so Collabora can fetch WOPI from the host
  address if an internal alias is not used.

## Verification

```bash
curl -sS http://10.66.0.4:8788/health                     # includes desktop
curl -sS http://10.66.0.4:8788/api/desktop/sandboxes       # running sandbox + proxyUrl
curl -sS http://10.66.0.4:8094/manifest.json               # document ids
curl -sS http://10.66.0.4:9983/browser/.../cool.html       # editor shell
```

The S24 pass (build 0.4.27, arm64 release) rendered the VM xterm full-width
through noVNC and the Desktop Collabora editor with `welcome.docx`; both
`live` badges resolved from the phone-only listeners. The 1280x800 desktop is
letterboxed vertically on the portrait phone, which is expected.

## Boundary

Collabora/WOPI and noVNC are private-WireGuard surfaces, not public services.
The WOPI host has no authentication; the nginx `allow` lists and the loopback
VNC publish are the boundary. Collabora remains its own co-authoring service;
the Collabora editor is not placed inside the noVNC sandbox.

## Terminal PTY

`Terminal` is the fourth cockpit workspace. It checks `/health` for the `pty`
capability, resolves the session's deepest served repo root (then home, then the
first served repo), and opens `/ws/pty` through the same phone-only daemon
proxy. xterm.js 6.0.0 (MIT) is bundled offline in
`src/lib/cockpit/xterm-bundle.ts`, generated by `scripts/build-xterm.mjs`; the
app never imports xterm at runtime.

The first frame is `{"type":"start","cwd":...,"cols":...,"rows":...}`. Input is
base64 JSON `data`, resize is `{"type":"resize","cols":...,"rows":...}`. The
daemon returns base64 `data` (written through xterm's UTF-8 decoder), `cwd`,
`ready`, `exit` and `error`. A rejected cwd is impossible from the app because
it only sends a served root; the daemon re-validates anyway.
