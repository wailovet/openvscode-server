# ============================================================
#  OpenVSCode Server Desktop - Test Run
# ============================================================

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogPath = "$env:USERPROFILE\.openvscode\server.log"
$ConfigDir = "$env:USERPROFILE\.openvscode"
$ElectronPath = Join-Path $RootDir "electron-pkg\dist\electron.exe"
$AppDir = $RootDir

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  OpenVSCode Server Desktop Test Run" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# ---- Step 1: Compile ----
Write-Host "`n[Step 1] Compiling..." -ForegroundColor Yellow
Write-Host "  Running: node scripts/code-build.js" -ForegroundColor DarkGray

Push-Location $RootDir
$compileStart = Get-Date
node scripts/code-build.js
if ($LASTEXITCODE -ne 0) {
    Write-Host "  Compile FAILED (exit: $LASTEXITCODE)" -ForegroundColor Red
    Pop-Location
    exit 1
}
Pop-Location
$compileElapsed = [math]::Round(((Get-Date) - $compileStart).TotalSeconds, 1)
Write-Host "  Compile OK (${compileElapsed}s)" -ForegroundColor Green

# ---- Step 2: Clean old logs ----
Write-Host "`n[Step 2] Cleaning old logs..." -ForegroundColor Yellow
if (Test-Path $LogPath) {
    Remove-Item $LogPath -Force
    Write-Host "  Removed: $LogPath" -ForegroundColor Green
} else {
    Write-Host "  No existing log file (clean)." -ForegroundColor DarkGray
}

# ---- Step 3: Kill any existing instance ----
Write-Host "`n[Step 3] Killing existing electron instances..." -ForegroundColor Yellow
$existingElectron = Get-Process -Name "electron" -ErrorAction SilentlyContinue
if ($existingElectron) {
    $existingElectron | ForEach-Object {
        Write-Host "  Killing electron PID $($_.Id) ..." -ForegroundColor Magenta
        taskkill /pid $_.Id /t /f 2>$null | Out-Null
    }
    Start-Sleep -Seconds 1
    Write-Host "  Existing instances terminated." -ForegroundColor Green
} else {
    Write-Host "  No existing electron processes." -ForegroundColor DarkGray
}

# ---- Step 4: Start termination timer (30s) ----
Write-Host "`n[Step 4] Starting termination timer (30s)..." -ForegroundColor Yellow
$terminator = Start-Job -ScriptBlock {
    param($logPath)
    Start-Sleep -Seconds 30

    $ts = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
    $marker = "[$ts] [terminator] 30s elapsed - terminating processes"
    if (-not (Test-Path (Split-Path -Parent $logPath))) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $logPath) -Force | Out-Null
    }
    Add-Content -Path $logPath -Value $marker -Encoding UTF8
    Write-Output $marker

    $electrons = Get-Process -Name "electron" -ErrorAction SilentlyContinue
    $electrons | ForEach-Object {
        Write-Output "  Killing electron PID $($_.Id)"
        taskkill /pid $_.Id /t /f 2>$null | Out-Null
    }

    $nodes = Get-Process -Name "node" -ErrorAction SilentlyContinue
    $nodes | ForEach-Object {
        Write-Output "  Killing node PID $($_.Id)"
        taskkill /pid $_.Id /t /f 2>$null | Out-Null
    }
    Write-Output "  Done."
} -ArgumentList $LogPath

# ---- Step 5: Start Electron app ----
Write-Host "`n[Step 5] Starting Electron app (server + client)..." -ForegroundColor Yellow
Write-Host "  Electron : $ElectronPath" -ForegroundColor DarkGray
Write-Host "  App dir  : $AppDir" -ForegroundColor DarkGray
Write-Host "  Log file : $LogPath" -ForegroundColor DarkGray
Write-Host "  (auto-terminate in 30s)" -ForegroundColor Cyan
Write-Host "`n  --- server log (live tail) ---" -ForegroundColor DarkGray

# Ensure config dir exists before app starts (avoids race)
if (-not (Test-Path $ConfigDir)) {
    New-Item -ItemType Directory -Path $ConfigDir -Force | Out-Null
}

Start-Process -FilePath $ElectronPath -ArgumentList $AppDir -NoNewWindow

# ---- Step 6: Live tail the log ----
$lastPosition = 0
$pollTimeout = [DateTime]::UtcNow.AddSeconds(35)

while ([DateTime]::UtcNow -lt $pollTimeout) {
    Start-Sleep -Milliseconds 800
    if (Test-Path $LogPath) {
        try {
            $fs = [System.IO.File]::Open($LogPath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
            if ($fs.Length -gt $lastPosition) {
                $fs.Seek($lastPosition, [System.IO.SeekOrigin]::Begin) | Out-Null
                $reader = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
                while ($reader.Peek() -ge 0) {
                    $line = $reader.ReadLine()
                    if ($line -match '\[server\]|\[server:err\]') {
                        Write-Host $line -ForegroundColor Gray
                    } else {
                        Write-Host $line -ForegroundColor DarkGray
                    }
                }
                $lastPosition = $fs.Length
            }
            $fs.Close()
        } catch {
            # Log file may be locked briefly; skip this poll
        }
    }
    
    # Check if electron is still running
    if ($terminator.State -eq 'Completed') { break }
}

Write-Host "  --- log tail end ---" -ForegroundColor DarkGray

# ---- Step 7: Wait for terminator ----
Write-Host "`n[Step 7] Waiting for terminator job to complete..." -ForegroundColor Yellow
$terminator | Wait-Job -Timeout 10 | Out-Null
$terminatorOutput = $terminator | Receive-Job
$terminator | Remove-Job -Force

if ($terminatorOutput) {
    Write-Host "  Terminator output:" -ForegroundColor DarkGray
    $terminatorOutput | ForEach-Object { Write-Host "    $_" -ForegroundColor Magenta }
}

# ---- Step 8: Final cleanup verification ----
Write-Host "`n[Step 8] Final cleanup verification..." -ForegroundColor Yellow
$remElectron = Get-Process -Name "electron" -ErrorAction SilentlyContinue
$remNode = Get-Process -Name "node" -ErrorAction SilentlyContinue

if ($remElectron) {
    Write-Host "  WARNING: electron.exe remaining, force kill..." -ForegroundColor Red
    $remElectron | ForEach-Object {
        taskkill /pid $_.Id /t /f 2>$null | Out-Null
    }
}
if ($remNode) {
    Write-Host "  WARNING: node.exe remaining, force kill..." -ForegroundColor Red
    $remNode | ForEach-Object {
        taskkill /pid $_.Id /t /f 2>$null | Out-Null
    }
}

if ((-not $remElectron) -and (-not $remNode)) {
    Write-Host "  All processes cleaned successfully." -ForegroundColor Green
}

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host "  Test run complete." -ForegroundColor Cyan
if (Test-Path $LogPath) {
    $logSize = (Get-Item $LogPath).Length
    Write-Host "  Log: $LogPath ($logSize bytes)" -ForegroundColor DarkGray
}
Write-Host "========================================" -ForegroundColor Cyan
