# Renders the PNG app icons (192, 512, apple 180) with System.Drawing.
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
function New-RoundRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure(); return $p
}
function Save-Icon([int]$size, [string]$name, [bool]$fullBleed) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $s = $size / 512.0
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(232, 119, 90))
  if ($fullBleed) { $g.FillRectangle($bg, 0, 0, $size, $size) }
  else { $g.FillPath($bg, (New-RoundRect 0 0 $size $size (112 * $s))) }
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), (30 * $s)
  $pen.LineJoin = 'Round'
  foreach ($xy in @(@(128,128), @(280,128), @(128,280), @(280,280))) {
    $g.DrawPath($pen, (New-RoundRect ($xy[0] * $s) ($xy[1] * $s) (104 * $s) (104 * $s) (22 * $s)))
  }
  $bmp.Save((Join-Path $root "icons\$name"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
Save-Icon 192 'icon-192.png' $false
Save-Icon 512 'icon-512.png' $true
Save-Icon 180 'apple-touch-icon.png' $true
Write-Output 'icons written'
