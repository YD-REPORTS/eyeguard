@echo off
rem Eye Guard for Windows - double-click to install. https://eyeguard-lyart.vercel.app
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText('%~f0',[Text.Encoding]::UTF8); $i=$s.IndexOf('#==EYEGUARD'+'==PS==#'); $t=Join-Path ([IO.Path]::GetTempPath()) 'eyeguard-setup.ps1'; [IO.File]::WriteAllText($t,$s.Substring($i),(New-Object Text.UTF8Encoding $true)); $q=[char]34; Start-Process powershell -Verb RunAs -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File '+$q+$t+$q)"
exit /b
#==EYEGUARD==PS==#
# Eye Guard למחשב Windows
# אותו סינון כמו בטלפון: שרת DNS מסנן (CleanBrowsing), חיפוש בטוח בדפדפנים, וחסימת אתרי הימורים / רשתות חברתיות.
# משימה מתוזמנת (SYSTEM) רצה כל 2 דקות: מחזירה את הסינון אם מישהו שינה, ומסנכרנת עם הטלפון של ההורה אם המחשב מחובר.
# מצבים: בלי פרמטרים = חלון (דורש מנהל). -Guard = המשימה המתוזמנת.
param([switch]$Guard)

$Version = "1.0.1"
$ErrorActionPreference = "Stop"
$Dir = if ($env:EYEGUARD_DIR) { $env:EYEGUARD_DIR } else { Join-Path $env:ProgramData "EyeGuard" }
$CfgPath = Join-Path $Dir "config.json"
$Installed = Join-Path $Dir "eyeguard.ps1"
$TaskName = "EyeGuard"
$SB = "https://mzxbpuyiglllgzecdwrz.supabase.co"
$KEY = "sb_publishable_Xr6-_nWGcR3zxkROMi163A_xItkSLnZ"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$LevelNames = @{ 1 = "רמה 1: עירום"; 2 = "רמה 2: + הלבשה תחתונה, חיפוש בטוח ויוטיוב מוגבל"; 3 = "רמה 3: + רשתות חברתיות ויוטיוב" }
$DnsFamily = @("185.228.168.168", "185.228.169.168", "2a0d:2a00:1::", "2a0d:2a00:2::")
$DnsAdult = @("185.228.168.10", "185.228.169.11", "2a0d:2a00:1::1", "2a0d:2a00:2::1")
$Gambling = @("bet365.com", "1xbet.com", "betway.com", "bwin.com", "pokerstars.com", "888casino.com", "888poker.com",
    "888sport.com", "888.com", "williamhill.com", "unibet.com", "stake.com", "parimatch.com", "melbet.com", "mostbet.com",
    "22bet.com", "betfair.com", "winner.co.il", "pokerstars.net", "casino.com", "leovegas.com", "betsson.com",
    "draftkings.com", "fanduel.com", "bovada.lv", "roobet.com", "rollbit.com", "bc.game", "1win.com", "pin-up.casino")
$Social = @("instagram.com", "tiktok.com", "facebook.com", "fb.com", "fb.watch", "snapchat.com", "twitter.com", "x.com",
    "reddit.com", "redd.it", "t.me", "telegram.org", "web.telegram.org", "youtube.com", "youtu.be", "threads.net", "threads.com")

# ---------- הגדרות ----------
function Load-Cfg {
    if (Test-Path $CfgPath) { return Get-Content $CfgPath -Raw -Encoding UTF8 | ConvertFrom-Json }
    return $null
}
function Save-Cfg($c) {
    if (-not (Test-Path $Dir)) { New-Item -ItemType Directory -Path $Dir | Out-Null }
    $json = $c | ConvertTo-Json -Depth 5
    [IO.File]::WriteAllText($CfgPath, $json, (New-Object Text.UTF8Encoding $false))
}
function Set-Prop($o, $name, $value) {
    if ($o.PSObject.Properties[$name]) { $o.$name = $value } else { $o | Add-Member -NotePropertyName $name -NotePropertyValue $value }
}
function Get-Prop($o, $name) { if ($o -and $o.PSObject.Properties[$name]) { return $o.$name } return $null }

