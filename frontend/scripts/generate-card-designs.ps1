Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\assets\images\card-designs"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-Brush([string]$hex) {
  return [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($hex))
}

function New-Pen([string]$hex, [float]$width = 1) {
  return [System.Drawing.Pen]::new([System.Drawing.ColorTranslator]::FromHtml($hex), $width)
}

function Draw-CardPattern($g, $pattern, $accent, $w, $h) {
  $pen = New-Pen $accent 1
  $pen.Color = [System.Drawing.Color]::FromArgb(70, $pen.Color)
  if ($pattern -eq "wave") {
    for ($i = 0; $i -lt 18; $i++) {
      $y = 225 + ($i * 5)
      $points = @()
      for ($x = -20; $x -le ($w + 20); $x += 18) {
        $points += [System.Drawing.PointF]::new($x, $y + [Math]::Sin(($x + $i * 18) / 68) * 30)
      }
      $g.DrawCurve($pen, $points)
    }
  } elseif ($pattern -eq "diagonal") {
    $brush = New-Brush $accent
    $brush.Color = [System.Drawing.Color]::FromArgb(34, $brush.Color)
    for ($i = 0; $i -lt 4; $i++) {
      $g.TranslateTransform(410 - $i * 90, -40)
      $g.RotateTransform(32)
      $g.FillRectangle($brush, 0, 0, 40, 460)
      $g.ResetTransform()
    }
  } elseif ($pattern -eq "dots") {
    $brush = New-Brush $accent
    $brush.Color = [System.Drawing.Color]::FromArgb(40, $brush.Color)
    for ($row = 0; $row -lt 14; $row++) {
      for ($col = 0; $col -lt 18; $col++) {
        $x = 355 + $col * 12
        $y = 175 + $row * 10 + [Math]::Sin($col / 2) * 20
        $g.FillEllipse($brush, $x, $y, 4, 4)
      }
    }
  } elseif ($pattern -eq "grid") {
    for ($i = 0; $i -lt 5; $i++) {
      $rect = [System.Drawing.Rectangle]::new(360 + $i * 24, 185 + $i * 16, 125, 125)
      $g.TranslateTransform($rect.X + $rect.Width / 2, $rect.Y + $rect.Height / 2)
      $g.RotateTransform(45)
      $g.DrawRectangle($pen, -$rect.Width / 2, -$rect.Height / 2, $rect.Width, $rect.Height)
      $g.ResetTransform()
    }
  } elseif ($pattern -eq "rings") {
    for ($i = 0; $i -lt 5; $i++) {
      $g.DrawEllipse($pen, 430 + $i * 18, 120 + $i * 14, 118, 118)
    }
  }
  $pen.Dispose()
}

