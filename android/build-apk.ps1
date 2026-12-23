# 🤖 Aura ki Android app banao aur link par daalo (frontend/public/aura.apk)
#   powershell -ExecutionPolicy Bypass -File android\build-apk.ps1
# Pata badla? gradle.properties mein auraUrl. Naya version? app/build.gradle mein versionCode +1.
# ⚠️ android/keystore/ ka backup rakho: woh kho gaya toh purani app update nahi hogi (hata ke dobara daalni padegi).
$ErrorActionPreference = "Stop"
if (-not (Test-Path "$PSScriptRoot\keystore\keystore.properties")) { throw "android\keystore nahi mila. Wahi purani chaabi yahan rakho." }
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr" }
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
$gradle = Get-ChildItem "$env:USERPROFILE\.gradle\wrapper\dists\gradle-9*" -Recurse -Filter gradle.bat | Select-Object -Last 1
if (-not $gradle) { throw "Gradle 9 nahi mila. Android Studio mein android\ folder ek baar kholo." }
& $gradle.FullName -p $PSScriptRoot assembleRelease --console=plain -q
if ($LASTEXITCODE -ne 0) { throw "APK nahi bani" }
Copy-Item "$PSScriptRoot\app\build\outputs\apk\full\release\app-full-release.apk" "$PSScriptRoot\..\frontend\public\aura.apk" -Force
Copy-Item "$PSScriptRoot\app\build\outputs\apk\lite\release\app-lite-release.apk" "$PSScriptRoot\..\frontend\public\aura-lite.apk" -Force
Write-Host "✅ aura.apk (WhatsApp ke saath, USB) aur aura-lite.apk (link se) taiyaar. Ab start-live.ps1 chalao."
