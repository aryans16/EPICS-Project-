$projectDir = $PSScriptRoot
$envFile = Join-Path $projectDir '.env'
if (-not (Test-Path -LiteralPath $envFile)) { throw '.env file is missing. Run "npm run setup" first.' }
$envLines = Get-Content -LiteralPath $envFile
$tokenLine = $envLines | Where-Object { $_ -match '^JARVIS_MONITOR_TOKEN=' } | Select-Object -First 1
if (-not $tokenLine) { throw 'JARVIS_MONITOR_TOKEN is missing from .env.' }
$monitorToken = $tokenLine.Substring('JARVIS_MONITOR_TOKEN='.Length).Trim().Trim('"').Trim("'")
$portLine = $envLines | Where-Object { $_ -match '^PORT=' } | Select-Object -First 1
$port = if ($portLine) { $portLine.Substring('PORT='.Length).Trim().Trim('"').Trim("'") } else { '3000' }
if (-not $port) { $port = '3000' }
$headers = @{ 'X-Jarvis-Monitor-Token' = $monitorToken }
$url = "http://127.0.0.1:$port/api/system-event"

function Notify-Jarvis([string]$eventTitle) {
    try {
        $body = @{ event = $eventTitle } | ConvertTo-Json -Compress
        Invoke-RestMethod -Uri $url -Method Post -Body $body -ContentType 'application/json' -Headers $headers -TimeoutSec 5 -ErrorAction Stop | Out-Null
    } catch {
        # The server may be restarting; the next monitor cycle will continue normally.
    }
}

# Report Windows lock and unlock transitions.
$sessionHandler = [Microsoft.Win32.SessionSwitchEventHandler] {
    param($sender, $e)
    if ($e.Reason -eq 'SessionLock') { Notify-Jarvis 'Laptop Locked' }
    elseif ($e.Reason -eq 'SessionUnlock') { Notify-Jarvis 'Laptop Unlocked' }
}
[Microsoft.Win32.SystemEvents]::add_SessionSwitch($sessionHandler)

# Report sleep and wake transitions.
$powerHandler = [Microsoft.Win32.PowerModeChangedEventHandler] {
    param($sender, $e)
    if ($e.Mode -eq 'Suspend') { Notify-Jarvis 'Laptop Sleeping' }
    elseif ($e.Mode -eq 'Resume') { Notify-Jarvis 'Laptop Woke Up' }
}
[Microsoft.Win32.SystemEvents]::add_PowerModeChanged($powerHandler)

# Use the first-run list as a baseline and alert once for each newly seen device address.
$deviceStatePath = Join-Path $projectDir 'trusted-devices.json'
try {
    $deviceState = Get-Content -LiteralPath $deviceStatePath -Raw | ConvertFrom-Json
    $knownMacs = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $reportedMacs = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($mac in $deviceState.knownMacs) { [void]$knownMacs.Add([string]$mac) }
    foreach ($mac in $deviceState.reportedMacs) { [void]$reportedMacs.Add([string]$mac) }
} catch {
    $knownMacs = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $reportedMacs = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    try {
        Get-NetNeighbor -AddressFamily IPv4 -State Reachable -ErrorAction SilentlyContinue |
            Where-Object { $_.LinkLayerAddress -and $_.LinkLayerAddress -ne '00-00-00-00-00-00' } |
            ForEach-Object { [void]$knownMacs.Add([string]$_.LinkLayerAddress) }
        @{ knownMacs = @($knownMacs); reportedMacs = @() } | ConvertTo-Json | Set-Content -LiteralPath $deviceStatePath -Encoding UTF8
    } catch {
        # Device monitoring remains available after a later successful initialization.
    }
}

$highCpuSamples = 0
$cpuAlertActive = $false
while ($true) {
    try {
        $cpuLoad = [int](Get-CimInstance Win32_Processor -ErrorAction Stop | Measure-Object -Property LoadPercentage -Average).Average
        if ($cpuLoad -ge 85) {
            $highCpuSamples += 1
            if ($highCpuSamples -ge 3 -and -not $cpuAlertActive) {
                Notify-Jarvis "High CPU usage: $cpuLoad percent"
                $cpuAlertActive = $true
            }
        } else {
            $highCpuSamples = 0
            if ($cpuLoad -lt 70) { $cpuAlertActive = $false }
        }
    } catch {
        # CPU telemetry is best-effort and does not stop the Windows event handlers.
    }

    try {
        $neighbors = Get-NetNeighbor -AddressFamily IPv4 -State Reachable -ErrorAction SilentlyContinue |
            Where-Object { $_.LinkLayerAddress -and $_.LinkLayerAddress -ne '00-00-00-00-00-00' }
        foreach ($neighbor in $neighbors) {
            $mac = [string]$neighbor.LinkLayerAddress
            if (-not $knownMacs.Contains($mac) -and $reportedMacs.Add($mac)) {
                Notify-Jarvis "Unknown network device: $($neighbor.IPAddress) ($mac)"
            }
        }
        @{ knownMacs = @($knownMacs); reportedMacs = @($reportedMacs) } | ConvertTo-Json | Set-Content -LiteralPath $deviceStatePath -Encoding UTF8
    } catch {
        # Network neighbor APIs may be unavailable on some Windows editions.
    }

    Start-Sleep -Seconds 30
}
