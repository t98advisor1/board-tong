#!/usr/bin/env node
// 보드통 크롬 확장 프로그램 빌드 스크립트
// 사용법: node scripts/build-extension.mjs
// 결과:  dist/boardtong-extension/        (크롬 "압축해제된 확장 프로그램 로드"용 폴더)
//        dist/boardtong-extension-<버전>.zip (크롬 웹스토어 업로드용)
//
// 웹앱 파일을 그대로 복사하되, 크롬 확장 규칙(MV3)에 맞게 다음을 바꿉니다.
// 1) HTML 안의 인라인 <script>를 별도 .js 파일로 빼냅니다(확장 보안 정책은 인라인 스크립트를 막음).
// 2) 웹앱 매니페스트 링크와 서비스 워커 파일은 넣지 않습니다(확장은 파일이 이미 기기에 있음).
// 3) 사용설명서 영상(용량 큼)은 넣지 않고 보드통 웹사이트의 영상을 재생합니다(영상은 코드가 아니라 미디어).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'dist', 'boardtong-extension');
const EXT_SRC = path.join(ROOT, 'extension');
const REMOTE_VIDEO_DIR = 'https://boardtong.vercel.app/assets/smartboard_guide/video/';

const COPY_FILES = [
  'smart-board.css',
  'smart-board.js',
  'smart-board-icons.js',
  'icon.svg',
  'libs/jszip.min.js',
  'libs/pdf-lib.min.js',
  'libs/pdf.min.js',
  'libs/pdf.worker.min.js',
];
const HTML_FILES = ['index.html', 'smart-board-guide.html'];
const ASSET_DIR = 'assets/smartboard_guide';
const SKIP_ASSET_DIRS = new Set(['video']);

function copyFile(rel) {
  const from = path.join(ROOT, rel);
  const to = path.join(OUT_DIR, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function copyDir(fromRel, toRel, skip = new Set()) {
  const from = path.join(ROOT, fromRel);
  for (const name of fs.readdirSync(from)) {
    if (skip.has(name)) continue;
    const full = path.join(from, name);
    if (fs.statSync(full).isDirectory()) copyDir(path.join(fromRel, name), path.join(toRel, name));
    else {
      const to = path.join(OUT_DIR, toRel, name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(full, to);
    }
  }
}

function transformHtml(rel) {
  let html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const base = path.basename(rel, '.html');

  // 웹앱 전용 항목 제거: 매니페스트 링크
  html = html.replace(/\s*<link rel="manifest"[^>]*>/g, '');

  // 사용설명서 영상은 웹사이트에서 재생
  if (rel === 'smart-board-guide.html') {
    const before = "var VIDEO_DIR = './assets/smartboard_guide/video/';";
    if (!html.includes(before)) throw new Error('사용설명서의 VIDEO_DIR 줄을 찾지 못했습니다. 빌드 스크립트를 확인해 주세요.');
    html = html.replace(before, `var VIDEO_DIR = '${REMOTE_VIDEO_DIR}';`);
  }

  // 인라인 스크립트를 파일로 분리
  let n = 0;
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (_m, code) => {
    n += 1;
    let js = code;
    // index.html 머리의 서비스 워커 갱신 코드는 확장에서 필요 없음
    if (/navigator\.serviceWorker\.getRegistrations/.test(js) && js.trim().length < 400) {
      js = '/* 확장 프로그램에서는 서비스 워커를 쓰지 않습니다. */\n';
    }
    const file = `${base}-inline-${n}.js`;
    fs.writeFileSync(path.join(OUT_DIR, file), js);
    return `<script src="./${file}"></script>`;
  });

  if (/<script>/.test(html)) throw new Error(`${rel}에 인라인 스크립트가 남아 있습니다.`);
  if (/\son[a-z]+="/i.test(html)) throw new Error(`${rel}에 인라인 이벤트 속성(onclick 등)이 있습니다. 확장에서는 동작하지 않습니다.`);
  fs.writeFileSync(path.join(OUT_DIR, rel), html);
}

function zipDir(dir, zipPath) {
  fs.rmSync(zipPath, { force: true });
  if (process.platform === 'win32') {
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Compress-Archive -Path '${dir}\\*' -DestinationPath '${zipPath}'`], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-r', '-q', '-X', zipPath, '.'], { cwd: dir, stdio: 'inherit' });
  }
}

// ── 빌드 ──────────────────────────────────────────────
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

COPY_FILES.forEach(copyFile);
copyDir(ASSET_DIR, ASSET_DIR, SKIP_ASSET_DIRS);
HTML_FILES.forEach(transformHtml);

// 확장 전용 파일
fs.copyFileSync(path.join(EXT_SRC, 'manifest.json'), path.join(OUT_DIR, 'manifest.json'));
fs.copyFileSync(path.join(EXT_SRC, 'background.js'), path.join(OUT_DIR, 'background.js'));
copyDir('extension/icons', 'icons');

// 원격 스크립트가 섞여 들어가지 않았는지 확인
for (const rel of HTML_FILES) {
  const html = fs.readFileSync(path.join(OUT_DIR, rel), 'utf8');
  const remote = html.match(/<script[^>]+src="https?:\/\/[^"]+"/g);
  if (remote) throw new Error(`${rel}에 외부 스크립트가 있습니다: ${remote.join(', ')}`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'manifest.json'), 'utf8'));
const zipPath = path.join(ROOT, 'dist', `boardtong-extension-${manifest.version}.zip`);
zipDir(OUT_DIR, zipPath);

const kb = Math.round(fs.statSync(zipPath).size / 1024);
console.log(`완료: ${path.relative(ROOT, OUT_DIR)} 폴더와 ${path.relative(ROOT, zipPath)} (${kb} KB)`);
