/**
 * MOA工房 / SiteBuilder JSON -> GitHub Pages
 * 編集用 site-builder.html の buildExportFiles() を再利用して公開HTMLを生成します。
 * 日本語URL・/folder/index.html・旧URL転送ページに対応。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inputPath = path.join(root, 'site-project.json');
const editorPath = path.join(root, 'site-builder.html');
const outputDir = path.join(root, 'dist');
const expectedWebsite = 'https://www.moa-kobo.com/';

// このリポジトリで公開済みの旧URLを、ページの固定IDで管理します。
// ページ名やURLを改名しても、旧URLはそのページの新URLに転送されます。
// 既存の日本語URL転送ページも引き継ぎます。
const knownPageAliases = Object.freeze({
  e4e37rr0h: ['index.html', 'ホーム/index.html'],
  efbmyvk1e: ['pricing.html', '詳しい料金表/index.html', 'page.html'],
  eqhkgjni1: ['contact.html', 'お問い合わせ・ご相談/index.html', 'page-2.html'],
  e1v7yorom: ['q-a.html', 'qa/index.html'],
  exzxplgjn: ['onsite-support.html', '訪問サポートについて/index.html', 'page-3.html'],
});

const safeSlug = /^[\p{L}\p{N}\p{M}_-]+$/u;
const reservedName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const singleHtml = /^[\p{L}\p{N}\p{M}_-]+\.html$/u;
const folderHtml = /^[\p{L}\p{N}\p{M}_-]+\/index\.html$/u;
const extraPublicFiles = new Set(['sitemap.xml', 'robots.txt', 'sitemap.html']);
// Site Builder v2.58以降の外部画像。生成規則に合う画像ファイルのみ許可。
const generatedAsset = /^assets\/msb-[0-9a-f]+-[0-9a-f]{8}-[0-9a-f]{8}(?:-[1-9][0-9]*)?\.(?:png|jpg|webp|gif|ico|avif)$/;

function normalizedSlug(slug) {
  return String(slug ?? '').trim().normalize('NFC').toLowerCase();
}
function pageFile(page) {
  const slug = normalizedSlug(page.slug);
  return slug === 'index' ? 'index.html' : page.urlStyle === 'folder' ? `${slug}/index.html` : `${slug}.html`;
}
function pagePath(page) {
  const slug = normalizedSlug(page.slug);
  return slug === 'index' ? '' : page.urlStyle === 'folder' ? `${slug}/` : `${slug}.html`;
}
function validateProject(project) {
  if (!project || !Array.isArray(project.pages) || !project.pages.length ||
      !project.pages.every(p => p && typeof p.id === 'string' && Array.isArray(p.elements))) {
    throw new Error('編集保存したSiteBuilderのJSONではありません。');
  }
  let url;
  try { url = new URL(String(project.siteUrl ?? '')).href; }
  catch { throw new Error('公開URLが未設定です。'); }
  if (url !== expectedWebsite) throw new Error(`公開URLが想定と異なります: ${url}`);

  const slugs = new Set();
  const files = new Set();
  const ids = new Set();
  for (const p of project.pages) {
    const slug = normalizedSlug(p.slug);
    if (!slug || !safeSlug.test(slug) || reservedName.test(slug) ||
        [...new TextEncoder().encode(slug)].length > 240 || slug.length > 80) {
      throw new Error(`不正なURL名: ${p.title} (${String(p.slug)})`);
    }
    if (slugs.has(slug)) throw new Error(`URL名が重複しています: ${slug}`);
    slugs.add(slug);
    const filename = pageFile(p);
    if (files.has(filename) || extraPublicFiles.has(filename)) throw new Error(`公開ファイルが重複しています: ${filename}`);
    files.add(filename);
    if (ids.has(p.id)) throw new Error(`ページIDが重複しています: ${p.id}`);
    ids.add(p.id);
  }
  if (!slugs.has('index')) throw new Error('indexページが必要です。');
}
function insertExportBridge(html) {
  if (!html.includes('function buildExportFiles()') || !html.includes('function normalizeIndependentLayouts(')) {
    throw new Error('SiteBuilderの公開生成に必要な関数が見つかりません。');
  }
  // 起動処理の末尾を検出。背景エフェクトの初期化がある版・ない版、CRLF/LFに対応。
  const anchor = /\r?\n[ \t]*refreshPanelLayout\(\);[ \t]*\r?\n[ \t]*renderAll\(\);[ \t]*\r?\n(?:[ \t]*msbStartLiveBackgrounds\(\);[ \t]*\r?\n)?[ \t]*\}\)\(\);[ \t]*\r?\n[ \t]*<\/script>\s*<\/body>\s*<\/html>\s*$/;
  const match = html.match(anchor);
  if (!match) throw new Error('SiteBuilderの末尾構造が変更されています。生成ブリッジを確認してください。');
  const bridge = `
 // GitHub Actions専用の生成ブリッジ。UIと公開処理は同じSiteBuilderの関数を使用します。
 window.__buildSiteFromProjectJSON = (json) => {
   if (!json || !Array.isArray(json.pages) || !json.pages.length) throw Error('Invalid Site Builder JSON');
   project = json;
   if (!Array.isArray(project.userColors)) project.userColors = [];
   if (!project.header || typeof project.header !== 'object') project.header = defaultHeader();
   normalizeIndependentLayouts(project);
   return buildExportFiles();
 };
 `;
  return html.slice(0, match.index) + "\n" + bridge + html.slice(match.index);
}
function htmlEscape(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}
function redirectHtml(targetUrl) {
  const target = htmlEscape(targetUrl);
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="0; url=${target}">
<link rel="canonical" href="${target}"><title>ページを移動しました</title>
</head><body><p>ページを移動しました。<a href="${target}">こちらから移動してください。</a></p></body></html>`;
}
function filenameForOldUrl(raw) {
  let u;
  try { u = new URL(String(raw)); }
  catch { throw new Error(`旧URLが不正です: ${String(raw)}`); }
  const base = new URL(expectedWebsite);
  if (u.origin !== base.origin || u.search || u.hash || !u.pathname.startsWith(base.pathname)) {
    throw new Error(`旧URLはサイト内のパスにしてください: ${u.href}`);
  }
  let rel;
  try { rel = decodeURIComponent(u.pathname.slice(base.pathname.length)).normalize('NFC'); }
  catch { throw new Error(`旧URLの文字コードが不正です: ${u.href}`); }
  if (!rel || rel === 'index.html') return 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  if (!rel.endsWith('.html') || rel.startsWith('/') || rel.includes('\\') || rel.includes('..') || rel.includes('\0')) {
    throw new Error(`旧URLを転送ページとして生成できません: ${u.href}`);
  }
  if (rel.split('/').length > 2) throw new Error(`階層の深い旧URLは非対応です: ${u.href}`);
  return rel;
}
function safeGeneratedName(filename, aliasFiles) {
  if (generatedAsset.test(filename)) return true;
  if (extraPublicFiles.has(filename) || filename === 'index.html' || singleHtml.test(filename) || folderHtml.test(filename)) return true;
  return aliasFiles.has(filename); // 以前から公開していた日本語記号を含む旧URLに限り許可
}
function redirectFiles(project, existingFiles) {
  const redirects = new Map();
  const aliasFiles = new Set();
  const realFiles = new Map(project.pages.map(p => [pageFile(p), p.id]));

  for (const p of project.pages) {
    const canonical = new URL(pagePath(p), expectedWebsite).href;
    const oldPaths = [...(knownPageAliases[p.id] ?? [])];
    for (const old of [p.legacyUrl, ...(Array.isArray(p.legacyUrls) ? p.legacyUrls : [])]) {
      if (String(old || '').trim()) oldPaths.push(filenameForOldUrl(old));
    }
    for (const original of oldPaths) {
      const old = original.normalize('NFC');
      aliasFiles.add(old);
      // 同じURLをそのページ自身が使っている場合は転送不要。
      if (old === pageFile(p)) continue;
      // ホームは既存のindex.htmlを利用するため、別ファイルとして生成しません。
      if (old === 'index.html') continue;
      const owner = realFiles.get(old);
      if (owner && owner !== p.id) throw new Error(`旧URLが別ページの新URLと衝突しています: ${old}`);
      if (Object.prototype.hasOwnProperty.call(existingFiles, old)) {
        throw new Error(`旧URLがサイトマップ等と衝突しています: ${old}`);
      }
      const before = redirects.get(old);
      if (before && before !== canonical) throw new Error(`旧URLの転送先が重複しています: ${old}`);
      redirects.set(old, canonical);
    }
  }
  return { redirects, aliasFiles };
}

async function main() {
  const [jsonText, sourceHTML] = await Promise.all([fs.readFile(inputPath, 'utf8'), fs.readFile(editorPath, 'utf8')]);
  const project = JSON.parse(jsonText);
  validateProject(project);
  const editorHTML = insertExportBridge(sourceHTML);
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.SITE_BUILDER_CHROMIUM_PATH ? { executablePath: process.env.SITE_BUILDER_CHROMIUM_PATH } : {}),
  });
  let files;
  try {
    const page = await browser.newPage();
    page.on('pageerror', error => console.error('SiteBuilder page error:', error.message));
    await page.evaluate(() => {
      Object.defineProperty(window, 'localStorage', { configurable: true,
        value: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
    });
    await page.setContent(editorHTML, { waitUntil: 'domcontentloaded', timeout: 120000 });
    if (await page.evaluate(() => typeof window.__buildSiteFromProjectJSON) !== 'function') {
      throw new Error('SiteBuilderの生成ブリッジを読み込めませんでした。');
    }
    files = await page.evaluate(json => window.__buildSiteFromProjectJSON(json), project);
    await page.close();
  } finally { await browser.close(); }
  if (!files || typeof files !== 'object' || !files['index.html']) throw new Error('index.htmlが生成されませんでした。');

  // GitHub Pagesは301のHTTPレスポンスを設定できないため、HTML転送ページを生成します。
  const { redirects, aliasFiles } = redirectFiles(project, files);
  for (const [old, target] of redirects) files[old] = redirectHtml(target);

  const tempDir = path.join(root, 'dist-build-temp');
  await fs.rm(tempDir, { recursive: true, force: true });
  await fs.mkdir(tempDir, { recursive: true });
  try {
    let size = 0;
    let publishedCount = 0;
    for (const [filename, content] of Object.entries(files)) {
      // 移行管理資料を除外し、公開HTML・XML・robots.txt・生成画像のみ保存。
      if (['migration-urls.csv', 'redirects-apache.htaccess.txt', 'MIGRATION-README.txt'].includes(filename)) continue;
      if (!safeGeneratedName(filename, aliasFiles)) throw new Error(`予期しない生成ファイル名: ${filename}`);
      let data;
      if (generatedAsset.test(filename)) {
        const b64 = content?.base64;
        if (typeof b64 !== 'string' || !b64.length || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
          throw new Error(`画像データの形式が不正です: ${filename}`);
        }
        data = Buffer.from(b64, 'base64');
        const expectedLength = Number.parseInt(filename.split('-')[1], 16);
        if (!data.length || data.length !== expectedLength || data.toString('base64').replace(/=+$/, '') !== b64.replace(/=+$/, '')) {
          throw new Error(`画像データが破損しています: ${filename}`);
        }
      } else {
        if (typeof content !== 'string') throw new Error(`${filename}の内容が文字列ではありません。`);
        data = Buffer.from(content, 'utf8');
      }
      const bytes = data.length;
      size += bytes;
      publishedCount++;
      const destination = path.join(tempDir, filename);
      if (!destination.startsWith(tempDir + path.sep)) throw new Error(`公開先パスが不正です: ${filename}`);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, data);
      console.log(`OK ${filename}: ${(bytes / 1024).toFixed(1)} KiB`);
    }
    if (!files['sitemap.xml'] || !files['robots.txt']) throw new Error('sitemap.xmlまたはrobots.txtが生成されませんでした。');
    await fs.writeFile(path.join(tempDir, '.nojekyll'), '');
    await fs.rm(outputDir, { recursive: true, force: true });
    await fs.rename(tempDir, outputDir);
    console.log(`公開HTML生成完了: ${publishedCount} files / ${(size / 1024 / 1024).toFixed(2)} MiB`);
  } catch (error) {
    await fs.rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
