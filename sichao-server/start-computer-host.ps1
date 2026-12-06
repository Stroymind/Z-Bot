$ErrorActionPreference = 'Stop'
$Port = if ($env:ZONE_HOST_PORT) { $env:ZONE_HOST_PORT } else { '8765' }
$LanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1 -ExpandProperty IPAddress)
if (-not $LanIp) { $LanIp = '127.0.0.1' }
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Zbot Computer Use Companion Host Ready" -ForegroundColor Green
Write-Host "  LAN Pairing URL : http://${LanIp}:${Port}" -ForegroundColor Yellow
Write-Host "  Chat command    : Connect computer http://${LanIp}:${Port} ZBOT-XXXXXX" -ForegroundColor Yellow
Write-Host "  Pair a phone    : on THIS PC run  curl.exe -X POST http://127.0.0.1:${Port}/v1/devices/pairing-code" -ForegroundColor Yellow
Write-Host "                    then enter the one-time ZBOT-XXXXXX code on the phone (valid 5 min)" -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""
Set-Location $PSScriptRoot
$env:ZBOT_PROFILE = 'host'
python -m uvicorn sichao.app:app --host 0.0.0.0 --port $Port
