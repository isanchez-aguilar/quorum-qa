'use strict';
const { scrubForDisplay, redact } = require('./scrub.cjs');

const { createHash } = require('node:crypto');
const VIEWPORT = Object.freeze({ width: 1280, height: 800 });
const CHROMIUM_ARGS = Object.freeze(['--no-sandbox', '--disable-dev-shm-usage']);
const MAX_BYTES = 2 * 1024 * 1024;
// about:blank and other opaque URLs have no absolute path; record none.
const pathname = value => { try { const path = new URL(value).pathname; return path.startsWith('/') ? path : ''; } catch { return ''; } };

// Runs in the page. Return only matched snippets; redact before bounding them outside.
function inspectBody() {
  const text = document.body?.innerText || '';
  const visible = [...document.querySelectorAll('img,svg,canvas,video,input')].some(element => {
    const style = getComputedStyle(element); const rect = element.getBoundingClientRect();
    return style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.display !== 'none'
      && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
  });
  const patterns = [/\bat [\w.$<>]+ \([^\n)]*:\d+:\d+\)/, /\bTypeError:/, /\bReferenceError:/, /\bSyntaxError:/,
    /\bundefined\b/, /\[object Object\]/, /\bNaN\b/, /\bInternal Server Error\b/, /\bECONNREFUSED\b/, /^\s*\{\s*"(?:error|message)"/];
  const snippets = [];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) snippets.push(match[0]);
  }
  return { blank: text.trim() === '' && !visible, snippets };
}

