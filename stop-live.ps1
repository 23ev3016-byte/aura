# 🛑 start-live.ps1 se chalaye backend + tunnel band karo (sirf wahi processes jo usne shuru kiye).
param([switch]$Quiet)
$pids = Join-Path $PSScriptRoot "backend\data\live\pids.txt"
if (-not (Test-Path $pids)) { if (-not $Quiet) { Write-Host "Kuch chal nahi raha." }; exit 0 }
foreach ($id in (Get-Content $pids) -split '\s+') {
    if ($id -match '^\d+$') {
        try { Stop-Process -Id ([int]$id) -Force -ErrorAction Stop; if (-not $Quiet) { Write-Host "🛑 stopped $id" } } catch {}
    }
}
Remove-Item $pids -ErrorAction SilentlyContinue
if (-not $Quiet) { Write-Host "Aura live band." }
