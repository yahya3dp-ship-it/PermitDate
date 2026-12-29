// يبني تنسيق الصفحة وأيقوناتها مسبقًا في assets/app.css، بدل أن يولّدها المتصفح ويحمّل مكتباتها كاملة عند كل فتح.
// يُشغَّل بعد كل تعديل في index.html:  cd tools && npm install && npm run build
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import subsetFont from 'subset-font';
import config from './tailwind.config.js';

const root = new URL('../', import.meta.url), page = new URL('index.html', root), require = createRequire(import.meta.url);
const html = readFileSync(page, 'utf8');

// 1) الأيقونات: تُؤخذ من Font Awesome الأيقونات المستخدمة في الصفحة وحدها
const used = new Set(html.match(/\bfa-[a-z0-9-]+/g));
const fa = file => require.resolve('@fortawesome/fontawesome-free/' + file);
const icons = postcss.parse(readFileSync(fa('css/all.css'), 'utf8')), chars = new Set(), found = new Set();
icons.walkComments(c => c.remove());
icons.walkAtRules(rule => { if (rule.name !== 'font-face') rule.remove(); }); // لا حركة في أيقونات الصفحة
icons.walkRules(rule => {
    const keep = rule.selectors.filter(s => s === ':root' || s === ':host' || [...used].some(name => new RegExp(`\\.${name}(?![\\w-])`).test(s)));
    if (!keep.length) return rule.remove();
    rule.selectors = keep;
    rule.walkDecls('content', d => {
        chars.add(String.fromCodePoint(parseInt(d.value.replace(/["\\]/g, ''), 16)));
        used.forEach(name => { if (keep.some(s => s.startsWith(`.${name}:`))) found.add(name); });
    });
});
const styles = ['fa-solid', 'fa-regular', 'fa-brands'], missing = [...used].filter(n => !found.has(n) && !styles.includes(n));
if (missing.length) throw new Error('أيقونات غير موجودة في Font Awesome: ' + missing.join(', '));
const faces = [];
icons.walkAtRules('font-face', rule => {
    let family, file;
    rule.walkDecls('font-family', d => { family = d.value; });
    rule.walkDecls('src', d => { file = d.value.match(/webfonts\/(fa-(solid|regular|brands)[\w-]+)\.woff2/)?.[1]; });
    if (!file || !/Font Awesome 6/.test(family)) return rule.remove();
    faces.push([rule, file]);
});
for (const [rule, file] of faces) {
    const font = await subsetFont(readFileSync(fa(`webfonts/${file}.ttf`)), [...chars].join(''), { targetFormat: 'woff2' });
    rule.walkDecls('src', d => { d.value = `url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")`; });
}

// 2) التنسيق: يُبنى من أسماء الأصناف المكتوبة في الصفحة
const { css } = await postcss([tailwind({ ...config, content: [{ raw: html, extension: 'html' }] })])
    .process('@tailwind base;@tailwind components;@tailwind utilities;', { from: undefined });

const out = '/* ملف مبني من tools/build.mjs، فلا يُعدَّل باليد. الأيقونات من Font Awesome Free 6.5.1 (CC BY 4.0، SIL OFL 1.1) */\n' + icons.toString().trim() + '\n' + css;
writeFileSync(new URL('assets/app.css', root), out);
// الرقم في آخر الرابط يتغيّر مع المحتوى، فلا يعرض المتصفح تنسيقًا قديمًا مع صفحة جديدة
const version = createHash('sha256').update(out).digest('hex').slice(0, 8);
const next = html.replace(/assets\/app\.css(\?v=\w+)?/, `assets/app.css?v=${version}`);
if (!next.includes(`assets/app.css?v=${version}`)) throw new Error('رابط assets/app.css غير موجود في index.html');
writeFileSync(page, next);
console.log('assets/app.css', out.length, version, 'icons', found.size);
