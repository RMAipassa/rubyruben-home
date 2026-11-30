$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Write-Info($message) {
  Write-Host "[$(Get-Date -Format HH:mm:ss)] $message"
}

function Start-Server {
  $logDirectory = Join-Path (Get-Location) 'logs'
  New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
  $server = Start-Process -FilePath 'node.exe' -ArgumentList 'server.js' -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logDirectory 'server.out.log') -RedirectStandardError (Join-Path $logDirectory 'server.err.log')
  Write-Info "Portal started on http://localhost:3333 (pid $($server.Id))."
  return $server
}

function Has-Upstream {
  git rev-parse --abbrev-ref '@{u}' 1>$null 2>$null
  return $LASTEXITCODE -eq 0
}

function Get-FastForwardTarget {
  git fetch --prune 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) { return $false }
  $current = git rev-parse HEAD
  if ($LASTEXITCODE -ne 0) { return $false }
  $upstream = git rev-parse '@{u}'
  if ($LASTEXITCODE -ne 0 -or $current -eq $upstream) { return $false }

  git merge-base --is-ancestor $current $upstream
  if ($LASTEXITCODE -eq 0) { return $upstream }
  return $false
}

$server = Start-Server

while ($true) {
  Start-Sleep -Seconds 30

  if ($server.HasExited) {
    Write-Info 'Portal process exited; restarting.'
    $server = Start-Server
    continue
  }

  if ((Get-Command git -ErrorAction SilentlyContinue) -and (Has-Upstream) -and [string]::IsNullOrWhiteSpace((git status --porcelain))) {
    $update = Get-FastForwardTarget
    if ($update) {
      git merge --ff-only $update
      if ($LASTEXITCODE -ne 0) { continue }

      Write-Info 'Remote update applied; restarting portal.'
      if (-not $server.HasExited) { $server.Kill() }
      $server.WaitForExit()
      $server = Start-Server
    }
  }
}
