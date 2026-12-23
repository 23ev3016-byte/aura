# 🐕 Aura ko chalta rakho: backend + ngrok (pakka link). Koi band ho jaye toh dobara chalu.
# Ise haath se chalane ki zaroorat nahi: autostart.ps1 ka Windows task ise login par chalata hai.
# Log: backend\data\live\watchdog.log      Band karo: stop-live.ps1
param([int]$Port = 8000)
$ErrorActionPreference = "Continue"
$backend = Join-Path $PSScriptRoot "backend"
$logs = Join-Path $backend "data\live"
New-Item -ItemType Directory -Force $logs | Out-Null
$wlog = Join-Path $logs "watchdog.log"
$pidFile = Join-Path $logs "pids.txt"
$env:PYTHONUTF8 = "1"

function Write-Log($msg) {
    if ((Test-Path $wlog) -and (Get-Item $wlog).Length -gt 1MB) { Move-Item $wlog "$wlog.old" -Force }
    "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $msg" | Add-Content $wlog -Encoding UTF8
}
function Test-Health {
    try { return ((Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 5).status -eq "ok") } catch { return $false }
}
function Get-TunnelUrl {
    try {
        $t = (Invoke-RestMethod "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 5).tunnels |
            Where-Object { $_.config.addr -like "*:$Port" } | Select-Object -First 1
        return $t.public_url
    } catch { return $null }
}
function Test-Alive($p) { return ($null -ne $p -and -not $p.HasExited) }
function Stop-Own($p) { if (Test-Alive $p) { try { Stop-Process -Id $p.Id -Force -ErrorAction Stop } catch {} } }
function Save-Pids {
    $ids = @($PID)
    foreach ($p in @($script:be, $script:tu)) { if (Test-Alive $p) { $ids += $p.Id } }
    ($ids -join " ") | Set-Content $pidFile
}

# Ek waqt par ek hi watchdog
$mutex = New-Object System.Threading.Mutex($false, "Local\AuraWatchdog")
try { $got = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $got = $true }
if (-not $got) { exit 0 }

# Bina login code ke internet par nahi
$envFile = Join-Path $backend ".env"
if (-not ((Test-Path $envFile) -and (Select-String -Path $envFile -Pattern '^\s*(ACCESS_CODE|GOOGLE_CLIENT_ID)\s*=\s*\S+' -Quiet))) {
    Write-Log "STOP: backend/.env mein ACCESS_CODE nahi hai"; exit 1
}

& (Join-Path $PSScriptRoot "stop-live.ps1") -Quiet   # start-live se chala purana Aura
$be = $null; $tu = $null; $beBad = 0; $tuBad = 0; $beFails = 0; $tuFails = 0
$beNext = Get-Date; $tuNext = Get-Date; $lastUrl = ""
Save-Pids
Write-Log "watchdog start (pid $PID)"

while ($true) {
    # --- Backend: band ho, ya ~1 minute tak jawab na de → dobara (baar baar fail ho toh ruk ruk kar, max 5 min)
    if (Test-Health) { $beBad = 0; $beFails = 0 }
    else {
        $beBad++
        if ((-not (Test-Alive $be) -or $beBad -ge 6) -and (Get-Date) -ge $beNext) {
            Stop-Own $be
            foreach ($n in "backend.log", "backend.err.log") {
                $f = Join-Path $logs $n
                if (Test-Path $f) { try { Move-Item $f "$f.old" -Force -ErrorAction Stop } catch {} }
            }
            Write-Log "backend start"
            try {
                $be = Start-Process -FilePath (Join-Path $backend ".venv\Scripts\python.exe") -WorkingDirectory $backend `
                    -ArgumentList "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "$Port" -WindowStyle Hidden -PassThru `
                    -RedirectStandardOutput (Join-Path $logs "backend.log") -RedirectStandardError (Join-Path $logs "backend.err.log") -ErrorAction Stop
            } catch { Write-Log "backend start fail: $_" }
            $beFails++; $beBad = 0
            $beNext = (Get-Date).AddSeconds([Math]::Min(300, 15 * $beFails))
            Save-Pids
        }
    }

    # --- ngrok: internet chala jaye toh ngrok khud wapas judta hai; process band ho ya link na bane → dobara
    $url = Get-TunnelUrl
    if ($url) {
        $tuBad = 0; $tuFails = 0
        if ($url -ne $lastUrl) { $lastUrl = $url; $url | Set-Content (Join-Path $logs "url.txt"); Write-Log "live: $url" }
    } else {
        $tuBad++
        if ((-not (Test-Alive $tu) -or $tuBad -ge 6) -and (Get-Date) -ge $tuNext) {
            Stop-Own $tu
            $tlog = Join-Path $logs "ngrok.log"
            if (Test-Path $tlog) {
                $err = Select-String -Path $tlog -Pattern 'ERR_NGROK_\d+' | Select-Object -Last 1
                if ($err) { Write-Log "pichhla ngrok error: $($err.Matches[0].Value)" }
                try { Move-Item $tlog "$tlog.old" -Force -ErrorAction Stop } catch {}
            }
            Write-Log "ngrok start"
            try {
                $tu = Start-Process -FilePath "ngrok" -ArgumentList "http", "$Port", "--log", "`"$tlog`"", "--log-format", "logfmt" `
                    -WindowStyle Hidden -PassThru -ErrorAction Stop
            } catch { Write-Log "ngrok start fail: $_" }
            $tuFails++; $tuBad = 0; $lastUrl = ""
            $tuNext = (Get-Date).AddSeconds([Math]::Min(300, 15 * $tuFails))
            Save-Pids
        }
    }
    Start-Sleep -Seconds 10
}
