# UIA locates the disposable process's dialog; Win32 drives its classic controls.
param(
    [Parameter(Mandatory)][string]$RunRoot,
    [Parameter(Mandatory)][string]$Repository,
    [Parameter(Mandatory)][int]$ApplicationId,
    [Parameter(Mandatory)][ValidateSet('Export saved Ascension records', 'Preview an Ascension export', 'Export an Ascension recovery copy')][string]$Title,
    [ValidateSet('Inspect', 'Select', 'Cancel')][string]$Action = 'Inspect',
    [string]$SelectedPath
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class NativeDialogControls {
    public delegate bool Visitor(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, Visitor visitor, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder value, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder value, int length);
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", ExactSpelling=true)]
    private static extern IntPtr SendKey(IntPtr hwnd, uint message, IntPtr wparam, IntPtr lparam, uint flags, uint timeout, out IntPtr result);
    public static void TypePath(IntPtr hwnd, string path) {
        // WM_SETTEXT can change the visible text while leaving the shell's
        // cached Save destination untouched. Use the actual edit event path.
        IntPtr result;
        if (SendKey(hwnd, 0x00B1, IntPtr.Zero, (IntPtr)(-1), 2, 2000, out result) == IntPtr.Zero)
            throw new InvalidOperationException("Cannot select the dialog file name.");
        foreach (char c in path) {
            if (SendKey(hwnd, 0x0102, (IntPtr)(int)c, (IntPtr)1, 2, 2000, out result) == IntPtr.Zero)
                throw new InvalidOperationException("Cannot type the dialog file name.");
        }
    }
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet=CharSet.Unicode, ExactSpelling=true)]
    private static extern IntPtr ReadText(IntPtr hwnd, uint message, IntPtr capacity, [Out] StringBuilder text, uint flags, uint timeout, out IntPtr result);
    public static string FileName(IntPtr hwnd) {
        var text = new StringBuilder(32768);
        IntPtr result;
        if (ReadText(hwnd, 0x000D, (IntPtr)text.Capacity, text, 2, 2000, out result) == IntPtr.Zero)
            throw new InvalidOperationException("Cannot verify the dialog file name.");
        return text.ToString();
    }
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wparam, IntPtr lparam);
}
'@
$root = [IO.Path]::GetFullPath($RunRoot)
$artifacts = [IO.Path]::GetFullPath((Join-Path $Repository '.artifacts')) + '\'
if (!$root.StartsWith($artifacts, [StringComparison]::OrdinalIgnoreCase)) { throw 'Run directory must be inside repository artifacts.' }
$configuration = Get-Content -LiteralPath (Join-Path $root 'tauri.conf.json') -Raw | ConvertFrom-Json
if ($configuration.identifier -notmatch '^io\.ascension\.verification\.r[0-9a-f]{32}$' -or
    ![string]::Equals($configuration.app.appDirectoriesOverride, (Join-Path $root 'profile'), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Expected an isolated verification configuration.'
}
if ($SelectedPath) {
    $SelectedPath = [IO.Path]::GetFullPath($SelectedPath)
    if (!$SelectedPath.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Selected files must stay inside this disposable run.'
    }
}
$expectedExe = Join-Path $root 'installed\ascension.exe'
$process = Get-Process -Id $ApplicationId -ErrorAction Stop
if (![string]::Equals($process.Path, $expectedExe, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Refusing to automate a process outside the disposable installation.'
}
$condition = [System.Windows.Automation.AndCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $ApplicationId),
    [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, $Title)
)
$deadline = [DateTime]::UtcNow.AddSeconds(15)
$dialog = $null
while (!$dialog -and [DateTime]::UtcNow -lt $deadline) {
    $windows = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $condition)
    if ($windows.Count -gt 1) { throw 'Ambiguous native dialog.' }
    if ($windows.Count -eq 1) { $dialog = $windows[0] } else { Start-Sleep -Milliseconds 100 }
}
if (!$dialog) { throw 'Expected native dialog did not appear.' }
if ($dialog.Current.ClassName -ne '#32770') { throw 'Expected a Windows common dialog.' }
$nativeControls = [Collections.Generic.List[object]]::new()
$visitor = [NativeDialogControls+Visitor]{ param($handle, $unused)
    $class = [Text.StringBuilder]::new(256)
    [void][NativeDialogControls]::GetClassName($handle, $class, $class.Capacity)
    $label = [Text.StringBuilder]::new(256)
    if ($class.ToString() -eq 'Button') { [void][NativeDialogControls]::GetWindowText($handle, $label, $label.Capacity) }
    $nativeControls.Add([PSCustomObject]@{ handle=$handle; class=$class.ToString(); id=[NativeDialogControls]::GetDlgCtrlID($handle); label=$label.ToString(); visible=[NativeDialogControls]::IsWindowVisible($handle); enabled=[NativeDialogControls]::IsWindowEnabled($handle) })
    return $true
}
$buttonId = if ($Action -eq 'Cancel') { 2 } else { 1 }
function Assert-Control([IntPtr]$Handle) {
    [uint32]$owner = 0
    [void][NativeDialogControls]::GetWindowThreadProcessId($Handle, [ref]$owner)
    if ($owner -ne $ApplicationId -or ![NativeDialogControls]::IsChild([IntPtr]$dialog.Current.NativeWindowHandle, $Handle)) {
        throw 'Native control no longer belongs to the isolated dialog.'
    }
}
# The dialog and its button can appear before the shell creates the file-name
# control. Wait on this same dialog within the original deadline, before typing.
$editId = if ($Title -eq 'Preview an Ascension export') { 1148 } else { 1001 }
while ($true) {
    $nativeControls.Clear()
    [void][NativeDialogControls]::EnumChildWindows([IntPtr]$dialog.Current.NativeWindowHandle, $visitor, [IntPtr]::Zero)
    if ($Action -eq 'Inspect') {
        $nativeControls | ConvertTo-Json -Depth 3
        [PSCustomObject]@{ dialog = $dialog.Current.Name; class = $dialog.Current.ClassName; handle = $dialog.Current.NativeWindowHandle } | ConvertTo-Json
        exit
    }
    $button = @($nativeControls | Where-Object { $_.class -eq 'Button' -and $_.id -eq $buttonId -and $_.visible -and $_.enabled })
    $edit = @($nativeControls | Where-Object { $_.class -eq 'Edit' -and $_.id -eq $editId -and $_.visible -and $_.enabled })
    if ($button.Count -gt 1 -or ($Action -eq 'Select' -and $edit.Count -gt 1)) {
        throw 'Ambiguous native dialog controls.'
    }
    if ($button.Count -eq 1 -and ($Action -eq 'Cancel' -or $edit.Count -eq 1)) { break }
    if ([DateTime]::UtcNow -ge $deadline) { throw 'Native dialog controls did not become ready.' }
    Start-Sleep -Milliseconds 50
}
if ($Action -eq 'Select') {
    if (!$SelectedPath) { throw 'A disposable file path is required.' }
    # A newly visible Save dialog can still be setting its default filename.
    # Identify the field by its expected initial value and read it back across
    # multiple UI message turns. Never approve an unverified destination.
    $handle = $edit[0].handle
    Assert-Control $handle
    if ($editId -eq 1001) {
        $defaultName = if ($Title -eq 'Export saved Ascension records') { 'ascension-records' } else { 'ascension-recovery' }
        while ([NativeDialogControls]::FileName($handle) -notin @($defaultName, "$defaultName.json")) {
            if ([DateTime]::UtcNow -ge $deadline) { throw 'Save dialog did not initialize the expected file name.' }
            Start-Sleep -Milliseconds 50
            Assert-Control $handle
        }
    }
    $verified = $false
    for ($attempt = 0; $attempt -lt 3 -and !$verified; $attempt++) {
        Assert-Control $handle
        [NativeDialogControls]::TypePath($handle, $SelectedPath)
        Start-Sleep -Milliseconds 150
        Assert-Control $handle
        $verified = [NativeDialogControls]::FileName($handle) -ceq $SelectedPath
    }
    if (!$verified) { throw 'File name changed before confirmation. Refusing to continue.' }
}
Assert-Control $button[0].handle
if (![NativeDialogControls]::PostMessage($button[0].handle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)) {
    throw 'Could not activate the native dialog button.'
}
[PSCustomObject]@{ dialog=$Title; action=$Action; button=$button[0].label; process=$ApplicationId } | ConvertTo-Json -Compress
