import { spawnSync } from 'child_process';

export function pickFolder(defaultPath?: string): string | null {
  if (process.platform === 'win32') {
    const selectedPath = defaultPath ? defaultPath.replace(/'/g, "''") : '';
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Select a folder'
$dialog.ShowNewFolderButton = $true
${selectedPath ? `$dialog.SelectedPath = '${selectedPath}'` : ''}
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.SelectedPath
}
`.trim();
    const result = spawnSync('powershell', ['-NoProfile', '-Sta', '-Command', script], {
      encoding: 'utf8',
    });
    const picked = result.stdout?.trim();
    return picked || null;
  }

  if (process.platform === 'darwin') {
    const result = spawnSync(
      'osascript',
      ['-e', 'POSIX path of (choose folder with prompt "Select a folder")'],
      { encoding: 'utf8' },
    );
    const picked = result.stdout?.trim();
    return picked || null;
  }

  const args = ['--file-selection', '--directory'];
  if (defaultPath) args.push('--filename', defaultPath);
  const result = spawnSync('zenity', args, { encoding: 'utf8' });
  const picked = result.stdout?.trim();
  return picked || null;
}

/** Pick an iOS backup folder or Android .ab file. */
export function pickBackup(): string | null {
  if (process.platform === 'win32') {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$folder = New-Object System.Windows.Forms.FolderBrowserDialog
$folder.Description = 'Select an iPhone/iTunes backup folder (or Cancel to pick an Android .ab file)'
$folder.ShowNewFolderButton = $false
if ($folder.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $folder.SelectedPath
  exit 0
}
$file = New-Object System.Windows.Forms.OpenFileDialog
$file.Title = 'Select an Android backup (.ab) file'
$file.Filter = 'Android backup (*.ab)|*.ab|All files (*.*)|*.*'
if ($file.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $file.FileName
}
`.trim();
    const result = spawnSync('powershell', ['-NoProfile', '-Sta', '-Command', script], {
      encoding: 'utf8',
    });
    const picked = result.stdout?.trim();
    return picked || null;
  }

  if (process.platform === 'darwin') {
    const folderResult = spawnSync(
      'osascript',
      ['-e', 'POSIX path of (choose folder with prompt "Select iPhone backup folder (Cancel for .ab file)")'],
      { encoding: 'utf8' },
    );
    const folder = folderResult.stdout?.trim();
    if (folder) return folder;
    const fileResult = spawnSync(
      'osascript',
      [
        '-e',
        'POSIX path of (choose file of type {"ab", "public.data"} with prompt "Select Android .ab backup")',
      ],
      { encoding: 'utf8' },
    );
    return fileResult.stdout?.trim() || null;
  }

  const folderArgs = ['--file-selection', '--directory', '--title=Select iPhone backup folder'];
  const folderResult = spawnSync('zenity', folderArgs, { encoding: 'utf8' });
  const folder = folderResult.stdout?.trim();
  if (folder) return folder;
  const fileResult = spawnSync(
    'zenity',
    ['--file-selection', '--title=Select Android .ab backup', '--file-filter=*.ab'],
    { encoding: 'utf8' },
  );
  return fileResult.stdout?.trim() || null;
}