function Now-Ms { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function Parse-Ms($s) {
    if (-not $s) { return 0 }
    if ($s -is [DateTime]) { return ([DateTimeOffset]$s.ToUniversalTime()).ToUnixTimeMilliseconds() }
    return [DateTimeOffset]::Parse([string]$s, [Globalization.CultureInfo]::InvariantCulture).ToUnixTimeMilliseconds()
}

function Effective-Level($c) {
    $base = [int](Get-Prop $c "level")
    if ($base -lt 1) { $base = 2 }
    $until = [long](Get-Prop $c "drop_until")
    $drop = [int](Get-Prop $c "drop_level")
    if ($until -gt (Now-Ms) -and $drop -ge 1) { return $drop }
    return $base
}

# ---------- סיסמה (אותו פורמט כמו בטלפון: sha256 של מלח+סיסמה, בהקסה) ----------
function Hex([byte[]]$b) { ($b | ForEach-Object { $_.ToString("x2") }) -join "" }
function Hash-Pin($salt, $pin) {
    $sha = [Security.Cryptography.SHA256]::Create()
    return Hex ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($salt + $pin)))
}
function New-PinRecord($pin) {
    $b = New-Object byte[] 16
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    $salt = Hex $b
    return @{ s = $salt; h = (Hash-Pin $salt $pin) }
}
function Check-Pin($c, $pin) {
    $s = Get-Prop $c "rpin_s"; $h = Get-Prop $c "rpin_h"   # סיסמה מרחוק קודמת לסיסמה המקומית
    if (-not $s) { $s = Get-Prop $c "pin_s"; $h = Get-Prop $c "pin_h" }
    if (-not $s) { return $true }
    return (Hash-Pin $s $pin) -eq $h
}
function Is-Unlocked($c) { return ([long](Get-Prop $c "unlock_until")) -gt (Now-Ms) }

