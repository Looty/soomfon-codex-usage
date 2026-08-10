const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const plugin = path.join(root, 'com.soomfoncodexusage.sdPlugin', 'plugin');
const image = path.join(root, 'com.soomfoncodexusage.sdPlugin', 'images', 'icon.png');
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });

for (const [file, label, value] of [
  ['demo-7d.png', '7D LEFT', '42%'],
  ['demo-reset.png', 'RESET IN', '3h 12m'],
  ['demo-tokens.png', 'TOKENS ALL', '2018M'],
]) {
  const output = path.join(root, 'docs', file);
  const result = spawnSync(powershell, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(plugin, 'render.ps1'),
    '-Label', label, '-Value', value, '-BasePath', image, '-OutPath', output,
  ]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
}
