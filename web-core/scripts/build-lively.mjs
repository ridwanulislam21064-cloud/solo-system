import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webCoreRoot = path.resolve(__dirname, '..');
const distDir = path.join(webCoreRoot, 'dist');
const livelyDir = path.resolve(webCoreRoot, '..', 'lively-pack');

if (!fs.existsSync(distDir)) {
  console.error('ERROR: web-core/dist does not exist. Run `vite build` first.');
  process.exit(1);
}

// Clear and recreate lively-pack
fs.rmSync(livelyDir, { recursive: true, force: true });
fs.mkdirSync(livelyDir, { recursive: true });
fs.cpSync(distDir, livelyDir, { recursive: true });

// Write LivelyInfo.json
const livelyInfo = {
  AppVersion: '1.0.0.0',
  Title: 'Solo Leveling — THE SYSTEM',
  Thumbnail: 'preview.svg',
  Preview: 'preview.svg',
  Desc: 'Authentic Solo Leveling holographic STATUS wallpaper with 10-tier Rank Evolution, Daily Quests, Lock-in Deadline, and 3-Pillar Endurance Penalty System.',
  Author: 'THE SYSTEM',
  License: 'MIT',
  Contact: '',
  Type: 1,
  FileName: 'index.html',
  Arguments: null,
  IsAbsolutePath: false
};
fs.writeFileSync(path.join(livelyDir, 'LivelyInfo.json'), JSON.stringify(livelyInfo, null, 2), 'utf8');

// Write LivelyProperties.json for optional Lively Wallpaper customization menu
const livelyProperties = {
  rankPreview: {
    type: 'dropdown',
    value: 0,
    text: 'Rank Visual Preview',
    items: [
      'Live Rank (Auto)',
      '1. E-Rank (Lv 1-9)',
      '2. D-Rank (Lv 10-19)',
      '3. C-Rank (Lv 20-34)',
      '4. B-Rank (Lv 35-49)',
      '5. A-Rank (Lv 50-69)',
      '6. S-Rank (Lv 70-99)',
      '7. 7-Star (Lv 100-129)',
      '8. Monarch (Lv 130-169)',
      '9. Ruler (Lv 170-209)',
      '10. One Above All (Lv 210+)'
    ]
  },
  hideDock: {
    type: 'checkbox',
    value: false,
    text: 'Hide Bottom System Control Dock'
  }
};
fs.writeFileSync(
  path.join(livelyDir, 'LivelyProperties.json'),
  JSON.stringify(livelyProperties, null, 2),
  'utf8'
);

// Write lightweight SVG preview thumbnail
const previewSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#050c1f"/>
      <stop offset="100%" stop-color="#140522"/>
    </linearGradient>
    <radialGradient id="aura" cx="65%" cy="90%" r="55%">
      <stop offset="0%" stop-color="#a855f7" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <rect width="640" height="360" fill="url(#aura)"/>
  <rect x="230" y="34" width="365" height="292" fill="#061224" fill-opacity="0.86" stroke="#00e5ff" stroke-width="2"/>
  <text x="412" y="72" text-anchor="middle" fill="#f0fdff" font-family="Segoe UI, sans-serif" font-size="22" font-weight="700" letter-spacing="6">[ STATUS ]</text>
  <text x="292" y="150" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, sans-serif" font-size="52" font-weight="800">70</text>
  <text x="292" y="170" text-anchor="middle" fill="#67e8f9" font-family="Segoe UI, sans-serif" font-size="11" letter-spacing="4">LEVEL</text>
  <text x="360" y="122" fill="#8ecae6" font-family="Segoe UI, sans-serif" font-size="11">NAME: SUNG JINWOO</text>
  <text x="360" y="144" fill="#8ecae6" font-family="Segoe UI, sans-serif" font-size="11">JOB: SHADOW AWAKENING</text>
  <text x="360" y="166" fill="#00e5ff" font-family="Segoe UI, sans-serif" font-size="12" font-weight="700">RANK: S-RANK</text>
  <rect x="255" y="196" width="315" height="12" fill="#1e293b"/>
  <rect x="255" y="196" width="285" height="12" fill="#ef4444"/>
  <rect x="255" y="218" width="315" height="12" fill="#1e293b"/>
  <rect x="255" y="218" width="298" height="12" fill="#38bdf8"/>
  <text x="255" y="264" fill="#e6f4ff" font-family="Consolas, monospace" font-size="13">STR 48 (+16)    AGI 44 (+16)</text>
  <text x="255" y="290" fill="#e6f4ff" font-family="Consolas, monospace" font-size="13">VIT 42 (+16)    INT 55 (+14)</text>
</svg>`;
fs.writeFileSync(path.join(livelyDir, 'preview.svg'), previewSvg, 'utf8');

console.log(`Lively Wallpaper pack built successfully at: ${livelyDir}`);
