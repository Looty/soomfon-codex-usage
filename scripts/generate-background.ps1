param(
  [Parameter(Mandatory=$true)][string]$LogoPath,
  [Parameter(Mandatory=$true)][string]$OutPath
)

# Builds the Codex key art entirely with Windows GDI+: a navy gradient, a
# soft blue glow, and the unmodified official OpenAI Blossom bundled with
# Codex Desktop. The text remains the renderer's responsibility.
Add-Type -AssemblyName System.Drawing

$logo = [System.Drawing.Image]::FromFile($LogoPath)

$canvas = New-Object System.Drawing.Bitmap 144, 144
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

$rect = New-Object System.Drawing.Rectangle 0, 0, 144, 144
$gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, [System.Drawing.Color]::FromArgb(10, 28, 66), [System.Drawing.Color]::FromArgb(2, 13, 42), 90)
$g.FillRectangle($gradient, $rect)

# A subtle teal halo supports the logo without altering it.
foreach ($spec in @(@(18, 62, 108, 108, 14), @(28, 72, 88, 88, 24), @(40, 82, 64, 64, 38))) {
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($spec[4], 62, 121, 255))
  $g.FillEllipse($brush, $spec[0], $spec[1], $spec[2], $spec[3])
  $brush.Dispose()
}

# A restrained circuit line gives the otherwise empty text band a little depth.
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(45, 104, 167, 255), 1)
$g.DrawLine($pen, 24, 61, 120, 61)
$g.DrawLine($pen, 38, 67, 106, 67)
$pen.Dispose()

$g.DrawImage($logo, 39, 71, 66, 66)
$g.Dispose()
$gradient.Dispose()
$canvas.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
$canvas.Dispose()
$logo.Dispose()
