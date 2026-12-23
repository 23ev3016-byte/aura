# 🛑 Aura band karo: watchdog, backend, tunnel (sirf wahi processes jo humne shuru kiye).
# Auto-start laga ho toh agle login par Aura phir chalega; hamesha ke liye: autostart.ps1 -Remove
param([switch]$Quiet)
$pids = Join-Path $PSScriptRoot "backend\data\live\pids.txt"
if (-not (Test-Path $pids)) { if (-not $Quiet) { Write-Host "Kuch chal nahi raha." }; exit 0 }
foreach ($id in (Get-Content $pids) -split '\s+') {
    if ($id -match '^\d+$' -and [int]$id -ne $PID) {
        # Restart ke baad wahi number kisi aur program ka ho sakta hai, isliye pehle pehchaano
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
        if (-not $p) { continue }
        $ours = $p.Name -in "ngrok.exe", "cloudflared.exe" -or
            ($p.Name -like "python*" -and $p.CommandLine -like "*uvicorn*main:app*") -or
            ($p.Name -eq "powershell.exe" -and $p.CommandLine -like "*aura-watchdog.ps1*")
        if (-not $ours) { continue }
        try { Stop-Process -Id ([int]$id) -Force -ErrorAction Stop; if (-not $Quiet) { Write-Host "🛑 stopped $id" } } catch {}
    }
}
Remove-Item $pids -ErrorAction SilentlyContinue
if (-not $Quiet) { Write-Host "Aura live band." }
