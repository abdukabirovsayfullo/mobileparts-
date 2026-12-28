#!/usr/bin/env node
// Internetsiz Windows CRM uchun ZIP yig'ish: dist/downloads/Mobile-Parts-CRM-Windows-x64.zip
// "npm run build" dan keyin ishga tushiriladi (deploy-vps.sh buni o'zi qiladi).
//
// ZIP ichida: node.exe (Windows uchun Node), to'liq bog'langan dist/server.cjs,
// sayt fayllari, offline-device.mjs va Install-CRM.cmd. Windowsda boshqa hech narsa
// o'rnatish shart emas.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const NODE_VERSION = process.env.WINDOWS_NODE_VERSION || 'v22.23.5';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const cacheDir = process.env.WINDOWS_NODE_CACHE || path.join(os.homedir(), '.cache', 'mobileparts-windows-node');
const output = path.join(dist, 'downloads', 'Mobile-Parts-CRM-Windows-x64.zip');

if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Avval "npm run build" qiling: dist/index.html yo\'q.');

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${url} yuklab bo'lmadi (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

// node.exe bir marta yuklanadi va keshda saqlanadi; nodejs.org e'lon qilgan SHA256 bilan tekshiriladi.
async function windowsNode() {
  const dir = path.join(cacheDir, NODE_VERSION);
  const exe = path.join(dir, 'node.exe');
  const license = path.join(dir, 'LICENSE');
  if (fs.existsSync(exe) && fs.existsSync(license)) return { exe, license };
  fs.mkdirSync(dir, { recursive: true });
  const base = `https://nodejs.org/dist/${NODE_VERSION}`;
  const sums = (await download(`${base}/SHASUMS256.txt`)).toString();
  const expected = sums.split('\n').find(line => line.trim().endsWith(' win-x64/node.exe'))?.split(/\s+/)[0];
  if (!expected) throw new Error('node.exe nazorat summasi topilmadi');
  const binary = await download(`${base}/win-x64/node.exe`);
  const actual = crypto.createHash('sha256').update(binary).digest('hex');
  if (actual !== expected) throw new Error('node.exe nazorat summasi mos kelmadi');
  fs.writeFileSync(license, await download(`https://raw.githubusercontent.com/nodejs/node/${NODE_VERSION}/LICENSE`));
  fs.writeFileSync(exe + '.tmp', binary);
  fs.renameSync(exe + '.tmp', exe);
  return { exe, license };
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-windows-'));
try {
  const pkg = path.join(stage, 'Mobile-Parts-CRM');
  const pkgDist = path.join(pkg, 'dist');
  fs.mkdirSync(pkgDist, { recursive: true });

  // Sayt fayllari (server.cjs, eski ZIP va reklama shriftlarisiz: ular internetsiz kerak emas).
  for (const entry of fs.readdirSync(dist)) {
    if (['downloads', 'promo-fonts'].includes(entry) || entry.startsWith('server.cjs')) continue;
    fs.cpSync(path.join(dist, entry), path.join(pkgDist, entry), { recursive: true });
  }

  // Windowsda node_modules yo'q: server barcha kutubxonalari bilan bitta faylga bog'lanadi.
  // vite faqat ishlab chiqishda, satori/resvg faqat reklama rasmlarida kerak (internetsiz ishlamaydi).
  const esbuild = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild');
  execFileSync(esbuild, [
    'server.ts', '--bundle', '--platform=node', '--format=cjs', '--target=node22', '--log-level=warning',
    '--external:vite', '--external:satori', '--external:@resvg/resvg-js',
    `--outfile=${path.join(pkgDist, 'server.cjs')}`
  ], { cwd: root, stdio: 'inherit' });

  const node = await windowsNode();
  fs.copyFileSync(node.exe, path.join(pkg, 'node.exe'));
  fs.copyFileSync(node.license, path.join(pkg, 'NODE-LICENSE.txt'));
  for (const name of ['offline-device.mjs', 'Install-CRM.cmd']) {
    fs.copyFileSync(path.join(root, 'windows', name), path.join(pkg, name));
  }
  fs.writeFileSync(path.join(pkg, 'O-QISH.txt'), [
    'Mobile Parts CRM — internetsiz ishlaydigan versiya (Windows 10/11, 64-bit)',
    '',
    '1. Ushbu ZIP faylni to\'liq oching (Extract All).',
    '2. CRM sozlamalaridagi "Internetsiz CRM" bo\'limida "Ulash kodini olish"ni bosing.',
    '3. Install-CRM.cmd faylini ikki marta bosing va ulash kodini kiriting.',
    '4. Ish stolida ikkita yorliq paydo bo\'ladi:',
    '   "Mobile Parts CRM" — internetsiz ishlaydigan CRM (shu kompyuterda);',
    '   "Mobile Parts CRM Online" — VPSdagi online CRM.',
    '   Ikkalasi ham chekni Xprinter XP-80 ga tasdiqsiz chiqaradi (Windows asosiy printeri XP-80 bo\'lsin).',
    '',
    'Ma\'lumotlar shu kompyuterda saqlanadi (%LOCALAPPDATA%\\MobilePartsCRM\\data)',
    'va internet bo\'lganda har 15 soniyada VPS bilan sinxronlanadi.',
    'Yangilash: yangi ZIPni yuklab, Install-CRM.cmd ni qayta ishga tushiring (kod so\'ralmaydi).',
    ''
  ].join('\r\n'));

  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.rmSync(output + '.tmp', { force: true });
  execFileSync('python3', ['-m', 'zipfile', '-c', output + '.tmp', 'Mobile-Parts-CRM'], { cwd: stage, stdio: 'inherit' });
  fs.renameSync(output + '.tmp', output);
  console.log(`Windows ZIP tayyor: ${path.relative(root, output)} (${(fs.statSync(output).size / 1048576).toFixed(1)} MB, Node ${NODE_VERSION})`);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
