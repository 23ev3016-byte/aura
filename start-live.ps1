# 🌐 Aura ko live karo: laptop par backend + Cloudflare tunnel → ek HTTPS link (phone par bhi chalta hai).
#
#   powershell -ExecutionPolicy Bypass -File start-live.ps1           (build + start)
#   powershell -ExecutionPolicy Bypass -File start-live.ps1 -NoBuild  (purana build hi chalao)
#   powershell -ExecutionPolicy Bypass -File stop-live.ps1            (band karo)
#
# - Data laptop par hi rehta hai (aura.db); tunnel sirf raasta hai.
# - Laptop band / so gaya = link band. Har baar naya link milta hai (trycloudflare.com).
# - backend/.env mein ACCESS_CODE hona zaroori hai, warna yeh script chalegi hi nahi
#   (bina code ke koi bhi tumhari yaadein / contacts dekh sakta).

# - ngrok login ho (ngrok config add-authtoken ...) → HAR BAAR WAHI LINK (free: 1 GB data + 20,000 requests / mahina,
#   aur naye browser mein ek baar "Visit Site" page). Nahi toh Cloudflare ka naya link.
#   Zabardasti Cloudflare:  start-live.ps1 -Cloudflare

param([switch]$NoBuild, [switch]$Cloudflare, [int]$Port = 8000)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$logs = Join-Path $backend "data\live"
New-Item -ItemType Directory -Force $logs | Out-Null

# 1) Safety: code ke bina internet par nahi
$envFile = Join-Path $backend ".env"
$hasCode = (Test-Path $envFile) -and (Select-String -Path $envFile -Pattern '^\s*ACCESS_CODE\s*=\s*\S+' -Quiet)
$hasGoogle = (Test-Path $envFile) -and (Select-String -Path $envFile -Pattern '^\s*GOOGLE_CLIENT_ID\s*=\s*\S+' -Quiet)
if (-not ($hasCode -or $hasGoogle)) {
    Write-Host "❌ backend/.env mein ACCESS_CODE nahi hai. Pehle ek lamba code daalo (dekho .env.example)." -ForegroundColor Red
    exit 1
}
$useNgrok = $false
if (-not $Cloudflare -and (Get-Command ngrok -ErrorAction SilentlyContinue)) {
    $cfg = Join-Path $env:LOCALAPPDATA "ngrok\ngrok.yml"
    $useNgrok = (Test-Path $cfg) -and (Select-String -Path $cfg -Pattern 'authtoken:\s*\S+' -Quiet)
}
if (-not $useNgrok -and -not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
    Write-Host "❌ cloudflared nahi mila: winget install Cloudflare.cloudflared" -ForegroundColor Red
    exit 1
}

# 2) Frontend build (backend hi isse serve karega → ek hi address)
if (-not $NoBuild) {
    Write-Host "🔨 Frontend build..."
    Push-Location $frontend
    npm run build:live
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "build fail" }
    Pop-Location
}

# 3) Purana chal raha ho toh band
& (Join-Path $root "stop-live.ps1") -Quiet

# 4) Backend
Write-Host "🧠 Backend start (port $Port)..."
$py = Join-Path $backend ".venv\Scripts\python.exe"
$env:PYTHONUTF8 = "1"
$be = Start-Process -FilePath $py -ArgumentList "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "$Port" `
    -WorkingDirectory $backend -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logs "backend.log") -RedirectStandardError (Join-Path $logs "backend.err.log")
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    try { if ((Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2)) { $ok = $true; break } } catch {}
}
if (-not $ok) { Write-Host "❌ Backend start nahi hua — dekho $logs\backend.err.log" -ForegroundColor Red; exit 1 }

# 5) Tunnel: pehle ngrok (pakka link), na chale toh Cloudflare
$url = $null
$tlog = Join-Path $logs "tunnel.log"
if ($useNgrok) {
    Write-Host "🌐 ngrok (pakka link)..."
    Remove-Item $tlog -ErrorAction SilentlyContinue
    $tu = Start-Process -FilePath "ngrok" -ArgumentList "http", "$Port", "--log", "`"$tlog`"", "--log-format", "logfmt" -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 20 -and -not $url; $i++) {
        Start-Sleep -Seconds 1
        $m = Select-String -Path $tlog -Pattern 'started tunnel.*url=(https://\S+)' -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($m) { $url = $m.Matches[0].Groups[1].Value }
    }
    if (-not $url) {
        Write-Host "⚠️ ngrok nahi chala, Cloudflare par ja raha hoon (dekho $tlog)" -ForegroundColor Yellow
        try { Stop-Process -Id $tu.Id -Force -ErrorAction Stop } catch {}
    }
}
if (-not $url) {
    Write-Host "🌐 Cloudflare tunnel..."
    $tlog = Join-Path $logs "tunnel.log"
    Remove-Item $tlog -ErrorAction SilentlyContinue
    $tu = Start-Process -FilePath "cloudflared" -ArgumentList "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:$Port", "--logfile", "`"$tlog`"" `
        -WindowStyle Hidden -PassThru
    $url = $null
    for ($i = 0; $i -lt 60 -and -not $url; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Path $tlog) {
            $m = Select-String -Path $tlog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
            if ($m) { $url = $m.Matches[0].Value }
        }
    }
}
"$($be.Id) $($tu.Id)" | Set-Content (Join-Path $logs "pids.txt")
if (-not $url) { Write-Host "❌ Tunnel ka link nahi mila — dekho $tlog" -ForegroundColor Red; exit 1 }
$url | Set-Content (Join-Path $logs "url.txt")
try { Set-Clipboard $url } catch {}
Write-Host ""
Write-Host "✅ Aura live hai: $url" -ForegroundColor Green
Write-Host "   (link clipboard mein copy ho gaya; phone par kholo, access code daalo)"
Write-Host "   Band karna ho: powershell -ExecutionPolicy Bypass -File stop-live.ps1"
