/* SPDX-License-Identifier: AGPL-3.0-only */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function kitRoot() {
  const fallback = path.join(process.env['ProgramFiles(x86)'], 'Windows Kits/10');
  try {
    const output = execFileSync('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows Kits\\Installed Roots',
      '/v', 'KitsRoot10', '/reg:32'], { encoding: 'utf8' });
    return output.match(/KitsRoot10\s+REG_SZ\s+(.+)/i)?.[1].trim() || fallback;
  } catch {
    return fallback;
  }
}

function findKit(root, request) {
  const include = path.join(root, 'Include');
  if (!fs.existsSync(include)) return;
  return fs.readdirSync(include)
    .filter(v => /^10\.0\.\d+\.0$/.test(v) && (request === 'auto' || request === v))
    .sort((a, b) => Number(b.split('.')[2]) - Number(a.split('.')[2]))
    .find(v => [
      'Include/' + v + '/um/windows.h', 'Include/' + v + '/shared/sdkddkver.h',
      'Include/' + v + '/ucrt/stdio.h', 'Lib/' + v + '/um/x64/kernel32.lib',
      'Lib/' + v + '/ucrt/x64/ucrt.lib', 'bin/' + v + '/x64/rc.exe'
    ].every(file => fs.existsSync(path.join(root, file))));
}

function main() {
  if (process.platform !== 'win32') throw Error('A Windows runner is required');
  const request = process.env.INPUT_VERSION || 'auto';
  if (request !== 'auto' && !/^10\.0\.\d+\.0$/.test(request)) throw Error('Invalid version: ' + request);
  let root = kitRoot();
  let version = findKit(root, request);
  if (!version) {
    const build = request === 'auto' ? '10.0.26100' : request.slice(0, -2);
    console.log('Installing Windows SDK ' + build);
    execFileSync('winget.exe', ['install', '--exact', '--id', 'Microsoft.WindowsSDK.' + build,
      '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements',
      '--disable-interactivity'], { stdio: 'inherit' });
    root = kitRoot();
    version = findKit(root, build + '.0');
    if (!version) throw Error('Cannot locate a complete x64 SDK after installation');
  }

  console.log('Activating Windows SDK ' + version + ' from ' + root);
  const folders = (base, names) => names.map(n => path.join(root, base, version, n)).filter(p => fs.existsSync(p));
  const prepend = (dirs, old) => [...new Set([...dirs, ...(old || '').split(';').filter(Boolean)])].join(';');
  const bin = path.join(root, 'bin');
  const vars = {
    WindowsSdkDir: path.resolve(root) + '\\', WindowsSDKVersion: version + '\\',
    WindowsSDKLibVersion: version + '\\', UniversalCRTSdkDir: path.resolve(root) + '\\', UCRTVersion: version,
    WindowsSdkBinPath: bin + '\\', WindowsSdkVerBinPath: path.join(bin, version) + '\\',
    INCLUDE: prepend(folders('Include', ['ucrt', 'shared', 'um', 'winrt', 'cppwinrt']), process.env.INCLUDE),
    LIB: prepend(folders('Lib', ['ucrt/x64', 'um/x64']), process.env.LIB)
  };
  for (const [key, value] of Object.entries(vars)) fs.appendFileSync(process.env.GITHUB_ENV, key + '=' + value + '\n');
  fs.appendFileSync(process.env.GITHUB_PATH, path.join(bin, version, 'x64') + '\n');
}
if (require.main === module) {
  try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { findKit };
