// Screenshot harness: renders the "before" (master) and "after" (this branch)
// copies of the site at iPhone Duo, iPhone, iPad and desktop sizes.
import { webkit, chromium } from 'playwright';
import fs from 'node:fs';

const OUT = process.argv[2] || 'shots';
fs.mkdirSync(OUT, { recursive: true });

const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const touch = (w, h, ua = IOS_UA) => ({
  viewport: { width: w, height: h },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: ua,
});

const DEVICES = {
  'duo-inner-landscape': touch(951, 540, IPAD_DESKTOP_UA),
  'duo-inner-portrait': touch(669, 820, IPAD_DESKTOP_UA),
  'duo-outer': touch(466, 590),
  'iphone-pro-max': touch(430, 740),
  'iphone': touch(393, 660),
  'iphone-se': touch(375, 548),
  'ipad-portrait': { viewport: { width: 820, height: 1100 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPAD_DESKTOP_UA },
  'desktop-1440': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  'desktop-1100': { viewport: { width: 1100, height: 800 }, deviceScaleFactor: 1 },
};

const SITES = { before: 'http://127.0.0.1:8081/navportfolio/', after: 'http://127.0.0.1:8082/navportfolio/' };
const ENGINES = { webkit, chromium };
const only = (process.env.ENGINES || 'webkit,chromium').split(',');

const report = {};
for (const engName of only) {
  const browser = await ENGINES[engName].launch();
  for (const [dev, opts] of Object.entries(DEVICES)) {
    if (engName === 'chromium' && dev.startsWith('desktop')) continue;
    for (const [which, url] of Object.entries(SITES)) {
      const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'networkidle' });
      // walk the page so on-view effects run, then return to top
      await page.evaluate(async () => {
        const step = window.innerHeight * 0.8;
        for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 60));
        }
        window.scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 400));
      });
      const tag = `${engName}__${dev}__${which}`;
      await page.screenshot({ path: `${OUT}/${tag}__top.png`, scale: 'css' });
      await page.screenshot({ path: `${OUT}/${tag}__full.png`, fullPage: true, scale: 'css' });
      report[tag] = await page.evaluate(() => {
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
        };
        const small = [];
        document.querySelectorAll('a[href], button').forEach((el) => {
          if (!vis(el) || el.closest('[data-dither-phone]')) return;
          const r = el.getBoundingClientRect();
          if (r.height < 40 || r.width < 40)
            small.push(`${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 28)} ${Math.round(r.width)}x${Math.round(r.height)}`);
        });
        const fontCounts = {};
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const t = walker.currentNode;
          if (!t.textContent.trim()) continue;
          const el = t.parentElement;
          if (!el || !vis(el) || el.closest('[data-dither-phone]')) continue;
          const fs = getComputedStyle(el).fontSize;
          fontCounts[fs] = (fontCounts[fs] || 0) + 1;
        }
        const aside = document.querySelector('aside');
        const main = document.querySelector('main');
        return {
          innerWidth, innerHeight, dpr: devicePixelRatio,
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          coarse: matchMedia('(pointer: coarse)').matches,
          hoverNone: matchMedia('(hover: none)').matches,
          asideRect: aside && aside.getBoundingClientRect().toJSON(),
          mainRect: main && main.getBoundingClientRect().toJSON(),
          smallTapTargets: small,
          fontCounts,
        };
      });
      await ctx.close();
    }
  }
  await browser.close();
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