// Runs in the page, once per layout size. Each problem is one short sentence with no
// measurement, so the same defect has the same signature at base and head.
function inspectLayout() {
  const problems = new Set();
  const root = document.documentElement;
  if (!document.body) return [];
  // The page's own overflow can sit on either element; hidden there, nothing scrolls.
  const pageHides = axis => [root, document.body].some(element => ['hidden', 'clip'].includes(getComputedStyle(element)[axis]));
  if (root.scrollWidth > root.clientWidth + 1 && !pageHides('overflowX')) problems.add('the page scrolls sideways');
  const shown = element => {
    const style = getComputedStyle(element); const box = element.getBoundingClientRect();
    // An invisible ancestor hides its children without changing their own opacity.
    if (element.checkVisibility && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    // A 1px box is text for screen readers only.
    return style.visibility === 'visible' && Number(style.opacity) !== 0 && box.width > 1 && box.height > 1;
  };
  const lines = range => new Set([...range.getClientRects()].filter(box => box.width > 0.5).map(box => Math.round(box.top))).size;
  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, 4 /* SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue || ''; const element = node.parentElement;
    if (!element || !text.trim() || element.closest('script, style, noscript, option, pre, code') || !shown(element)) continue;
    range.selectNodeContents(node);
    // With automatic hyphens the browser may split a word on purpose.
    if (lines(range) > 1 && getComputedStyle(element).hyphens !== 'auto') for (const token of text.matchAll(/\S+/g)) {
      // Emails, links and codes may break anywhere; words may not.
      if (/[@/_\d]|\w\.\w/.test(token[0])) continue;
      for (const word of token[0].matchAll(/[\p{L}\p{M}]{3,}/gu)) {
        // Scripts written without spaces, and Korean, break between any two characters.
        if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(word[0])) continue;
        range.setStart(node, token.index + word.index); range.setEnd(node, token.index + word.index + word[0].length);
        if (lines(range) > 1) problems.add('the word "' + word[0].slice(0, 40) + '" is split across lines');
      }
    }
    // The box that clips may hold the text in a span or a link. Text wholly outside it is hidden on purpose.
    let holder = element;
    while (getComputedStyle(holder).display === 'inline' && holder.parentElement) holder = holder.parentElement;
    const style = getComputedStyle(holder); const clip = holder.getBoundingClientRect();
    range.selectNodeContents(node); const ink = range.getBoundingClientRect();
    if (['hidden', 'clip'].includes(style.overflowX) && clip.width > 1 && clip.height > 1 && style.textOverflow !== 'ellipsis' && ink.left < clip.right && ink.right > clip.left
      && (ink.right > clip.right + 1 || ink.left < clip.left - 1)) {
      problems.add('the text "' + text.trim().slice(0, 40) + '" is cut off');
    }
  }
  // An ellipsis is fine in a list; a heading that loses a word no longer names its screen.
  for (const heading of document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')) {
    if (!shown(heading)) continue;
    for (const element of [heading, ...heading.querySelectorAll('*')]) {
      if (!shown(element)) continue;
      const style = getComputedStyle(element);
      const oneLine = style.textOverflow === 'ellipsis' && ['hidden', 'clip'].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      const clamped = !['none', ''].includes(style.webkitLineClamp || '') && ['hidden', 'clip'].includes(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
      if (oneLine || clamped) { problems.add('the heading "' + heading.textContent.trim().slice(0, 40) + '" loses part of its text'); break; }
    }
  }
  // A list that scrolls under a fixed header gets what the header leaves. When the page
  // itself cannot scroll and that is a sliver, nothing in the list can be reached.
  // Content past the end of a page that hides its overflow cannot be scrolled to either.
  const pageScrolls = root.scrollHeight > root.clientHeight + 1 && !pageHides('overflowY');
  if (!pageScrolls) for (const list of document.querySelectorAll('body *')) {
    if (list.closest('pre, textarea, select, [aria-hidden="true"], [role="listbox"], [role="menu"]')) continue;
    const style = getComputedStyle(list);
    if (!['auto', 'scroll'].includes(style.overflowY) || style.visibility !== 'visible' || Number(style.opacity) === 0) continue;
    if (list.checkVisibility && !list.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    // A closed accordion is meant to have no height.
    if (style.maxHeight === '0px' || /^0(px)?$/.test(list.style?.height ?? '')) continue;
    if (list.clientWidth >= root.clientWidth * 0.6 && list.clientHeight < 96 && list.scrollHeight >= Math.max(192, list.clientHeight * 3)) {
      problems.add('the list "' + (list.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '" has almost no room to scroll');
    }
  }
  // Near misses: most of a stack shares a left edge and one block sits 1.5-8px off it.
  // A deliberate indent is larger; centred blocks have equal margins.
  for (const stack of document.querySelectorAll('main, main *, [role="main"], [role="main"] *')) {
    if (stack.children.length < 3) continue;
    const boxes = [...stack.children].filter(child => shown(child) && !['fixed', 'absolute'].includes(getComputedStyle(child).position))
      .map(child => ({ child, box: child.getBoundingClientRect() }));
    if (boxes.length < 3 || boxes.some((item, index) => index > 0 && item.box.top < boxes[index - 1].box.bottom - 1)) continue;
    const edges = new Map();
    for (const { box } of boxes) { const left = Math.round(box.left); edges.set(left, (edges.get(left) || 0) + 1); }
    const [edge, count] = [...edges].sort((a, b) => b[1] - a[1])[0];
    if (count * 2 <= boxes.length) continue;
    // Blocks that end together are aligned to the right, whatever their left edges do.
    if (boxes.every(({ box }) => Math.abs(box.right - boxes[0].box.right) <= 1) && boxes.some(({ box }) => Math.abs(box.width - boxes[0].box.width) > 1)
      && ['flex-end', 'end', 'right'].includes(getComputedStyle(stack).alignItems)) continue;
    const outer = stack.getBoundingClientRect();
    for (const { child, box } of boxes) {
      const off = Math.abs(box.left - edge);
      const centred = Math.abs(box.left - outer.left - (outer.right - box.right)) <= 1;
      if (off >= 1.5 && off <= 8 && !centred) problems.add('the block "' + (child.textContent || child.tagName).trim().slice(0, 40) + '" is a few pixels off the left edge of its column');
    }
  }
  // One past the cap, so the collector can say that some were left out.
  return [...problems].slice(0, 11);
}

async function run({ playwright, plan, now = Date.now }) {
  const report = { version: 1, runs: plan.flows.flatMap(flow => [1, 2].map(run => ({
    flow: flow.name, run, completed: false, observations: [], blockedExternal: Object.create(null), notes: [],
  }))) };
  const shots = [];
  Object.defineProperty(report, 'shots', { value: shots });
  const shotBudget = Math.floor(6 * 1024 * 1024 / plan.flows.length);
  // Reserve bounded metadata space (hosts, notes and completion) before observations.
  let bytes = Buffer.byteLength(JSON.stringify(report)); let total = 0; let sizeCapped = false;
  const reserve = report.runs.length * 16000;
  const clean = text => scrubForDisplay(redact(text, plan));
  const infrastructure = (result, error) => {
    result.completed = false;
    const message = clean(String(error.message ?? error));
    if (message.length > 2000 && !result.notes.includes('cap: message')) result.notes.push('cap: message');
    // Reserve includes one infrastructure failure per run, even after observation caps.
    if (result.observations.some(item => item.errorClass === 'infrastructure')) return;
    if (result.observations.length >= 200) { result.observations.pop(); result.notes.push('cap: observations per run'); }
    result.observations.push({ kind: 'flow-failure', step: 0, errorClass: 'infrastructure', message: message.slice(0, 2000) });
  };
  let browser;
  try { browser = await playwright.chromium.launch({ args: CHROMIUM_ARGS }); }
  catch (error) { for (const result of report.runs) infrastructure(result, error); return report; }
  try {
    for (let index = 0; index < report.runs.length; index++) {
      const result = report.runs[index]; const flow = plan.flows[Math.floor(index / 2)];
      let context; let page; let step = 0; let active = true; let expected; let currentAction;
      const requests = new WeakMap();
      let shotBytes = 0; let shotCount = 0; let shotBudgetHit = false;
      let deadline = now() + (plan.flowTimeoutSeconds ?? 60) * 1000;
      const note = message => { if (!result.notes.includes(message)) result.notes.push(message); };
      const add = observation => {
        if (!active) return;
        const cap = 2000;
        observation.message = clean(observation.message);
        if (observation.message.length > cap) note('cap: message');
        observation.message = observation.message.slice(0, cap);
        if (observation.path) observation.path = scrubForDisplay('http://runtime' + redact(observation.path, plan)).slice('http://runtime'.length);
        if (observation.path?.length > 500) { note('cap: path'); observation.path = observation.path.slice(0, 500); }
        if (result.observations.length >= 200) { note('cap: observations per run'); return; }
        if (total >= 2000 - report.runs.length) { note('cap: observations per report'); return; }
        const size = Buffer.byteLength(JSON.stringify(observation)) + 1;
        if (sizeCapped || bytes + size + reserve > MAX_BYTES) { sizeCapped = true; note('cap: report size'); return; }
        bytes += size; total++; result.observations.push(observation);
      };
      const event = (kind, message, fields = {}) => add({ kind, step, path: pathname(page.url()), message, ...fields });
      const timeout = () => Object.assign(new Error('Flow timeout'), { name: 'TimeoutError' });
      async function bounded(operation, limit) {
        const remaining = Math.min(limit, deadline - now());
        if (remaining <= 0) throw timeout();
        let timer;
        try { return await Promise.race([Promise.resolve().then(operation), new Promise((_, reject) => { timer = setTimeout(() => reject(timeout()), remaining); })]); }
        finally { clearTimeout(timer); }
      }
      try {
        context = await bounded(async () => {
          const created = await browser.newContext({ serviceWorkers: 'block', viewport: VIEWPORT });
          if (!active) { await created.close(); throw timeout(); }
          return created;
        }, Infinity);
        await bounded(() => context.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return route.continue();
          if (active && url.hostname) {
            const host = clean(url.hostname);
            if (Object.hasOwn(result.blockedExternal, host)) result.blockedExternal[host]++;
            else if (['__proto__', 'constructor', 'prototype'].includes(url.hostname)) note('cap: external hosts');
            else if (sizeCapped || bytes + reserve + 300 > MAX_BYTES) { sizeCapped = true; note('cap: report size'); }
            else if (Object.keys(result.blockedExternal).length < 200) { result.blockedExternal[host] = 1; bytes += 300; }
            else note('cap: external hosts');
          }
          return route.fulfill({ status: 204, body: '' });
        }), Infinity);
        page = await bounded(() => context.newPage(), Infinity);
        page.on('request', request => { if (active) requests.set(request, step); });
        page.on('console', message => { if (message.type() === 'error') event('console', message.text()); });
        page.on('pageerror', error => event('pageerror', String(error.message ?? error)));
        page.on('response', response => {
          const status = response.status(); if (status < 400) return;
          const request = response.request(); const type = request.resourceType();
          const resourceType = ['document', 'script', 'stylesheet', 'image', 'font', 'fetch', 'xhr'].includes(type) ? type : 'other';
          const path = pathname(response.url());
          const isExpected = status < 500 && expected?.includes(status) && requests.get(request) === step
            && (['fetch', 'xhr'].includes(type) || type === 'document' && request.isNavigationRequest() && request.frame() === page.mainFrame());
          event('http', `${status} ${path}`, { path, status, resourceType, ...(isExpected ? { expected: true } : {}) });
        });
        page.on('requestfailed', request => event('requestfailed', request.failure()?.errorText ?? 'Request failed', { path: pathname(request.url()) }));
        for (step = 0; step < flow.steps.length; step++) {
          const action = flow.steps[step]; const timeoutMs = (action.timeoutSeconds ?? plan.stepTimeoutSeconds ?? 10) * 1000;
          currentAction = Object.keys(action).find(key => ['goto', 'click', 'fill', 'press', 'waitForUrl', 'waitForSelector', 'wait'].includes(key));
          expected = ['goto', 'click'].includes(currentAction) ? action.expectStatus : undefined;
          await bounded(async () => {
            const options = { timeout: Math.min(timeoutMs, deadline - now()) };
            const url = path => new URL(path, new URL(plan.readyUrl).origin).href;
            if (currentAction === 'goto') await page.goto(url(action.goto), options);
            else if (currentAction === 'click') await page.click(action.click, options);
            else if (currentAction === 'fill') await page.fill(action.fill, action.value, options);
            else if (currentAction === 'press') await page.press(action.press, action.key, options);
            else if (currentAction === 'waitForUrl') await page.waitForURL(url(action.waitForUrl), options);
            else if (currentAction === 'waitForSelector') await page.waitForSelector(action.waitForSelector, options);
            else await page.waitForTimeout(action.wait);
            if (!active) return;
            if (['goto', 'click', 'press', 'waitForUrl', 'waitForSelector'].includes(currentAction)) {
              await page.waitForLoadState('domcontentloaded', options);
              try { await page.waitForLoadState('networkidle', { timeout: Math.min(2000, options.timeout) }); }
              catch (error) { if (error.name !== 'TimeoutError') throw error; }
              if (!active) return;
              const body = await page.evaluate(inspectBody);
              if (!active) return;
              if (body.truncated) note('cap: message');
              if (body.blank) event('blank', 'blank');
              for (const snippet of body.snippets) event('technicalText', snippet);
            }
          }, timeoutMs);
          // Outside the step timer, like the screenshot: resizing the page has its own bound.
          if (plan.layout && ['goto', 'click', 'press', 'waitForUrl', 'waitForSelector'].includes(currentAction)) {
            const started = now(); const budget = plan.layout.viewports.length * 1000; let timer; let measuring = true;
            const measure = async () => {
              for (const [width, height] of plan.layout.viewports) {
                if (!measuring) return;
                await page.setViewportSize({ width, height });
                // Let a component that listens to the media query draw itself again.
                await page.waitForTimeout(100);
                const problems = await page.evaluate(inspectLayout);
                if (!measuring) return;
                if (problems.length > 10) note('cap: layout problems');
                for (const problem of problems.slice(0, 10)) event('layout', width + 'x' + height + ': ' + problem);
              }
            };
            try { await Promise.race([measure(), new Promise((_, reject) => { timer = setTimeout(() => reject(timeout()), budget); })]); }
            catch { note('cap: layout sizes not measured'); }
            finally {
              measuring = false; clearTimeout(timer);
              let restore;
              try { await Promise.race([page.setViewportSize(VIEWPORT), new Promise((_, reject) => { restore = setTimeout(() => reject(timeout()), 1000); })]); }
              catch { note('cap: layout sizes not measured'); }
              finally { clearTimeout(restore); }
              deadline += Math.max(0, Math.min(budget, now() - started));
            }
          }
          // Outside the step timer: capture has its own bound and cannot consume flow time.
          if (plan.screenshots && ['goto', 'click', 'press', 'waitForUrl', 'waitForSelector'].includes(currentAction)) {
            const started = now(); let timer;
            try {
              const image = await Promise.race([
                Promise.resolve().then(() => page.screenshot({ type: 'jpeg', quality: 70, fullPage: false, animations: 'disabled', caret: 'hide', timeout: 5000 })),
                new Promise((_, reject) => { timer = setTimeout(() => reject(timeout()), 5000); }),
              ]);
              if (image.length > 300 * 1024) note('cap: screenshot size');
              else if (shotCount >= 10) note('cap: screenshot count');
              else if (shotBudgetHit || shotBytes + image.length > shotBudget) { shotBudgetHit = true; note('cap: screenshot budget'); }
              else {
                shotCount++; shotBytes += image.length;
                if (result.run === 1) shots.push({ flow: flow.name, step, mime: 'image/jpeg', bytes: image.length,
                  sha256: createHash('sha256').update(image).digest('hex'), data: image.toString('base64') });
              }
            } catch { note('cap: screenshot failed'); }
            finally { clearTimeout(timer); deadline += Math.max(0, Math.min(5000, now() - started)); }
          }
          expected = undefined;
        }
        result.completed = true;
      } catch (error) {
        const message = String(error.message ?? error);
        const errorClass = !currentAction ? 'infrastructure' : error.name === 'TimeoutError' || /timed? ?out|timeout/i.test(message) ? 'timeout'
          : /selector|No element|strict mode violation/i.test(message) ? 'selector'
          : /net::|navigation|navigate/i.test(message) ? 'navigation' : 'other';
        add({ kind: 'flow-failure', step: Math.min(step, flow.steps.length - 1), errorClass, message });
      } finally {
        active = false; expected = undefined;
        if (context) try { await context.close(); } catch (error) { infrastructure(result, error); }
      }
    }
  } finally { try { await browser.close(); } catch (error) { for (const result of report.runs) infrastructure(result, error); } }
  return report;
}

module.exports = { run, inspectLayout, CHROMIUM_ARGS, VIEWPORT };
if (require.main === module) {
  const fs = require('node:fs/promises');
  const [planPath, reportPath] = process.argv.slice(2);
  (async () => {
    const plan = JSON.parse(await fs.readFile(planPath, 'utf8'));
    const report = await run({ playwright: require('/quorum/playwright/node_modules/playwright-core'), plan });
    await fs.writeFile(reportPath, JSON.stringify(report));
  })().catch(() => { process.exitCode = 1; });
}