function Draw-Logo($g, $key, $name, $accent, $textColor) {
  $fontBold = [System.Drawing.Font]::new("Arial", 21, [System.Drawing.FontStyle]::Bold)
  $fontSmall = [System.Drawing.Font]::new("Arial", 10, [System.Drawing.FontStyle]::Bold)
  $fontCredit = [System.Drawing.Font]::new("Arial", 13, [System.Drawing.FontStyle]::Regular)
  $text = New-Brush $textColor
  $accentBrush = New-Brush $accent
  $white = New-Brush "#ffffff"

  switch ($key) {
    "hdfc" {
      $g.FillRectangle((New-Brush "#ffffff"), 36, 36, 34, 34)
      $g.FillRectangle((New-Brush "#0b3f9f"), 42, 42, 22, 22)
      $g.FillRectangle((New-Brush "#ffffff"), 48, 48, 10, 10)
      $g.DrawString("HDFC BANK", $fontBold, $text, 82, 40)
    }
    "icici" {
      $g.FillEllipse($accentBrush, 38, 35, 36, 36)
      $g.DrawString("i", [System.Drawing.Font]::new("Arial", 23, [System.Drawing.FontStyle]::Bold), $white, 51, 34)
      $g.DrawString("ICICI Bank", $fontBold, $text, 84, 40)
    }
    "sbi" {
      $g.FillEllipse((New-Brush "#00aeef"), 40, 37, 34, 34)
      $g.FillRectangle((New-Brush "#64136f"), 54, 51, 7, 17)
      $g.DrawString("SBI", [System.Drawing.Font]::new("Arial", 25, [System.Drawing.FontStyle]::Bold), $text, 84, 40)
    }
    "axis" {
      $poly = @([System.Drawing.Point]::new(40, 70), [System.Drawing.Point]::new(63, 33), [System.Drawing.Point]::new(86, 70), [System.Drawing.Point]::new(70, 70), [System.Drawing.Point]::new(63, 57), [System.Drawing.Point]::new(55, 70))
      $g.FillPolygon($white, $poly)
      $g.DrawString("AXIS BANK", $fontBold, $text, 100, 40)
    }
    "kotak" {
      $poly = @([System.Drawing.Point]::new(57, 34), [System.Drawing.Point]::new(78, 55), [System.Drawing.Point]::new(57, 76), [System.Drawing.Point]::new(36, 55))
      $g.FillPolygon((New-Brush "#f97316"), $poly)
      $g.DrawString("kotak", [System.Drawing.Font]::new("Arial", 25, [System.Drawing.FontStyle]::Bold), $text, 90, 36)
      $g.DrawString("Kotak Mahindra Bank", $fontSmall, $text, 92, 64)
    }
    "pnb" {
      $g.FillRectangle((New-Brush "#d97706"), 38, 36, 34, 34)
      $g.DrawString("pnb", [System.Drawing.Font]::new("Arial", 24, [System.Drawing.FontStyle]::Bold), $text, 84, 40)
    }
    "idfc" {
      $g.DrawRectangle((New-Pen "#ffffff" 3), 38, 38, 38, 38)
      $g.DrawString("F", [System.Drawing.Font]::new("Arial", 25, [System.Drawing.FontStyle]::Bold), $text, 46, 40)
      $g.DrawString("IDFC FIRST", [System.Drawing.Font]::new("Arial", 17, [System.Drawing.FontStyle]::Bold), $text, 88, 36)
      $g.DrawString("Bank", [System.Drawing.Font]::new("Arial", 17, [System.Drawing.FontStyle]::Bold), $text, 88, 57)
    }
    "indusind" {
      $g.DrawString("if", [System.Drawing.Font]::new("Arial", 27, [System.Drawing.FontStyle]::Bold), $text, 38, 36)
      $g.DrawString("IndusInd Bank", [System.Drawing.Font]::new("Arial", 21, [System.Drawing.FontStyle]::Italic), $text, 82, 41)
    }
    "bob" {
      $g.DrawString("B", [System.Drawing.Font]::new("Arial", 31, [System.Drawing.FontStyle]::Italic), $text, 38, 35)
      $g.DrawString("Bank of Baroda", [System.Drawing.Font]::new("Arial", 18, [System.Drawing.FontStyle]::Italic), $text, 78, 43)
    }
    "federal" {
      $g.DrawString("FEDERAL BANK", [System.Drawing.Font]::new("Arial", 19, [System.Drawing.FontStyle]::Bold -bor [System.Drawing.FontStyle]::Italic), $text, 36, 38)
      $g.DrawString("YOUR PERFECT BANKING PARTNER", $fontSmall, $text, 36, 65)
    }
    "yes" {
      $g.FillEllipse($white, 39, 38, 34, 34)
      $g.DrawString("Y", [System.Drawing.Font]::new("Arial", 21, [System.Drawing.FontStyle]::Bold), (New-Brush "#dc2626"), 47, 40)
      $g.DrawString("YES BANK", $fontBold, $text, 84, 40)
    }
    "indian" {
      $g.DrawString("A", [System.Drawing.Font]::new("Arial", 26, [System.Drawing.FontStyle]::Italic), $text, 38, 38)
      $g.DrawString("Indian Bank", [System.Drawing.Font]::new("Arial", 19, [System.Drawing.FontStyle]::Bold), $text, 78, 42)
    }
    default { $g.DrawString($name, $fontBold, $text, 36, 38) }
  }

  $g.DrawString("C R E D I T   C A R D", $fontCredit, $text, 455, 43)
}

