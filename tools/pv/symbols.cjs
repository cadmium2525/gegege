/*
 * ゲームの図柄（js/symbols.js の描画そのまま）を、透過 PNG に書き出す。PV のタイトルで使う。
 *
 *   python3 -m http.server 8765 &      # リポジトリの一番上で
 *   node tools/pv/symbols.cjs 素材フォルダ [http://localhost:8765/]
 *
 * 出力：sym_7.png（赤7）/ sym_U.png（青7）/ sym_M.png（彗星）… 920×640
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.resolve(process.argv[2] || 'pv-media');
const URL = process.argv[3] || 'http://localhost:8765/';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {};
  const browser = await chromium.launch(proxy);
  const page = await browser.newPage();
  await page.goto(URL);
  const urls = await page.evaluate(async () => {
    const { makeSymbols } = await import('./js/symbols.js');
    const s = makeSymbols(920, 640);
    return Object.fromEntries(['7', 'U', 'M'].map((k) => [k, s[k].toDataURL('image/png')]));
  });
  for (const [k, u] of Object.entries(urls)) {
    const f = path.join(OUT, `sym_${k}.png`);
    fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64'));
    console.log(f);
  }
  await browser.close();
})();
