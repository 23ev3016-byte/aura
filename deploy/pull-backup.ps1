# 💾 Server ka data (aura.db + voice notes + "Hey Aura" voice models + login key) is laptop par lao.
#
#   powershell -ExecutionPolicy Bypass -File deploy\pull-backup.ps1            (abhi ek backup)
#   powershell -ExecutionPolicy Bypass -File deploy\pull-backup.ps1 -Schedule  (roz raat 9 baje; laptop band tha toh khulne par)
#   powershell -ExecutionPolicy Bypass -File deploy\pull-backup.ps1 -Remove    (roz wala hatao, files rehti hain)
#
# ⚠️ Ismein sab users ka niji data hai: repo, Drive ya OneDrive mein mat daalo.
# Privacy page 7 din kehta hai, isliye naya backup sahi aane ke baad 7 din se purane mit jaate hain.
# Wapas lagana: README > Backup outside the server.
param([string]$Server = "ubuntu@13.205.29.113", [string]$Key = "$env:USERPROFILE\.ssh\aura-key.pem",
      [string]$To = "$env:USERPROFILE\AuraBackups", [switch]$Schedule, [switch]$Remove)
$ErrorActionPreference = "Stop"
$name = "Aura Backup"
$keepDays = 7
if ($Remove) {
    if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $name -Confirm:$false }
    Write-Host "Roz ka backup hata diya. Purani files yahan hain: $To"
    exit 0
}
if ($Schedule) {
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -WorkingDirectory $PSScriptRoot `
        -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    $trigger = New-ScheduledTaskTrigger -Daily -At "21:00"
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
        -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
        -Description "Aura server ka data roz is laptop par" -Force | Out-Null
    Write-Host "✅ Roz raat 9 baje backup aayega: $To"
    exit 0
}

New-Item -ItemType Directory -Force $To | Out-Null
$log = Join-Path $To "backup.log"
$opt = @("-i", $Key, "-o", "BatchMode=yes", "-o", "ConnectTimeout=20")
$out = Join-Path $To ("aura-{0}.tgz" -f (Get-Date -Format "yyyy-MM-dd"))
$part = "$out.part"
$check = Join-Path $To "check.tmp"
try {
    # backup.py chalte server mein bhi DB ki sahi copy banata hai. Server ki temp files turant mit jaati hain.
    $make = 'set -e; d=$(sudo -u aura mktemp -d); trap ''sudo rm -rf $d'' EXIT; cd /opt/aura/backend; ' +
        'sudo -u aura env BACKUP_DIR=$d .venv/bin/python -c ''import backup; backup.daily_backup()''; ' +
        'sudo sh -c ''mv $0/aura-*.db $0/aura.db; tar -czf $0/out.tgz -C $0 aura.db -C /opt/aura/backend/data voice wake secret.key'' $d; ' +
        'sudo install -m 600 -o ubuntu $d/out.tgz /home/ubuntu/aura-backup.tgz'
    ssh @opt $Server $make
    if ($LASTEXITCODE -ne 0) { throw "server par backup nahi bana (ya server tak nahi pahuncha: AWS > Security Group mein SSH ka 'My IP' dekho)" }
    scp -q @opt "${Server}:/home/ubuntu/aura-backup.tgz" $part
    $copied = $LASTEXITCODE
    ssh @opt $Server 'rm -f /home/ubuntu/aura-backup.tgz'
    if ($copied -ne 0) { throw "file laptop tak nahi aayi" }

    # Sach mein khulta hai? Archive khol kar DB jaancho.
    if (Test-Path $check) { Remove-Item $check -Recurse -Force }
    New-Item -ItemType Directory $check | Out-Null
    & "$env:SystemRoot\System32\tar.exe" -xzf $part -C $check
    if ($LASTEXITCODE -ne 0) { throw "archive kharab hai" }
    $py = Join-Path (Split-Path $PSScriptRoot) "backend\.venv\Scripts\python.exe"
    $code = "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); assert c.execute('PRAGMA integrity_check').fetchone()[0]=='ok'; print(c.execute('SELECT count(*) FROM users').fetchone()[0])"
    $users = & $py -c $code (Join-Path $check "aura.db")
    if ($LASTEXITCODE -ne 0 -or [int]$users -lt 1) { throw "database ki jaanch fail" }
    if (-not (Test-Path (Join-Path $check "secret.key"))) { throw "secret.key nahi aayi" }
    $voice = @(Get-ChildItem (Join-Path $check "voice") -File -Recurse).Count
    Move-Item $part $out -Force
    Get-ChildItem $To -Filter "aura-????-??-??.tgz" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$keepDays) } | Remove-Item
    $line = "OK   {0}  {1:N1} MB, users {2}, voice files {3}" -f (Split-Path $out -Leaf), ((Get-Item $out).Length / 1MB), $users, $voice
    Add-Content $log "$(Get-Date -Format s)  $line" -Encoding UTF8
    Write-Host "✅ $line`n   $To"
} catch {
    Add-Content $log "$(Get-Date -Format s)  FAIL $_" -Encoding UTF8
    # Chupchaap fail na ho: 3 din se koi sahi backup nahi toh screen par batao.
    $new = Get-ChildItem $To -Filter "aura-????-??-??.tgz" | Sort-Object LastWriteTime | Select-Object -Last 1
    if (-not $new -or $new.LastWriteTime -lt (Get-Date).AddDays(-3)) {
        (New-Object -ComObject WScript.Shell).Popup("Aura ka backup 3 din se nahi hua.`n$_", 60, "Aura Backup", 48) | Out-Null
    }
    Write-Host "❌ $_"
    exit 1
} finally {
    foreach ($p in $part, $check) { if (Test-Path $p) { Remove-Item $p -Recurse -Force } }
}