function New-Card($key, $name, $colors, $accent, $pattern, $fileName) {
  $w = 640
  $h = 360
  $bmp = [System.Drawing.Bitmap]::new($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $rect = [System.Drawing.Rectangle]::new(0, 0, $w, $h)
  $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new($rect, [System.Drawing.ColorTranslator]::FromHtml($colors[0]), [System.Drawing.ColorTranslator]::FromHtml($colors[2]), 35)
  $blend = [System.Drawing.Drawing2D.ColorBlend]::new()
  $blend.Positions = @(0, 0.52, 1)
  $blend.Colors = @([System.Drawing.ColorTranslator]::FromHtml($colors[0]), [System.Drawing.ColorTranslator]::FromHtml($colors[1]), [System.Drawing.ColorTranslator]::FromHtml($colors[2]))
  $brush.InterpolationColors = $blend
  $g.FillRectangle($brush, $rect)

  Draw-CardPattern $g $pattern $accent $w $h
  Draw-Logo $g $key $name $accent "#ffffff"

  $borderPen = New-Pen "#ffffff" 2
  $borderPen.Color = [System.Drawing.Color]::FromArgb(55, 255, 255, 255)
  $g.DrawRectangle($borderPen, 2, 2, $w - 4, $h - 4)

  $path = Join-Path $outDir $fileName
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

$cards = @(
  @{ key="hdfc"; name="HDFC BANK"; colors=@("#063a9c","#08245f","#06143a"); accent="#38bdf8"; pattern="wave"; file="hdfc.png" },
  @{ key="icici"; name="ICICI Bank"; colors=@("#9b1010","#7a0808","#4a0606"); accent="#ef4444"; pattern="diagonal"; file="icici.png" },
  @{ key="sbi"; name="SBI"; colors=@("#9f1b96","#5b1677","#2e0f54"); accent="#7c3aed"; pattern="rings"; file="sbi.png" },
  @{ key="axis"; name="AXIS BANK"; colors=@("#b5164b","#84133c","#4a0b23"); accent="#e11d48"; pattern="diagonal"; file="axis.png" },
  @{ key="kotak"; name="kotak"; colors=@("#4c1d95","#2e1065","#160532"); accent="#7c3aed"; pattern="dots"; file="kotak.png" },
  @{ key="pnb"; name="pnb"; colors=@("#a20c0c","#780707","#3f0505"); accent="#ef4444"; pattern="wave"; file="pnb.png" },
  @{ key="idfc"; name="IDFC FIRST Bank"; colors=@("#0b49b8","#082b78","#06153f"); accent="#38bdf8"; pattern="grid"; file="idfc.png" },
  @{ key="indusind"; name="IndusInd Bank"; colors=@("#fb6d12","#ea580c","#b93806"); accent="#fde68a"; pattern="wave"; file="indusind.png" },
  @{ key="bob"; name="Bank of Baroda"; colors=@("#123b8f","#08245f","#041430"); accent="#38bdf8"; pattern="wave"; file="bank-of-baroda.png" },
  @{ key="federal"; name="Federal Bank"; colors=@("#137d3a","#075423","#032914"); accent="#22c55e"; pattern="wave"; file="federal.png" },
  @{ key="yes"; name="YES BANK"; colors=@("#1167e8","#0b45c6","#05266f"); accent="#60a5fa"; pattern="grid"; file="yes.png" },
  @{ key="indian"; name="Indian Bank"; colors=@("#f97316","#ea580c","#c2410c"); accent="#fed7aa"; pattern="rings"; file="indian.png" },
  @{ key="default"; name="Credit Card"; colors=@("#334155","#1e293b","#0f172a"); accent="#38bdf8"; pattern="wave"; file="default.png" }
)

foreach ($card in $cards) {
  New-Card $card.key $card.name $card.colors $card.accent $card.pattern $card.file
}