# ---------- שרת ----------
function Sb($path, $body, $bearer) {
    $h = @{ apikey = $KEY }
    if ($bearer) { $h.Authorization = "Bearer $bearer" }
    $json = if ($body -is [string]) { $body } else { $body | ConvertTo-Json -Depth 5 -Compress }
    try {
        return Invoke-RestMethod -Method Post -Uri ($SB + $path) -Headers $h -ContentType "application/json; charset=utf-8" `
            -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 20
    } catch {
        $msg = $_.ErrorDetails.Message
        if (-not $msg) { $msg = $_.Exception.Message }
        $code = 0
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        throw "HTTP $code $msg"
    }
}
function Get-Token($c) {
    $exp = [long](Get-Prop $c "expires")
    if ((Get-Prop $c "access") -and (Now-Ms) -lt ($exp - 60000)) { return $c.access }
    $r = $null
    if (Get-Prop $c "refresh") {
        try { $r = Sb "/auth/v1/token?grant_type=refresh_token" @{ refresh_token = $c.refresh } $null }
        catch { if ("$_" -notmatch "HTTP 400") { throw } }
    }
    if (-not $r) { $r = Sb "/auth/v1/signup" "{}" $null }
    Set-Prop $c "access" $r.access_token
    Set-Prop $c "refresh" $r.refresh_token
    Set-Prop $c "expires" ((Now-Ms) + [long]$r.expires_in * 1000)
    Set-Prop $c "uid" $r.user.id
    Save-Cfg $c
    return $r.access_token
}
function Rpc($c, $name, $body) { Sb "/rest/v1/rpc/$name" $body (Get-Token $c) }

function Apply-Row($c, $row) {
    Set-Prop $c "level" ([int]$row.base_level)
    Set-Prop $c "gambling" ([bool]$row.gambling)
    Set-Prop $c "drop_level" ([int]$row.drop_level)
    Set-Prop $c "drop_until" (Parse-Ms $row.drop_until)
    Set-Prop $c "unlock_until" (Parse-Ms $row.unlock_until)
    if ($row.pin -and $row.pin.s) { Set-Prop $c "rpin_s" $row.pin.s; Set-Prop $c "rpin_h" $row.pin.h }
    if ($row.name) { Set-Prop $c "name" $row.name }
}

function Pair($c, $code) {
    try {
        $row = Rpc $c "claim_pair_code" @{ p_code = $code.Trim(); p_name = $c.name; p_level = (Effective-Level $c); p_gambling = [bool]$c.gambling }
    } catch {
        $m = "$_"
        if ($m -match "bad code") { throw "הקוד שגוי או שפג תוקפו. צרו קוד חדש בטלפון של ההורה." }
        if ($m -match "same phone") { throw "המחשב הזה כבר מחובר כמחשב של ההורה. את הקוד מקלידים במחשב שרוצים להגן עליו." }
        throw "החיבור נכשל: $m"
    }
    Set-Prop $c "paired" $true
    Apply-Row $c $row
    Save-Cfg $c
}

function Sync($c) {
    if (-not (Get-Prop $c "paired")) { return }
    $row = Rpc $c "child_sync" @{
        p_level = [int]$c.level; p_gambling = [bool]$c.gambling; p_drop_level = 1; p_drop_until = $null
        p_changed_at = "1970-01-01T00:00:01Z"   # המחשב אף פעם לא משנה הגדרות בשרת, רק מקבל
        p_version = "Windows $Version"; p_problem = (Problems $c)
    }
    if (-not $row -or -not $row.child_id) {   # ההורה ניתק את המחשב
        Set-Prop $c "paired" $false
        Set-Prop $c "unlock_until" 0
        foreach ($k in "rpin_s", "rpin_h") { $c.PSObject.Properties.Remove($k) }
    } else { Apply-Row $c $row }
    Set-Prop $c "last_sync" (Now-Ms)
    Save-Cfg $c
}

# ---------- הסינון עצמו ----------
function Want-Dns($c) { if ((Effective-Level $c) -ge 2) { $DnsFamily } else { $DnsAdult } }
function Adapters { Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq "Up" } }
function Dns-Ok($c) {
    $want = @(Want-Dns $c)
    foreach ($a in Adapters) {
        $have = @(Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | ForEach-Object { $_.ServerAddresses })
        foreach ($x in $have) { if ($want -notcontains $x) { return $false } }
        if ($have.Count -eq 0) { return $false }
    }
    return $true
}
function Problems($c) { if (Dns-Ok $c) { "" } else { "dns" } }

$Chromium = @("HKLM:\SOFTWARE\Policies\Google\Chrome", "HKLM:\SOFTWARE\Policies\Microsoft\Edge", "HKLM:\SOFTWARE\Policies\BraveSoftware\Brave")
$Firefox = "HKLM:\SOFTWARE\Policies\Mozilla\Firefox"

function Set-Reg($path, $name, $value, $type) {
    if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
    New-ItemProperty -Path $path -Name $name -Value $value -PropertyType $type -Force | Out-Null
}
function Set-List($path, $items) {
    if (Test-Path $path) { Remove-Item $path -Recurse -Force }
    if ($items.Count -eq 0) { return }
    New-Item -Path $path -Force | Out-Null
    $i = 1
    foreach ($x in $items) { New-ItemProperty -Path $path -Name "$i" -Value $x -PropertyType String -Force | Out-Null; $i++ }
}

function Apply($c) {
    $level = Effective-Level $c
    # 1. DNS מסנן בכל חיבורי הרשת
    if (-not (Dns-Ok $c)) {
        $want = Want-Dns $c
        foreach ($a in Adapters) { Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ServerAddresses $want }
        Clear-DnsClientCache
    }
    # 2. הדפדפנים: בלי "DNS מאובטח" שעוקף את הסינון, חיפוש בטוח, ורשימת אתרים חסומים
    $block = @()
    if ($c.gambling) { $block += $Gambling }
    if ($level -ge 3) { $block += $Social }
    foreach ($p in $Chromium) {
        Set-Reg $p "DnsOverHttpsMode" "off" String
        Set-Reg $p "ForceGoogleSafeSearch" 1 DWord
        Set-Reg $p "ForceBingSafeSearch" 2 DWord
        Set-Reg $p "ForceYouTubeRestrict" ([int]($level -ge 2)) DWord
        Set-List "$p\URLBlocklist" $block
    }
    Set-Reg "$Firefox\DNSOverHTTPS" "Enabled" 0 DWord
    Set-Reg "$Firefox\DNSOverHTTPS" "Locked" 1 DWord
    Set-List "$Firefox\WebsiteFilter\Block" @($block | ForEach-Object { "*://*.$_/*"; "*://$_/*" })
}

function Remove-All {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    foreach ($a in Adapters) { Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ResetServerAddresses }
    Clear-DnsClientCache
    foreach ($p in $Chromium) {
        foreach ($n in "DnsOverHttpsMode", "ForceGoogleSafeSearch", "ForceBingSafeSearch", "ForceYouTubeRestrict") {
            Remove-ItemProperty -Path $p -Name $n -ErrorAction SilentlyContinue
        }
        if (Test-Path "$p\URLBlocklist") { Remove-Item "$p\URLBlocklist" -Recurse -Force }
    }
    if (Test-Path "$Firefox\DNSOverHTTPS") { Remove-Item "$Firefox\DNSOverHTTPS" -Recurse -Force }
    if (Test-Path "$Firefox\WebsiteFilter") { Remove-Item "$Firefox\WebsiteFilter" -Recurse -Force }
    Remove-Item (Shortcut-Path) -Force -ErrorAction SilentlyContinue
}

# ---------- התקנה ----------
function Shortcut-Path { Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs\Eye Guard.lnk" }

function Install-Files {
    if (-not (Test-Path $Dir)) { New-Item -ItemType Directory -Path $Dir | Out-Null }
    if ($PSCommandPath -ne $Installed) { Copy-Item $PSCommandPath $Installed -Force }
    # רק המערכת ומנהלים יכולים לקרוא ולשנות (בקובץ ההגדרות יש את מפתח החיבור)
    icacls $Dir /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" | Out-Null
    $ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    $act = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Installed`" -Guard"
    $t1 = New-ScheduledTaskTrigger -AtStartup
    $t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 2)
    $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
    $pr = New-ScheduledTaskPrincipal -UserId "S-1-5-18" -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $TaskName -Action $act -Trigger $t1, $t2 -Settings $set -Principal $pr -Force | Out-Null
    # קיצור דרך בתפריט התחל (פותח את החלון כמנהל)
    $w = New-Object -ComObject WScript.Shell
    $lnk = $w.CreateShortcut((Shortcut-Path))
    $lnk.TargetPath = $ps
    $lnk.Arguments = "-NoProfile -WindowStyle Hidden -Command `"Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \`"$Installed\`"'`""
    $lnk.IconLocation = "$env:SystemRoot\System32\imageres.dll,73"
    $lnk.Save()
}

