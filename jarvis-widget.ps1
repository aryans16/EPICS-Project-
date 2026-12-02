$ErrorActionPreference = 'Stop'
$logDirectory = $PSScriptRoot
$logPath = Join-Path $logDirectory 'jarvis-widget.log'
$mutex = $null

try {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  [System.IO.Directory]::CreateDirectory($logDirectory) | Out-Null

  $created = $false
  # Use a new name so an invisible instance of the earlier WPF widget cannot block this one.
  $mutex = [System.Threading.Mutex]::new($false, 'Local\JarvisFloatingWidgetV2', [ref]$created)
  if (-not $created) { exit }
  if (-not $mutex.WaitOne(0)) { exit }

  [System.Windows.Forms.Application]::EnableVisualStyles()
  [System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false)

  $form = [System.Windows.Forms.Form]::new()
  $form.Text = 'Jarvis floating widget'
  $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
  $form.ShowInTaskbar = $false
  $form.ShowIcon = $false
  $form.TopMost = $true
  $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
  $form.Size = [System.Drawing.Size]::new(82, 82)
  $form.BackColor = [System.Drawing.Color]::Fuchsia
  $form.TransparencyKey = [System.Drawing.Color]::Fuchsia
  $form.Cursor = [System.Windows.Forms.Cursors]::Hand
  $form.AccessibleName = 'Jarvis voice widget'
  $form.AccessibleDescription = 'Click to open Jarvis wake mode, drag to move, right-click to exit.'

  $workArea = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $form.Location = [System.Drawing.Point]::new([Math]::Max(0, $workArea.Right - 104), [Math]::Max(0, $workArea.Bottom - 100))
  $envFile = Join-Path $PSScriptRoot '.env'
  $port = '3000'
  if (Test-Path -LiteralPath $envFile) {
    $portLine = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^PORT=' } | Select-Object -First 1
    if ($portLine) {
      $parsedPort = $portLine.Substring('PORT='.Length).Trim().Trim('"').Trim("'")
      if ($parsedPort) { $port = $parsedPort }
    }
  }
  $launchUrl = "http://127.0.0.1:${port}/?wake=1"
  $browserPath = @(
    (Get-Process chrome -ErrorAction SilentlyContinue | Where-Object Path | Select-Object -First 1 -ExpandProperty Path),
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  $script:pressPoint = $null
  $script:pressLocation = $null
  $script:dragged = $false
  $script:phase = 0

  $context = [System.Windows.Forms.ContextMenuStrip]::new()
  $openItem = [System.Windows.Forms.ToolStripMenuItem]::new('Open Jarvis')
  $exitItem = [System.Windows.Forms.ToolStripMenuItem]::new('Exit widget')
  [void]$context.Items.Add($openItem)
  [void]$context.Items.Add($exitItem)
  $form.ContextMenuStrip = $context

  $openJarvis = {
    try {
      if (-not $browserPath) { throw 'Chrome or Edge was not found in the standard installation locations.' }
      Start-Process -FilePath $browserPath -ArgumentList @('--new-window', $launchUrl) -ErrorAction Stop | Out-Null
      $form.TopMost = $false
      $form.TopMost = $true
    } catch {
      $_ | Out-String | Add-Content -LiteralPath $logPath
      $form.AccessibleDescription = "Could not launch Jarvis. Details: $logPath"
    }
  }.GetNewClosure()
  $openItem.Add_Click($openJarvis)
  $exitItem.Add_Click({ $form.Close() }.GetNewClosure())

  $form.Add_Paint({
    param($sender, $eventArgs)
    $g = $eventArgs.Graphics
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Fuchsia)
    $pulse = [Math]::Abs([Math]::Sin($script:phase / 5.0))
    $alpha = [int](45 + 55 * $pulse)
    $glow = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb($alpha, 41, 169, 255))
    $core = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(242, 12, 22, 35))
    $cyanPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(230, 112, 220, 255), 1.7)
    $detailPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 138, 231, 255), 1.3)
    $g.FillEllipse($glow, 5, 5, 72, 72)
    $g.DrawEllipse($cyanPen, 6, 6, 70, 70)
    $g.FillEllipse($core, 12, 12, 58, 58)
    $g.DrawEllipse($cyanPen, 12, 12, 58, 58)

    $leftBrain = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $leftBrain.AddBezier(41, 20, 35, 15, 27, 18, 29, 25)
    $leftBrain.AddBezier(29, 25, 22, 25, 22, 34, 27, 36)
    $leftBrain.AddBezier(27, 36, 23, 42, 30, 47, 36, 42)
    $leftBrain.AddBezier(36, 42, 40, 47, 42, 43, 42, 39)
    $leftBrain.AddLine(42, 39, 42, 21)
    $leftBrain.CloseFigure()
    $rightBrain = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $rightBrain.AddBezier(41, 20, 47, 15, 55, 18, 53, 25)
    $rightBrain.AddBezier(53, 25, 60, 25, 60, 34, 55, 36)
    $rightBrain.AddBezier(55, 36, 59, 42, 52, 47, 46, 42)
    $rightBrain.AddBezier(46, 42, 42, 47, 40, 43, 40, 39)
    $rightBrain.AddLine(40, 39, 40, 21)
    $rightBrain.CloseFigure()
    $brainFill = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 21, 48, 64))
    $g.FillPath($brainFill, $leftBrain)
    $g.FillPath($brainFill, $rightBrain)
    $g.DrawPath($detailPen, $leftBrain)
    $g.DrawPath($detailPen, $rightBrain)
    $g.DrawLine($detailPen, 41, 21, 41, 42)
    $g.DrawArc($detailPen, 29, 26, 12, 10, 280, 190)
    $g.DrawArc($detailPen, 41, 26, 12, 10, 70, 190)
    $g.DrawArc($detailPen, 29, 34, 12, 8, 250, 190)
    $g.DrawArc($detailPen, 41, 34, 12, 8, 100, 190)

    for ($i = 0; $i -lt 5; $i++) {
      $height = 3 + [int](8 * [Math]::Abs([Math]::Sin(($script:phase / 2.5) + ($i * 0.9))))
      $g.FillRectangle($glow, 32 + ($i * 4), 62 - $height, 2, $height)
    }
    $glow.Dispose(); $core.Dispose(); $cyanPen.Dispose(); $detailPen.Dispose()
    $brainFill.Dispose(); $leftBrain.Dispose(); $rightBrain.Dispose()
  }.GetNewClosure())

  $form.Add_MouseDown({
    param($sender, $eventArgs)
    if ($eventArgs.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
      $script:pressPoint = [System.Windows.Forms.Cursor]::Position
      $script:pressLocation = $form.Location
      $script:dragged = $false
    }
  }.GetNewClosure())
  $form.Add_MouseMove({
    param($sender, $eventArgs)
    if ($script:pressPoint -and [System.Windows.Forms.Control]::MouseButtons -eq [System.Windows.Forms.MouseButtons]::Left) {
      $cursor = [System.Windows.Forms.Cursor]::Position
      $dx = $cursor.X - $script:pressPoint.X
      $dy = $cursor.Y - $script:pressPoint.Y
      if ([Math]::Abs($dx) -gt 3 -or [Math]::Abs($dy) -gt 3) { $script:dragged = $true }
      if ($script:dragged) {
        $area = [System.Windows.Forms.Screen]::FromPoint($cursor).WorkingArea
        $x = [Math]::Max($area.Left, [Math]::Min($area.Right - $form.Width, $script:pressLocation.X + $dx))
        $y = [Math]::Max($area.Top, [Math]::Min($area.Bottom - $form.Height, $script:pressLocation.Y + $dy))
        $form.Location = [System.Drawing.Point]::new($x, $y)
      }
    }
  }.GetNewClosure())
  $form.Add_MouseUp({
    param($sender, $eventArgs)
    if ($eventArgs.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
      if (-not $script:dragged) { & $openJarvis }
      $script:pressPoint = $null
    }
  }.GetNewClosure())

  $animationTimer = [System.Windows.Forms.Timer]::new()
  $animationTimer.Interval = 100
  $animationTimer.Add_Tick({ $script:phase++; $form.TopMost = $true; $form.Invalidate() }.GetNewClosure())
  $form.Add_Shown({ $animationTimer.Start() }.GetNewClosure())
  $form.Add_FormClosed({
    $animationTimer.Stop()
    $animationTimer.Dispose()
    $context.Dispose()
    $mutex.ReleaseMutex()
    $mutex.Dispose()
  }.GetNewClosure())

  [System.Windows.Forms.Application]::Run($form)
}
catch {
  try {
    [System.IO.Directory]::CreateDirectory($logDirectory) | Out-Null
    $_ | Out-String | Add-Content -LiteralPath $logPath
  } catch { }
  if ($mutex) {
    try { $mutex.ReleaseMutex(); $mutex.Dispose() } catch { }
  }
  exit 1
}
