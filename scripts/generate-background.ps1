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

$g.DrawImage($logo, 39, 71, 66, 66)
$g.Dispose()
$gradient.Dispose()
$canvas.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
$canvas.Dispose()
$logo.Dispose()
