// Screenshot harness (preview branch only, not part of the site).
// Renders the "before" (master) and "after" (this branch) copies of the
// site in WebKit, Safari's engine, at iPhone Duo, iPhone, iPad and desktop
// sizes, and checks that desktop renders are pixel-identical.
import { webkit } from 'playwright';
import fs from 'node:fs';

const OUT = process.argv[2] || 'shots';
fs.mkdirSync(OUT, { recursive: true });

const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const touch = (w, h, ua = IOS_UA, dpr = 3) => ({
  touchscreen: true,
  ctx: { viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, userAgent: ua },
});
const desk = (w, h) => ({ touchscreen: false, ctx: { viewport: { width: w, height: h }, deviceScaleFactor: 1 } });

const DEVICES = {
  'duo-inner-landscape': touch(951, 540, IPAD_DESKTOP_UA),
  'duo-inner-portrait': touch(669, 820, IPAD_DESKTOP_UA),
  'duo-outer': touch(466, 590),
  'iphone-pro-max': touch(430, 740),
  'iphone': touch(393, 660),
  'iphone-se': touch(375, 548),
  'ipad-portrait': touch(820, 1100, IPAD_DESKTOP_UA, 2),
  'desktop-1440': desk(1440, 900),
  'desktop-1100': desk(1100, 800),
  'desktop-1024': desk(1024, 768),
};
const PAGES = { home: '', essay: 'writing/two-tiered-llm-evals/' };
const SITES = { before: 'http://127.0.0.1:8081/navportfolio/', after: 'http://127.0.0.1:8082/navportfolio/' };

// The headless engine has no real touchscreen, so on the touch devices the
// touch-only media queries are switched on the way a phone would.
async function emulateTouch(page) {
  await page.route('**/assets/mobile.css', async (route) => {
    const res = await route.fetch();
    let body = await res.text();
    body = body.replaceAll('(pointer: coarse)', 'all').replaceAll('(hover: none)', 'all');
    await route.fulfill({ response: res, body });
  });
  await page.addInitScript(() => {
    const orig = window.matchMedia.bind(window);
    const fake = (q, matches) => ({
      matches, media: q, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent() { return false; },
    });
    window.matchMedia = (q) => {
      if (/\(hover:\s*none\)|\(pointer:\s*coarse\)/.test(q)) return fake(q, true);
      if (/\(hover:\s*hover\)|\(pointer:\s*fine\)/.test(q)) return fake(q, false);
      return orig(q);
    };
  });
}

async function walk(page) {
  await page.evaluate(async () => {
    const step = window.innerHeight * 0.7;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 80));
    }
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 400));
  });
}

const metrics = () => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const small = [];
  document.querySelectorAll('a[href], button').forEach((el) => {
    if (!vis(el) || el.closest('[data-dither-phone]')) return;
    const r = el.getBoundingClientRect();
    const after = getComputedStyle(el, '::after');
    let h = r.height, w = r.width;
    if (after.content && after.content !== 'none' && after.position === 'absolute') {
      h += -parseFloat(after.top) - parseFloat(after.bottom);
      w += -parseFloat(after.left) - parseFloat(after.right);
    }
    if (h < 40) small.push(`${(el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 20)} ${Math.round(w)}x${Math.round(h)}`);
  });
  const tiny = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || !vis(el) || el.closest('[data-dither-phone]')) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11.5) tiny.add(fs);
  }
  const nav = document.querySelector('nav[aria-label="Primary Navigation"]');
  const r = (s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const b = e.getBoundingClientRect();
    return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
  };
  return {
    vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
    overflowX: document.documentElement.scrollWidth - innerWidth,
    pageH: document.documentElement.scrollHeight,
    navH: nav && Math.round(nav.getBoundingClientRect().height),
    bio: r('aside > div'), phone: r('[data-dither-phone]'), main: r('main'),
    smallTap: small, tinyFonts: [...tiny].sort(),
  };
};

const report = {};
const layoutHash = {};
const browser = await webkit.launch();
for (const [dev, d] of Object.entries(DEVICES)) {
  for (const [pageName, path] of Object.entries(PAGES)) {
    if (pageName === 'essay' && !['duo-inner-portrait', 'duo-inner-landscape', 'iphone', 'desktop-1440'].includes(dev)) continue;
    for (const [which, base] of Object.entries(SITES)) {
      const ctx = await browser.newContext({ ...d.ctx, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 160)));
      if (d.touchscreen) await emulateTouch(page);
      await page.goto(base + path, { waitUntil: 'networkidle' });
      await walk(page);
      const tag = `${dev}__${pageName}__${which}`;
      const keep = process.env.KEEP_BEFORE && which === 'before' && fs.existsSync(`${process.env.KEEP_BEFORE}/${tag}.jpg`);
      if (!keep) await page.screenshot({ path: `${OUT}/${tag}.jpg`, fullPage: true, scale: 'css', type: 'jpeg', quality: 72 });
      report[tag] = await page.evaluate(metrics);
      report[tag].jsErrors = errors;
      if (!d.touchscreen) {
        // layout-only render (animated canvases hidden) for an exact compare
        await page.addStyleTag({ content: 'canvas,#dither-backdrop-wrap{visibility:hidden!important}' });
        await page.waitForTimeout(150);
        layoutHash[tag] = (await page.screenshot({ fullPage: true, scale: 'css' })).toString('base64');
      }
      if (pageName === 'home' && d.touchscreen && ['duo-inner-landscape', 'iphone'].includes(dev)) {
        await page.locator('#projects').scrollIntoViewIfNeeded();
        await page.evaluate(() => document.querySelector('#projects').scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(900);
        await page.screenshot({ path: `${OUT}/${dev}__projects-in-view__${which}.jpg`, scale: 'css', type: 'jpeg', quality: 80 });
        report[`${dev}__projects-in-view__${which}`] = await page.evaluate(() =>
          [...document.querySelectorAll('#projects canvas[data-dither-canvas]')].map((c) => c.__dither && c.__dither.targetHover)
        );
      }
      await ctx.close();
    }
  }
}
await browser.close();

const desktopCompare = {};
for (const tag of Object.keys(layoutHash)) {
  if (!tag.endsWith('__before')) continue;
  const a = tag.replace(/__before$/, '__after');
  desktopCompare[tag.replace(/__before$/, '')] = layoutHash[tag] === layoutHash[a] ? 'IDENTICAL' : 'DIFFERENT';
}
const summary = { desktopCompare, report };
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(summary, null, 1));
console.log('DESKTOP_COMPARE ' + JSON.stringify(desktopCompare));
for (const [k, v] of Object.entries(report)) console.log('M ' + k + ' ' + JSON.stringify(v));
