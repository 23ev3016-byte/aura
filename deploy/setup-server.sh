#!/usr/bin/env bash
# ☁️ Naye Ubuntu 24.04 server par Aura lagao (ek baar; dobara chalana bhi theek hai).
#   sudo bash setup-server.sh aura.example.com
# Baad mein laptop se: deploy/push.ps1 (code, frontend). .env aur data alag se, sirf SSH se.
set -euo pipefail
DOMAIN="${1:?domain do, jaise aura.example.com}"
APP=/opt/aura
export DEBIAN_FRONTEND=noninteractive

# 1) 2 GB swap: 2 GB RAM kam na pade
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/99-aura.conf && sysctl -q -p /etc/sysctl.d/99-aura.conf

# 2) Programs. caddy = HTTPS certificate khud leta aur badalta hai
apt-get update -q
apt-get install -y -q python3-venv git caddy unattended-upgrades

# 3) Code + alag user (Aura ko server ka malik nahi banna)
id aura >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin aura
[ -d "$APP/.git" ] || git clone -q https://github.com/23ev3016-byte/aura.git "$APP"
mkdir -p "$APP/backend/data" "$APP/frontend/dist"

# 4) Python packages. openwakeword Linux par tflite maangta hai jo Python 3.12 ke liye nahi bani; hum ONNX hi chalate hain
[ -d "$APP/backend/.venv" ] || python3 -m venv "$APP/backend/.venv"
PIP="$APP/backend/.venv/bin/pip"
"$PIP" install -q --upgrade pip
grep -v '^openwakeword' "$APP/backend/requirements.txt" > /tmp/aura-req.txt
"$PIP" install -q -r /tmp/aura-req.txt tqdm requests
"$PIP" install -q --no-deps "$(grep '^openwakeword' "$APP/backend/requirements.txt" | cut -d' ' -f1)"

# 5) Hamesha chalu: crash ya restart par khud uthe
cat > /etc/systemd/system/aura.service <<UNIT
[Unit]
Description=Aura backend
After=network-online.target
Wants=network-online.target

[Service]
User=aura
WorkingDirectory=$APP/backend
Environment=PYTHONUTF8=1 LOCAL_STT=0
ExecStart=$APP/backend/.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000
Restart=always
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$APP/backend/data

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:8000
}
CADDY
chown -R aura:aura "$APP/backend/data"
systemctl daemon-reload
systemctl enable -q aura caddy
systemctl restart caddy
echo "SETUP DONE"
