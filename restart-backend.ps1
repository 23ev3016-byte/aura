# 🔁 Sirf backend restart karo, Cloudflare tunnel (aur LINK) wahi rahe.
# Kab: backend code ya backend/.env badla, ya frontend ka `npm run build:live` ke baad naya backend chahiye.
# Chalao:  powershell -ExecutionPolicy Bypass -File restart-backend.ps1
# (Pehle start-live.ps1 se live chal raha hona chahiye: wahi backend/data/live/pids.txt banata hai.)
$root = $PSScriptRoot
$live = Join-Path $root "backend\data\live"
if (-not (Test-Path "$live\pids.txt")) { Write-Host "Live nahi chal raha. Pehle start-live.ps1 chalao."; exit 1 }
$pids = (Get-Content "$live\pids.txt") -split '\s+'
try { Stop-Process -Id ([int]$pids[0]) -Force -ErrorAction Stop } catch {}
Start-Sleep -Seconds 2
$env:PYTHONUTF8 = "1"
$be = Start-Process -FilePath (Join-Path $root "backend\.venv\Scripts\python.exe") `
  -ArgumentList "-m","uvicorn","main:app","--host","127.0.0.1","--port","8000" `
  -WorkingDirectory (Join-Path $root "backend") -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput "$live\backend.log" -RedirectStandardError "$live\backend.err.log"
"$($be.Id) $($pids[1])" | Set-Content "$live\pids.txt"
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep 1
  try { Invoke-RestMethod http://127.0.0.1:8000/api/health -TimeoutSec 2 | Out-Null; Write-Host "✅ backend up (pid $($be.Id)), link same: $(Get-Content "$live\url.txt")"; exit 0 } catch {}
}
Write-Host "❌ backend 60 sec mein nahi utha. Dekho: backend\data\live\backend.err.log"; exit 1
