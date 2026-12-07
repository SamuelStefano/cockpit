# Turns the Deck agent of this Windows machine off (and back on) without uninstalling it.
#   powershell -NoProfile -ExecutionPolicy Bypass -File deck-power.ps1 off|on|status [-DryRun] [-Log file]
param(
  [Parameter(Position = 0)][ValidateSet('off', 'on', 'status')][string]$Action = 'status',
  [switch]$DryRun,
  [string]$Log
)

$ErrorActionPreference = 'Stop'
if ($env:DRY_RUN -eq '1' -or $env:DECK_DRY_RUN -eq '1') { $DryRun = $true }

$SrcDir = Join-Path $HOME '.deck-src'
$AgentDir = if ($env:DECK_AGENT_DIR) { $env:DECK_AGENT_DIR } else { Join-Path $HOME '.deck-agent' }
$Supervisor = Join-Path $AgentDir 'supervisor.ps1'
$Markers = @((Join-Path $AgentDir 'off'), (Join-Path $env:USERPROFILE '.deck-off'))
$script:Pending = $false

function Say($m) {
  $line = "[deck] $m"
  Write-Host $line
  if ($Log) { Add-Content -Path $Log -Value $line -Encoding UTF8 }
}
function Step($what, $fix, [scriptblock]$do) {
  if ($DryRun) { Say "[dry-run] $what"; return }
  try { & $do; Say "ok: $what" }
  catch { $script:Pending = $true; Say "FALTOU: $what ($($_.Exception.Message))"; Say "  rode a mao: $fix" }
}
function Deck-Tasks { @(Get-ScheduledTask -TaskName 'deck-agent', 'DeckWslKeepAlive*' -ErrorAction SilentlyContinue) }
function Deck-Processes {
  @(Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $PID -and $_.CommandLine -and (
      ($_.Name -eq 'powershell.exe' -and $_.CommandLine -like "*$Supervisor*") -or
      ($_.Name -eq 'node.exe' -and $_.CommandLine -like "*$SrcDir*" -and $_.CommandLine -notlike '*deckctl*') -or
      ($_.Name -eq 'wsl.exe' -and $_.CommandLine -like '*--exec sleep infinity*'))
  })
}

if ($Action -eq 'status') {
  foreach ($m in $Markers) { Say "marcador $m`: $(if (Test-Path $m) { 'presente (desligado)' } else { 'ausente' })" }
  $tasks = Deck-Tasks
  if ($tasks.Count -eq 0) { Say 'nenhuma tarefa do Deck' }
  foreach ($t in $tasks) { Say "tarefa $($t.TaskName): $($t.State)" }
  Say "processos do Deck: $((Deck-Processes).Count)"
  exit 0
}

if ($Action -eq 'off') {
  foreach ($m in $Markers) {
    Step "gravar o marcador $m" "New-Item -ItemType File -Force '$m'" {
      New-Item -ItemType Directory -Force -Path (Split-Path $m) | Out-Null
      Set-Content -Path $m -Value 'off'
    }
  }
  foreach ($t in Deck-Tasks) {
    $n = $t.TaskName
    Step "desativar a tarefa $n" "Disable-ScheduledTask -TaskName '$n' (PowerShell como administrador)" { Disable-ScheduledTask -InputObject $t | Out-Null }
  }
  Say 'se usa WSL, rode quando quiser liberar a memoria: wsl --shutdown'
  Say "para ligar de novo: powershell -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" on"
  # Last: stopping the agent may take this script with it.
  Step 'encerrar o agente e o supervisor' 'feche os processos node.exe do Deck no Gerenciador de Tarefas' {
    Deck-Processes | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  }
  foreach ($t in Deck-Tasks) {
    $n = $t.TaskName
    Step "parar a tarefa $n" "Stop-ScheduledTask -TaskName '$n'" { Stop-ScheduledTask -InputObject $t }
  }
} else {
  foreach ($m in $Markers) {
    Step "remover o marcador $m" "Remove-Item '$m'" { if (Test-Path $m) { Remove-Item $m -Force } }
  }
  foreach ($t in Deck-Tasks) {
    $n = $t.TaskName
    Step "reativar e iniciar a tarefa $n" "Enable-ScheduledTask -TaskName '$n'; Start-ScheduledTask -TaskName '$n'" {
      Enable-ScheduledTask -InputObject $t | Out-Null
      Start-ScheduledTask -InputObject $t
    }
  }
}

if ($DryRun) { Say 'dry-run: nada foi alterado'; exit 0 }
if ($script:Pending) { Say 'terminou com passos pendentes (veja FALTOU acima)'; exit 3 }
Say 'concluido'
