# 🔁 Sirf backend restart karo, Cloudflare tunnel (aur LINK) wahi rahe.
# Kab: backend code ya backend/.env badla, ya frontend ka `npm run build:live` ke baad naya backend chahiye.
# Chalao:  powershell -ExecutionPolicy Bypass -File restart-backend.ps1
# (Pehle start-live.ps1 se live chal raha hona chahiye: wahi backend/data/live/pids.txt banata hai.)
$root = $PSScriptRoot
$live = Join-Path $root "backend\data\live"
if (-not (Test-Path "$live\pids.txt")) { Write-Host "Live nahi chal raha. Pehle start-live.ps1 chalao."; exit 1 }
$pids = (Get-Content "$live\pids.txt") -split '\s+'

# Auto-start (aura-watchdog.ps1) chal raha ho: sirf backend band karo, watchdog use khud dobara chalata hai
$procs = foreach ($id in $pids) { if ($id -match '^\d+$') { Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue } }
if ($procs | Where-Object { $_.Name -eq "powershell.exe" -and $_.CommandLine -like "*aura-watchdog.ps1*" }) {
  $procs | Where-Object { $_.Name -like "python*" -and $_.CommandLine -like "*uvicorn*main:app*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep -Seconds 2
  for ($i = 0; $i -lt 90; $i++) {
    try { Invoke-RestMethod http://127.0.0.1:8000/api/health -TimeoutSec 2 | Out-Null; Write-Host "✅ backend up, link same: $(Get-Content "$live\url.txt")"; exit 0 } catch {}
    Start-Sleep 1
  }
  Write-Host "❌ backend nahi utha. Dekho: backend\data\live\watchdog.log aur backend.err.log"; exit 1
}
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
