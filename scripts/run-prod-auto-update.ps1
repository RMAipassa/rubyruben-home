$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Write-Info($message) {
  Write-Host "[$(Get-Date -Format HH:mm:ss)] $message"
}

function Start-Server {
  $logDirectory = Join-Path (Get-Location) 'logs'
  New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
  $server = Start-Process -FilePath 'node.exe' -ArgumentList 'server.js' -PassThru -RedirectStandardOutput (Join-Path $logDirectory 'server.out.log') -RedirectStandardError (Join-Path $logDirectory 'server.err.log')
  Write-Info "Portal started on http://localhost:3333 (pid $($server.Id))."
  return $server
}

function Has-Upstream {
  git rev-parse --abbrev-ref '@{u}' 1>$null 2>$null
  return $LASTEXITCODE -eq 0
}

function Needs-Update {
  git fetch --prune 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) { return $false }
  return (git rev-parse HEAD).Trim() -ne (git rev-parse '@{u}').Trim()
}

$server = Start-Server

while ($true) {
  Start-Sleep -Seconds 30

  if ($server.HasExited) {
    Write-Info 'Portal process exited; restarting.'
    $server = Start-Server
    continue
  }

  if ((Get-Command git -ErrorAction SilentlyContinue) -and (Has-Upstream) -and [string]::IsNullOrWhiteSpace((git status --porcelain)) -and (Needs-Update)) {
    Write-Info 'Remote update found; pulling and restarting.'
    Stop-Process -Id $server.Id -Force
    git pull --ff-only
    if ($LASTEXITCODE -eq 0) {
      $server = Start-Server
    }
  }
}
