# ☁️ Naya code server par bhejo:  powershell -ExecutionPolicy Bypass -File deploy\push.ps1
# Pehle git push karo (backend ka code GitHub se jaata hai). Frontend yahin banta hai aur SSH se jaata hai.
# .env aur data ko yeh script nahi chhooti.
param([string]$Server = "ubuntu@13.205.29.113", [string]$Key = "$env:USERPROFILE\.ssh\aura-key.pem", [switch]$NoBuild)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot
if (-not $NoBuild) {
    Push-Location "$root\frontend"
    try { npm run build:live; if ($LASTEXITCODE -ne 0) { throw "build fail" } } finally { Pop-Location }
}
$tar = Join-Path $env:TEMP "aura-dist.tgz"
& "$env:SystemRoot\System32\tar.exe" -czf $tar -C "$root\frontend" dist
if ($LASTEXITCODE -ne 0) { throw "tar fail" }
scp -q -i $Key $tar "${Server}:/tmp/aura-dist.tgz"
if ($LASTEXITCODE -ne 0) { throw "Server tak nahi pahuncha. Ghar ka IP badla ho toh AWS > Security Group mein SSH ka 'My IP' badlo." }
Remove-Item $tar
$cmd = 'set -e; cd /opt/aura; sudo git pull -q --ff-only; sudo rm -rf frontend/dist.new; sudo mkdir -p frontend/dist.new; ' +
    'sudo tar -xzf /tmp/aura-dist.tgz -C frontend/dist.new --strip-components=1 --no-same-owner; rm /tmp/aura-dist.tgz; ' +
    'sudo rm -rf frontend/dist.old; sudo mv frontend/dist frontend/dist.old; sudo mv frontend/dist.new frontend/dist; sudo chmod -R a+rX frontend/dist; ' +
    'sudo systemctl restart aura; for i in $(seq 1 40); do curl -sf http://127.0.0.1:8000/api/health && exit 0; sleep 1; done; sudo journalctl -u aura -n 20 --no-pager; exit 1'
ssh -i $Key $Server $cmd
if ($LASTEXITCODE -ne 0) { throw "Server par Aura nahi utha" }
Write-Host "`n✅ Server par naya code chal raha hai."
