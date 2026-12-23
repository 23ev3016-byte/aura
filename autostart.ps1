# 🔁 Laptop par login karte hi Aura khud chale (Windows Task Scheduler, sirf is user ke liye).
#
#   powershell -ExecutionPolicy Bypass -File autostart.ps1           (lagao + abhi chalu karo)
#   powershell -ExecutionPolicy Bypass -File autostart.ps1 -Remove   (hatao + Aura band karo)
#
# Frontend ka code badla ho toh pehle: cd frontend; npm run build:live
param([switch]$Remove)
$ErrorActionPreference = "Stop"
$name = "Aura Live"
if ($Remove) {
    if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $name -Confirm:$false }
    & (Join-Path $PSScriptRoot "stop-live.ps1")
    Write-Host "Auto-start hata diya."
    exit 0
}
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$script = Join-Path $PSScriptRoot "aura-watchdog.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -WorkingDirectory $PSScriptRoot `
    -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
    -Description "Aura ka backend + ngrok link chalu rakhta hai" -Force | Out-Null
Start-ScheduledTask -TaskName $name
Write-Host "✅ Auto-start lag gaya. Log: backend\data\live\watchdog.log"
