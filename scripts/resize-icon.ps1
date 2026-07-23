param(
  [Parameter(Mandatory=$true)][string]$InputPath,
  [Parameter(Mandatory=$true)][string]$OutputPath
)

Add-Type -AssemblyName System.Drawing
$source = [System.Drawing.Image]::FromFile($InputPath)
$target = New-Object System.Drawing.Bitmap 144, 144
$graphics = [System.Drawing.Graphics]::FromImage($target)
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.DrawImage($source, 0, 0, 144, 144)
$source.Dispose()
$graphics.Dispose()
$target.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$target.Dispose()