if ($env:EYEGUARD_TEST -eq "1") { return }   # לבדיקות: רק טוען את הפונקציות

# ---------- המשימה המתוזמנת ----------
if ($Guard) {
    $c = Load-Cfg
    if (-not $c) { exit 0 }
    try { Sync $c; Set-Prop $c "last_error" "" } catch { Set-Prop $c "last_error" "$_".Substring(0, [Math]::Min(200, "$_".Length)) }
    Apply $c
    Save-Cfg $c
    exit 0
}

# ---------- חלון ----------
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$Blue = [Drawing.Color]::FromArgb(31, 95, 168); $Dark = [Drawing.Color]::FromArgb(18, 63, 115)
$Font = New-Object Drawing.Font("Segoe UI", 11)

$form = New-Object Windows.Forms.Form
$form.Text = "Eye Guard למחשב"; $form.RightToLeft = "Yes"; $form.RightToLeftLayout = $true
$form.Size = New-Object Drawing.Size(560, 640); $form.StartPosition = "CenterScreen"; $form.Font = $Font
$form.BackColor = [Drawing.Color]::FromArgb(242, 245, 250); $form.FormBorderStyle = "FixedDialog"; $form.MaximizeBox = $false
$panel = New-Object Windows.Forms.FlowLayoutPanel
$panel.Dock = "Fill"; $panel.FlowDirection = "TopDown"; $panel.WrapContents = $false; $panel.AutoScroll = $true
$panel.Padding = New-Object Windows.Forms.Padding(18); $panel.RightToLeft = "Yes"
$form.Controls.Add($panel)
$W = 490

