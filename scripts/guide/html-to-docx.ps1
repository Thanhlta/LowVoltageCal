# Chuyển HTML hướng dẫn sang .docx bằng Microsoft Word (COM).
# Chạy từ scripts/build-docs-pdf.mjs --word. Tham số: <html> <docx> <chữ chân trang>
param([string]$Html, [string]$Docx, [string]$FooterText)
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($Html, $false, $true)
  # nhúng ảnh vào file (HTML chỉ liên kết ảnh)
  foreach ($s in @($doc.InlineShapes)) {
    if ($s.LinkFormat -ne $null) { $s.LinkFormat.SavePictureWithDocument = $true; $s.LinkFormat.BreakLink() }
  }
  # khổ A4, lề 18/15 mm, chế độ Print Layout
  $mm = 2.8346
  $ps = $doc.PageSetup
  $ps.PaperSize = 7
  $ps.TopMargin = 18 * $mm; $ps.BottomMargin = 18 * $mm; $ps.LeftMargin = 15 * $mm; $ps.RightMargin = 15 * $mm
  $doc.ActiveWindow.View.Type = 3
  # mục lục tự động (Heading 1-2) tại vị trí [[TOC]]
  $r = $doc.Content
  if ($r.Find.Execute('[[TOC]]')) {
    $r.Text = ''
    $toc = $doc.TablesOfContents.Add($r, $true, 1, 2)
    $toc.Update()
  }
  # chân trang: tên tài liệu + số trang
  $f = $doc.Sections.Item(1).Footers.Item(1)
  $f.Range.Text = $FooterText + "`t`tTrang "
  $f.Range.Font.Size = 8
  $f.Range.Font.Color = 0x555555
  $end = $f.Range
  $end.Collapse(0)
  $end.Fields.Add($end, 33) | Out-Null
  $doc.Fields.Update() | Out-Null
  $doc.SaveAs2($Docx, 16)
  $doc.Close($false)
} finally {
  $word.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
