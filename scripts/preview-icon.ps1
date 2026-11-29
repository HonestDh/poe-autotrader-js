Add-Type -AssemblyName System.Drawing
$canvas = New-Object System.Drawing.Bitmap -ArgumentList 400, 384
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.Clear([System.Drawing.Color]::FromArgb(255, 200, 200, 200))
$x = 0
foreach ($s in @(16, 24, 32, 48)) {
  $ico = New-Object System.Drawing.Icon -ArgumentList "$PSScriptRoot\..\resources\icon.ico", $s, $s
  $rect = New-Object System.Drawing.Rectangle -ArgumentList $x, 0, ($s * 8), ($s * 8)
  $g.DrawIcon($ico, $rect)
  $x += $s * 8 + 20
  $ico.Dispose()
}
$g.Dispose()
$canvas.Save("$PSScriptRoot\_new_preview.png", [System.Drawing.Imaging.ImageFormat]::Png)
$canvas.Dispose()
Write-Output "preview saved, x=$x"