function Clear-Ui { $panel.Controls.Clear() }
function Add-Label($text, $size = 11, $bold = $false, $color = $null) {
    $l = New-Object Windows.Forms.Label
    $l.Text = $text; $l.AutoSize = $true; $l.MaximumSize = New-Object Drawing.Size($W, 0)
    $style = if ($bold) { [Drawing.FontStyle]::Bold } else { [Drawing.FontStyle]::Regular }
    $l.Font = New-Object Drawing.Font("Segoe UI", $size, $style)
    if ($color) { $l.ForeColor = $color }
    $l.Margin = New-Object Windows.Forms.Padding(0, 6, 0, 4)
    $panel.Controls.Add($l); return $l
}
function Add-Button($text, $primary, $onClick) {
    $b = New-Object Windows.Forms.Button
    $b.Text = $text; $b.Width = $W; $b.Height = 44; $b.FlatStyle = "Flat"; $b.FlatAppearance.BorderSize = 0
    $b.Font = New-Object Drawing.Font("Segoe UI", 11, [Drawing.FontStyle]::Bold)
    if ($primary) { $b.BackColor = $Blue; $b.ForeColor = [Drawing.Color]::White }
    else { $b.BackColor = [Drawing.Color]::FromArgb(232, 240, 250); $b.ForeColor = $Dark }
    $b.Margin = New-Object Windows.Forms.Padding(0, 6, 0, 2)
    $b.Add_Click($onClick)
    $panel.Controls.Add($b); return $b
}
function Add-Text($hint, $password = $false) {
    Add-Label $hint 10 | Out-Null
    $t = New-Object Windows.Forms.TextBox
    $t.Width = $W; if ($password) { $t.UseSystemPasswordChar = $true }
    $panel.Controls.Add($t); return $t
}
function Msg($text, $icon = "Information") { [Windows.Forms.MessageBox]::Show($form, $text, "Eye Guard", "OK", $icon, "Button1", "RtlReading, RightAlign") | Out-Null }

function Ask-Pin($c) {
    if (Is-Unlocked $c) { return $true }
    $d = New-Object Windows.Forms.Form
    $d.Text = "סיסמה"; $d.RightToLeft = "Yes"; $d.RightToLeftLayout = $true; $d.Font = $Font
    $d.Size = New-Object Drawing.Size(360, 190); $d.StartPosition = "CenterParent"; $d.FormBorderStyle = "FixedDialog"
    $l = New-Object Windows.Forms.Label; $l.Text = "מקישים את הסיסמה:"; $l.AutoSize = $true; $l.Location = New-Object Drawing.Point(16, 14)
    $t = New-Object Windows.Forms.TextBox; $t.UseSystemPasswordChar = $true; $t.Width = 300; $t.Location = New-Object Drawing.Point(16, 44)
    $ok = New-Object Windows.Forms.Button; $ok.Text = "אישור"; $ok.DialogResult = "OK"; $ok.Location = New-Object Drawing.Point(16, 88); $ok.Width = 100
    $d.Controls.AddRange(@($l, $t, $ok)); $d.AcceptButton = $ok
    if ($d.ShowDialog($form) -ne "OK") { return $false }
    if (Check-Pin $c $t.Text) { return $true }
    Msg "הסיסמה שגויה." "Warning"; return $false
}

function Show-Setup {
    Clear-Ui
    Add-Label "Eye Guard למחשב" 18 $true $Dark | Out-Null
    Add-Label "מסנן אתרים לא ראויים במחשב הזה: שרת סינון, חיפוש בטוח, וחסימת אתרי הימורים. ההגנה חוזרת לבד אם מישהו מנסה לכבות אותה." | Out-Null
    Add-Label "⚠ חשוב: מי שמשתמש במחשב צריך משתמש Windows רגיל (לא מנהל). אחרת הוא יכול להסיר הכול." 10 $false ([Drawing.Color]::FromArgb(138, 75, 0)) | Out-Null
    $name = Add-Text "שם (יופיע אצל ההורה):"; $name.Text = $env:COMPUTERNAME
    $code = Add-Text "קוד חיבור מהטלפון של ההורה (6 ספרות). לא חובה - אפשר להשאיר ריק:"
    Add-Label "רמת סינון (אם מחברים להורה - ההורה יקבע):" 10 | Out-Null
    $lvl = New-Object Windows.Forms.ComboBox; $lvl.DropDownStyle = "DropDownList"; $lvl.Width = $W
    1..3 | ForEach-Object { [void]$lvl.Items.Add($LevelNames[$_]) }; $lvl.SelectedIndex = 1
    $panel.Controls.Add($lvl)
    $gam = New-Object Windows.Forms.CheckBox; $gam.Text = "חסום גם אתרי הימורים"; $gam.Checked = $true; $gam.AutoSize = $true
    $panel.Controls.Add($gam)
    $p1 = Add-Text "סיסמה (לפחות 4 ספרות) - כדי שאי אפשר יהיה להסיר בלעדיה:" $true
    $p2 = Add-Text "שוב, לאימות:" $true
    Add-Button "התקן" $true {
        if ($p1.Text.Length -lt 4 -or $p1.Text -notmatch '^\d+$') { Msg "הסיסמה צריכה להיות לפחות 4 ספרות." "Warning"; return }
        if ($p1.Text -ne $p2.Text) { Msg "הסיסמאות לא זהות." "Warning"; return }
        $form.Cursor = "WaitCursor"
        try {
            $rec = New-PinRecord $p1.Text
            $c = [pscustomobject]@{ name = $name.Text.Trim(); level = $lvl.SelectedIndex + 1; gambling = $gam.Checked
                pin_s = $rec.s; pin_h = $rec.h; paired = $false }
            Install-Files
            Save-Cfg $c
            if ($code.Text.Trim()) {
                try { Pair $c $code.Text } catch { Msg ("ההגנה הותקנה, אבל החיבור להורה נכשל:`n" + $_.Exception.Message) "Warning" }
            }
            Apply $c; Save-Cfg $c
            Msg "✅ ההגנה מותקנת ופועלת."
            Show-Status
        } catch { Msg ("ההתקנה נכשלה:`n" + $_.Exception.Message) "Error" }
        finally { $form.Cursor = "Default" }
    } | Out-Null
}

function Show-Status {
    Clear-Ui
    $c = Load-Cfg
    if (-not $c) { Show-Setup; return }
    $ok = Dns-Ok $c
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    $good = $ok -and $task
    Add-Label ($(if ($good) { "✅ ההגנה פועלת" } else { "⚠ צריך לתקן" })) 18 $true ($(if ($good) { [Drawing.Color]::FromArgb(20, 101, 47) } else { [Drawing.Color]::FromArgb(138, 75, 0) })) | Out-Null
    $lines = @(("שם: " + $c.name), $LevelNames[(Effective-Level $c)],
        $(if ($c.gambling) { "✅ הימורים: חסומים" } else { "⬜ הימורים: לא חסומים" }),
        $(if ($ok) { "✅ שרת סינון: פעיל" } else { "⚠ שרת סינון: לא פעיל (יתוקן תוך 2 דקות)" }),
        $(if ($task) { "✅ שומר ברקע: פעיל" } else { "⚠ שומר ברקע: חסר - לוחצים 'תקן'" }))
    if (Get-Prop $c "paired") {
        $lines += "מחובר לטלפון של ההורה"
        $ls = [long](Get-Prop $c "last_sync")
        if ($ls -gt 0) { $lines += "סנכרון אחרון: " + [DateTimeOffset]::FromUnixTimeMilliseconds($ls).ToLocalTime().ToString("dd/MM HH:mm") }
        if (Get-Prop $c "last_error") { $lines += "⚠ " + $c.last_error }
    }
    if (Is-Unlocked $c) { $lines += "פתוח עד " + [DateTimeOffset]::FromUnixTimeMilliseconds([long]$c.unlock_until).ToLocalTime().ToString("HH:mm") }
    Add-Label ($lines -join "`r`n") 11 | Out-Null
    if (-not $good) { Add-Button "תקן" $true { try { Install-Files; Apply $c; Save-Cfg $c } catch { Msg "$_" "Error" }; Show-Status } | Out-Null }
    if (Get-Prop $c "paired") {
        Add-Button "סנכרן עכשיו" $false { try { Sync $c; Apply $c; Save-Cfg $c } catch { Msg ("הסנכרון נכשל: " + $_.Exception.Message) "Warning" }; Show-Status } | Out-Null
        Add-Label "ההגדרות נקבעות מהטלפון של ההורה (או מהמחשב שלו, בכתובת /control)." 10 | Out-Null
    } else {
        Add-Button "⬆ העלה רמה" $false {
            $l = Effective-Level $c
            if ($l -ge 3) { Msg "זו כבר הרמה הגבוהה ביותר."; return }
            Set-Prop $c "level" ($l + 1); Apply $c; Save-Cfg $c; Show-Status
        } | Out-Null
        Add-Button "⚙ שנה הגדרות (עם סיסמה)" $false { if (Ask-Pin $c) { Show-Settings $c } } | Out-Null
        Add-Button "חבר לטלפון של ההורה" $false { if (Ask-Pin $c) { Show-Pair $c } } | Out-Null
    }
    Add-Button "הסר את ההגנה (עם סיסמה)" $false {
        if (-not (Ask-Pin $c)) { return }
        $sure = [Windows.Forms.MessageBox]::Show($form, "להסיר את ההגנה מהמחשב?", "Eye Guard", "YesNo", "Question", "Button2", "RtlReading, RightAlign")
        if ($sure -ne "Yes") { return }
        try {
            if (Get-Prop $c "paired") { try { Rpc $c "child_report" @{ p_problem = "released" } | Out-Null } catch {} }
            Remove-All
            Remove-Item $Dir -Recurse -Force -ErrorAction SilentlyContinue
            Msg "ההגנה הוסרה."; $form.Close()
        } catch { Msg "$_" "Error" }
    } | Out-Null
}

function Show-Settings($c) {
    Clear-Ui
    Add-Label "⚙ הגדרות" 16 $true $Dark | Out-Null
    $lvl = New-Object Windows.Forms.ComboBox; $lvl.DropDownStyle = "DropDownList"; $lvl.Width = $W
    1..3 | ForEach-Object { [void]$lvl.Items.Add($LevelNames[$_]) }; $lvl.SelectedIndex = [int]$c.level - 1
    $panel.Controls.Add($lvl)
    $gam = New-Object Windows.Forms.CheckBox; $gam.Text = "חסום גם אתרי הימורים"; $gam.Checked = [bool]$c.gambling; $gam.AutoSize = $true
    $panel.Controls.Add($gam)
    $p1 = Add-Text "סיסמה חדשה (להשאיר ריק כדי לא לשנות):" $true
    Add-Button "שמור" $true {
        Set-Prop $c "level" ($lvl.SelectedIndex + 1); Set-Prop $c "gambling" $gam.Checked; Set-Prop $c "drop_until" 0
        if ($p1.Text) {
            if ($p1.Text.Length -lt 4 -or $p1.Text -notmatch '^\d+$') { Msg "הסיסמה צריכה להיות לפחות 4 ספרות." "Warning"; return }
            $r = New-PinRecord $p1.Text; Set-Prop $c "pin_s" $r.s; Set-Prop $c "pin_h" $r.h
        }
        Apply $c; Save-Cfg $c; Show-Status
    } | Out-Null
    Add-Button "חזרה" $false { Show-Status } | Out-Null
}

function Show-Pair($c) {
    Clear-Ui
    Add-Label "חיבור לטלפון של ההורה" 16 $true $Dark | Out-Null
    Add-Label "בטלפון של ההורה: Eye Guard ← מכשירי המשפחה ← חבר טלפון. מקלידים כאן את הקוד שמופיע שם." | Out-Null
    $code = Add-Text "קוד (6 ספרות):"
    Add-Button "חבר" $true {
        $form.Cursor = "WaitCursor"
        try { Pair $c $code.Text; Apply $c; Save-Cfg $c; Msg "✅ מחובר. מעכשיו ההורה קובע את ההגדרות."; Show-Status }
        catch { Msg $_.Exception.Message "Warning" } finally { $form.Cursor = "Default" }
    } | Out-Null
    Add-Button "חזרה" $false { Show-Status } | Out-Null
}

if ($env:EYEGUARD_TEST -eq "ui") { foreach ($s in "Show-Setup", "Show-Status") { & $s; $form.TopMost = $true; $form.Show(); 1..20 | ForEach-Object { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 50 }; Add-Type -Namespace W -Name P -MemberDefinition '[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);' -ErrorAction SilentlyContinue; $bmp = New-Object Drawing.Bitmap($form.Width, $form.Height); $g = [Drawing.Graphics]::FromImage($bmp); $dc = $g.GetHdc(); [void][W.P]::PrintWindow($form.Handle, $dc, 2); $g.ReleaseHdc($dc); $form.Hide(); $bmp.Save((Join-Path $Dir "$s.png")) }; return }
try {
    $existing = Load-Cfg
    # הרצה של קובץ חדש כשכבר מותקן = עדכון של השומר
    if ($existing -and $PSCommandPath -ne $Installed) { Install-Files }
    if ($existing) { Show-Status } else { Show-Setup }
    [void]$form.ShowDialog()
} catch { [Windows.Forms.MessageBox]::Show("$_", "Eye Guard") | Out-Null }
