#!/usr/bin/env node
// Layout audit: opens the site's pages in headless Chrome at three widths, with motion on, and reports
// layout bugs a reader would see. Then it opens the things that only appear on demand (the search
// palette, the "More pages" menu, the file drawer on a phone, code tooltips, the tour, the hero's theorem
// switcher, the paste page's examples) and checks those too.
//
// It reports:
//   - text that leaves its box, sideways or downward, and text pushed off the screen;
//   - buttons, chips, badges and cards that stick out of the frame around them;
//   - text drawn on top of other text;
//   - position: fixed elements (tour, tooltips, drawers) trapped by a transformed ancestor, which puts
//     them in the wrong place;
//   - overlays that open off screen, under the header, or away from what they point at;
//   - a tour spotlight that does not surround its target.
//
// No dependencies: it drives Chrome over the DevTools protocol with Node's built-in WebSocket (Node 22+).
//
// usage: node bench/layout-audit.mjs [base-url] [options]
//   base-url            default http://localhost:3000
//   --widths 1280,820,375
//   --pages home,theorem   only these pages (names below); scenarios run on the pages they need
//   --no-interactive    pages only, no opened overlays
//   --shots DIR         save a screenshot of every page and opened overlay
//   --settle MS         wait after each load for streaming and fades (default 2500)
// Exits with code 1 when it finds a problem. Chrome: $CHROME, else the usual install locations.

import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ---------------------------------------------------------------- options

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : dflt; };
const base = (argv[0] && !argv[0].startsWith("--") ? argv[0] : "http://localhost:3000").replace(/\/$/, "");
const widths = opt("widths", "1280,820,375").split(",").map(Number);
const only = opt("pages", "") ? new Set(opt("pages").split(",")) : null;
const interactive = !argv.includes("--no-interactive");
const shots = opt("shots", "");
const settle = Number(opt("settle", "2500"));
if (shots) mkdirSync(shots, { recursive: true });

// The home page's examples, at the commits they are pinned to (so the pages do not change under us).
const MATHLIB = "/leanprover-community/mathlib4?ref=aad247f928b1eb7c58478742119fdd15a37f0ffd";
const EUCLID_FILE = `${MATHLIB}&file=Mathlib%2FData%2FNat%2FPrime%2FInfinite.lean`;
const PAGES = {
  home: "/",
  "paper-saved": "/YuvalFilmus/chvatal-lean?ref=ce14d99e2712a46c52f859bfc3d2f2ef4ec5afc3&view=paper&file=Chvatal%2FMain.lean",
  "paper-sheet": "/laughinggas/Lean_TCS?ref=b1b97ced4ba0c95ed73c70f72f7d014bbd9a2d67&view=paper&file=LeanTCS%2FWeek1.lean",
  paste: "/paste",
  "paste-case": "/paste?case=hidden-sorry",
  search: "/search?q=prime",
  about: "/about",
  report: "/report",
  translator: "/translator",
  accuracy: "/accuracy",
  study: "/study",
  privacy: "/privacy",
  theorem: `${EUCLID_FILE}&decl=Nat.exists_infinite_primes`,
  file: EUCLID_FILE,
  repo: MATHLIB,
  pfr: "/teorth/pfr?ref=1899ce8ed95fc310cce53d4c7ecfa2beb20ebec4&file=PFR%2FMain.lean",
  cslib: "/leanprover/cslib?ref=c97167423a85693ad30805ca57699cad4a7762e9&file=Cslib%2FFoundations%2FSemantics%2FLTS%2FBasic.lean",
};

// ---------------------------------------------------------------- Chrome over the DevTools protocol

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const fixed = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].find((p) => existsSync(p));
  if (fixed) return fixed;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try { return execFileSync("which", [name], { encoding: "utf8" }).trim(); } catch { /* next */ }
  }
  throw new Error("Chrome not found; set CHROME to its path");
}

class Chrome {
  static async launch() {
    const profile = mkdtempSync(join(tmpdir(), "lean-lens-audit-"));
    const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--no-default-browser-check", "--hide-scrollbars", "--mute-audio", "about:blank"];
    if (process.env.CI) args.unshift("--no-sandbox"); // CI runners do not allow Chrome's sandbox
    const proc = spawn(findChrome(), args, { stdio: ["ignore", "ignore", "pipe"] });
    const url = await new Promise((resolve, reject) => {
      let buf = "";
      const t = setTimeout(() => reject(new Error("Chrome did not start")), 30000);
      proc.stderr.on("data", (d) => {
        buf += d;
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
        if (m) { clearTimeout(t); resolve(m[1]); }
      });
      proc.on("exit", (code) => reject(new Error(`Chrome exited (${code})`)));
    });
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    return new Chrome(proc, ws, profile);
  }

  constructor(proc, ws, profile) {
    Object.assign(this, { proc, ws, profile, next: 0, pending: new Map(), listeners: new Set() });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      const p = m.id && this.pending.get(m.id);
      if (!p) {
        for (const l of this.listeners) l(m);
        return;
      }
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    };
  }

  send(method, params = {}, sessionId) {
    const id = ++this.next;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => { if (this.pending.delete(id)) reject(new Error(`${method} timed out`)); }, 45000);
    });
  }

  async newPage(width) {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(this, sessionId, targetId);
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    const mobile = width < 600;
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile });
    if (mobile) await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    return page;
  }

  async close() {
    const exited = this.proc.exitCode !== null ? Promise.resolve() : new Promise((r) => this.proc.once("exit", r));
    try { await this.send("Browser.close"); } catch { /* already gone */ }
    // Chrome keeps writing its profile for a moment after closing: wait for it to exit (at most 5 s).
    await Promise.race([exited, sleep(5000)]);
    this.proc.kill();
    this.ws.close();
    try {
      rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // the throwaway profile made in launch()
    } catch { /* a leftover folder in the temp directory is harmless */ }
  }
}

class Page {
  constructor(chrome, sessionId, targetId) { Object.assign(this, { chrome, sessionId, targetId }); }
  send(method, params) { return this.chrome.send(method, params, this.sessionId); }

  waitFor(method, ms) {
    return new Promise((resolve) => {
      const l = (m) => { if (m.sessionId === this.sessionId && m.method === method) done(true); };
      const done = (v) => { clearTimeout(t); this.chrome.listeners.delete(l); resolve(v); };
      const t = setTimeout(() => done(false), ms);
      this.chrome.listeners.add(l);
    });
  }

  async goto(url) {
    const loaded = this.waitFor("Page.loadEventFired", 30000);
    await this.send("Page.navigate", { url });
    await loaded;
    // The paper view lays out entries only near the screen; lay out all of them, or their boxes are guesses.
    await this.send("Runtime.evaluate", { expression: `document.head.appendChild(Object.assign(document.createElement("style"), { textContent: ".paper-entry { content-visibility: visible !important; }" }))` });
    await sleep(settle);
  }

  async eval(fn, ...args) {
    const expression = `(${fn})(${args.map((a) => JSON.stringify(a)).join(",")})`;
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  /** The centre of the first visible match, scrolled into view; null if there is none. */
  async locate(sel) {
    return this.eval(async (sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      await new Promise((r) => setTimeout(r, 250));
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel);
  }

  async hover(sel) {
    const at = await this.locate(sel);
    if (at) await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    return at;
  }

  async click(sel) {
    const at = await this.locate(sel);
    if (!at) return false;
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    }
    return true;
  }

  async key(key, code = key, keyCode = 27) {
    for (const type of ["keyDown", "keyUp"]) await this.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode });
  }

  async type(text) { await this.send("Input.insertText", { text }); }

  async shot(name) {
    if (!shots) return;
    const { data } = await this.send("Page.captureScreenshot", { format: "jpeg", quality: 60 });
    writeFileSync(join(shots, `${name.replace(/[^a-z0-9]+/gi, "-")}.jpg`), Buffer.from(data, "base64"));
  }

  close() { return this.chrome.send("Target.closeTarget", { targetId: this.targetId }); }
}

// ---------------------------------------------------------------- the checks (run inside the page)

/** Everything wrong with the layout as it is drawn now. */
function audit() {
  const out = [];
  const seen = new Set();
  const add = (key, text) => { if (!seen.has(key)) { seen.add(key); out.push(text); } };
  const W = document.documentElement.clientWidth;
  const name = (e) => {
    const c = typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    const t = (e.innerText || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 36);
    return `${e.tagName.toLowerCase()}${c}${t ? ` "${t}"` : ""}`;
  };
  const visible = (e) => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.opacity !== "0";
  };
  const isBox = (e) => {
    const cs = getComputedStyle(e);
    if (cs.display === "inline" || cs.display === "contents") return false;
    return cs.backgroundColor !== "rgba(0, 0, 0, 0)" || cs.backgroundImage !== "none" || parseFloat(cs.borderLeftWidth) > 0 || cs.boxShadow !== "none";
  };
  const clipsOrScrolls = (p) => { const cs = getComputedStyle(p); return /auto|scroll|hidden|clip/.test(cs.overflowX + cs.overflowY); };
  const boxOf = (el) => { let b = el.parentElement; while (b && b !== document.body && !isBox(b)) b = b.parentElement; return b && b !== document.body ? b : null; };
  const between = (el, box, test) => { for (let p = el.parentElement; p && p !== box; p = p.parentElement) if (test(p)) return true; return false; };
  const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false; };
  // Not drawn, or not text a reader sees: closed menus, the hidden MathML copy of formulas, screen-reader text.
  const skip = (el) => el.closest('script,style,svg,.katex-mathml,[aria-hidden="true"],.sr-only,.skip-link') || (el.closest("details:not([open])") && !el.closest("summary"));
  // Things drawn over the page (the floating header, menus, dialogs): their text may cover the page's,
  // which scrolls under them, but text in the same layer must not overlap.
  const layer = (el) => el.closest('.topbar,[role="dialog"],[role="tooltip"],.palette-backdrop,.dialog-backdrop,.top-more-menu,.sidebar.open,.tour');
  // The part of a rectangle that shows: scrolled-away rows of a list are clipped, not drawn.
  const clipRect = (el, r) => {
    let { left, top, right, bottom } = r;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const c = p.getBoundingClientRect();
        left = Math.max(left, c.left); right = Math.min(right, c.right); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
      }
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };

  if (document.documentElement.scrollWidth > W + 1) add("page", `page scrolls sideways (${document.documentElement.scrollWidth}px wide on a ${W}px screen)`);

  // 1. Text that leaves its box, sideways or downward, or leaves the screen.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || skip(el) || !visible(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5);
    if (!rects.length) continue;
    let L = Math.min(...rects.map((r) => r.left)), R = Math.max(...rects.map((r) => r.right));
    let T = Math.min(...rects.map((r) => r.top)), B = Math.max(...rects.map((r) => r.bottom));
    for (let p = el; p && p !== document.body; p = p.parentElement) { // clipped on purpose counts only as far as it shows
      const cs = getComputedStyle(p);
      if (/hidden|clip/.test(cs.overflowX)) { const c = p.getBoundingClientRect(); R = Math.min(R, c.right); L = Math.max(L, c.left); }
      if (/hidden|clip/.test(cs.overflowY)) { const c = p.getBoundingClientRect(); B = Math.min(B, c.bottom); T = Math.max(T, c.top); }
    }
    if ((R > W + 1 || L < -1) && !inScroller(el)) { add("off" + name(el), `off screen by ${Math.round(Math.max(R - W, -L))}px: ${name(el)}`); continue; }
    const box = boxOf(el);
    if (!box || between(el, box, clipsOrScrolls) || /auto|scroll/.test(getComputedStyle(box).overflowX)) continue;
    const b = box.getBoundingClientRect();
    const side = Math.max(R - b.right, b.left - L), down = Math.max(B - b.bottom, b.top - T);
    if (side > 1.5) add("x" + name(box) + name(el), `text out of its box by ${Math.round(side)}px (sideways): ${name(el)} in ${name(box)}`);
    else if (down > 2) add("y" + name(box) + name(el), `text out of its box by ${Math.round(down)}px (downward): ${name(el)} in ${name(box)}`);
  }

  // 2. Controls, badges and pictures sticking out of the frame around them.
  for (const el of document.querySelectorAll("button, .btn, .chip, .pill, .badge, .kbd, input, select, textarea, img, .verdict, .card, .home-card")) {
    if (skip(el) || !visible(el) || getComputedStyle(el).position === "fixed") continue;
    const box = boxOf(el);
    if (!box || between(el, box, clipsOrScrolls) || clipsOrScrolls(box)) continue;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    const over = Math.max(r.right - b.right, b.left - r.left, r.bottom - b.bottom, b.top - r.top);
    if (over > 2) add("f" + name(el), `sticks out of its frame by ${Math.round(over)}px: ${name(el)} in ${name(box)}`);
  }

  // 3. Text drawn on top of other text (line box by line box, so a wrapped link does not count).
  const leaves = [...document.querySelectorAll("body *")].filter((e) => {
    if (skip(e) || !visible(e)) return false;
    if (![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) return false;
    return getComputedStyle(e).display !== "inline" || e.matches("a, button, span.pill, span.chip");
  }).slice(0, 1200);
  const lines = leaves.map((e) => [...e.getClientRects()].map((r) => clipRect(e, r)).filter((r) => r.width > 1 && r.height > 1));
  const layers = leaves.map(layer);
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    if (layers[i] !== layers[j] || leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
    for (const a of lines[i]) for (const b of lines[j]) {
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 2 && h > 2 && (w * h) / Math.min(a.width * a.height, b.width * b.height) > 0.25) {
        add("o" + name(leaves[i]) + name(leaves[j]), `text on top of text: ${name(leaves[i])} and ${name(leaves[j])}`);
      }
    }
  }

  // 4. Ancestors that capture position: fixed elements. #main holds the tour and the tooltips, which are
  //    only drawn on demand, so it is checked even when nothing fixed is inside it right now.
  const traps = (cs) => cs.transform !== "none" || cs.filter !== "none" || (cs.backdropFilter && cs.backdropFilter !== "none") ||
    cs.perspective !== "none" || /transform|filter|perspective/.test(cs.willChange) || /paint|layout|strict|content/.test(cs.contain) ||
    cs.translate !== "none" || cs.scale !== "none" || cs.rotate !== "none";
  const main = document.querySelector("#main");
  if (main && traps(getComputedStyle(main))) add("tmain", "#main has a transform or filter: the tour, tooltips and other fixed elements inside it will be misplaced");
  for (const f of document.querySelectorAll("body *")) {
    if (getComputedStyle(f).position !== "fixed") continue;
    for (let p = f.parentElement; p && p !== document.body; p = p.parentElement) {
      if (traps(getComputedStyle(p))) { add("tf" + name(f), `fixed ${name(f)} is placed relative to ${name(p)} (it has a transform or filter), not the screen`); break; }
    }
  }
  return out;
}

/** An overlay that should now be open: on screen, below the header, and next to what it points at. */
function overlay(sel, opts) {
  const out = [];
  const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
  if (!el) return [`${opts.label}: did not open (${sel})`];
  const r = el.getBoundingClientRect();
  const W = document.documentElement.clientWidth, H = innerHeight;
  if (r.left < -1 || r.right > W + 1 || r.top < -1 || (opts.fitsHeight !== false && r.bottom > H + 1)) {
    out.push(`${opts.label}: partly off screen (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} on ${W}x${H})`);
  }
  if (opts.belowHeader) {
    const head = document.querySelector(".topbar-inner")?.getBoundingClientRect();
    if (head && r.top < head.bottom - 1) out.push(`${opts.label}: starts ${Math.round(head.bottom - r.top)}px under the header`);
  }
  if (opts.anchor) {
    const a = document.querySelector(opts.anchor)?.getBoundingClientRect();
    if (a) {
      const gapY = Math.max(r.top - a.bottom, a.top - r.bottom, 0);
      const gapX = Math.max(r.left - a.right, a.left - r.right, 0);
      if (gapY > 24 || gapX > 24) out.push(`${opts.label}: drawn ${Math.round(Math.max(gapX, gapY))}px away from what it belongs to`);
    }
  }
  if (el.scrollWidth > el.clientWidth + 1 && !/auto|scroll/.test(getComputedStyle(el).overflowX)) out.push(`${opts.label}: its content is wider than it (${el.scrollWidth} in ${el.clientWidth})`);
  return out;
}

/** The tour's current step: the spotlight must surround one element, 8px out on every side (Tour.tsx). */
function tourStep() {
  const spot = document.querySelector(".tour-spot");
  if (!spot) return null;
  const s = spot.getBoundingClientRect();
  let err = Infinity;
  for (const c of document.querySelectorAll("section, .statement, .parts, .outline, .ai-slot, .search-trigger, .card")) {
    const r = c.getBoundingClientRect();
    err = Math.min(err, Math.abs(r.left - 8 - s.left) + Math.abs(r.top - 8 - s.top) + Math.abs(r.width + 16 - s.width) + Math.abs(r.height + 16 - s.height));
  }
  const card = document.querySelector(".tour-card").getBoundingClientRect();
  const off = card.left < -1 || card.top < -1 || card.right > innerWidth + 1 || card.bottom > innerHeight + 1;
  return { step: document.querySelector(".tour-count")?.textContent.replace(/\s+/g, " ").trim(), err: Math.round(err), off };
}

// ---------------------------------------------------------------- scenarios: things opened on demand

const SCENARIOS = [
  {
    name: "search palette", page: "home",
    async run(p) {
      if (!(await p.click(".search-trigger"))) return ["search palette: no search button"];
      await sleep(500);
      await p.type("prime");
      await sleep(900);
      const found = [...(await p.eval(overlay, ".palette", { label: "search palette" })), ...(await p.eval(audit))];
      await p.shot(`${p.width}-palette`);
      await p.key("Escape");
      return found;
    },
  },
  {
    name: "search palette on a repository page", page: "theorem",
    async run(p) {
      if (!(await p.click(".search-trigger"))) return ["search palette: no search button"];
      await sleep(500);
      await p.type("prime");
      await sleep(900);
      const found = [...(await p.eval(overlay, ".palette", { label: "search palette" })), ...(await p.eval(audit))];
      await p.key("Escape");
      return found;
    },
  },
  {
    name: "more pages menu", page: "home", widths: (w) => w <= 1180, // the menu replaces the links below 1180px
    async run(p) {
      if (!(await p.click(".top-more summary"))) return ["more pages menu: no menu button"];
      await sleep(400);
      const found = [...(await p.eval(overlay, ".top-more-menu", { label: "more pages menu" })), ...(await p.eval(audit))];
      await p.shot(`${p.width}-more-menu`);
      await p.click(".top-more summary");
      return found;
    },
  },
  {
    name: "file drawer", page: "file", widths: (w) => w <= 1100, // the file list is a drawer below 1100px
    async run(p) {
      if (!(await p.click('[aria-label="Show files"]'))) return ["file drawer: no Show files button"];
      await sleep(500);
      const found = [...(await p.eval(overlay, ".sidebar.open", { label: "file drawer", belowHeader: true })), ...(await p.eval(audit))];
      await p.shot(`${p.width}-drawer`);
      return found;
    },
  },
  {
    name: "code tooltip", page: "theorem", widths: (w) => w >= 600, // tooltips need a mouse
    async run(p) {
      const at = await p.hover(".statement-lean [data-tip], pre [data-tip], [data-tip]");
      if (!at) return [];
      await sleep(600);
      await p.eval((x, y) => { // mark what is under the pointer, so the check can find it
        document.querySelectorAll("[data-audit-anchor]").forEach((e) => e.removeAttribute("data-audit-anchor"));
        document.elementFromPoint(x, y)?.closest("[data-tip]")?.setAttribute("data-audit-anchor", "");
      }, at.x, at.y);
      const found = await p.eval(overlay, ".tip", { label: "code tooltip", anchor: "[data-audit-anchor]" });
      await p.shot(`${p.width}-tooltip`);
      return found;
    },
  },
  {
    name: "tour", page: "theorem", query: "&tour=1",
    async run(p) {
      const found = [];
      for (let k = 0; k < 10; k++) {
        await sleep(1400);
        const s = await p.eval(tourStep);
        if (!s) { if (k === 0) found.push("tour: did not start"); break; }
        if (s.err > 6) found.push(`tour step ${s.step}: the spotlight is ${s.err}px off its target`);
        if (s.off) found.push(`tour step ${s.step}: the card is partly off screen`);
        found.push(...(await p.eval(audit)).map((f) => `tour step ${s.step}: ${f}`));
        await p.shot(`${p.width}-tour-${k + 1}`);
        const more = await p.eval(() => {
          const b = [...document.querySelectorAll(".tour-card button")].pop();
          if (!b || /done|finish|close|got it/i.test(b.textContent)) return false;
          b.click();
          return true;
        });
        if (!more) break;
      }
      return found;
    },
  },
  {
    name: "hero theorem switcher", page: "home",
    async run(p) {
      const found = [];
      const names = await p.eval(() => [...document.querySelectorAll('[aria-label="Choose a theorem"] button')].map((b) => b.textContent.trim()));
      for (const n of names) {
        await p.eval((n) => [...document.querySelectorAll('[aria-label="Choose a theorem"] button')].find((b) => b.textContent.trim() === n)?.click(), n);
        await sleep(900);
        found.push(...(await p.eval(audit)).map((f) => `hero "${n}": ${f}`));
      }
      return found;
    },
  },
  {
    name: "paste examples", page: "paste",
    async run(p) {
      const found = [];
      const count = await p.eval(() => document.querySelectorAll(".case-pill").length);
      for (let i = 0; i < Math.min(count, 4); i++) {
        await p.eval((i) => document.querySelectorAll(".case-pill")[i].click(), i);
        await sleep(1500);
        found.push(...(await p.eval(audit)).map((f) => `example ${i + 1}: ${f}`));
      }
      return found;
    },
  },
];

// ---------------------------------------------------------------- run

const chrome = await Chrome.launch();
const report = [];
try {
  for (const w of widths) {
    const p = await chrome.newPage(w);
    p.width = w;
    for (const [key, path] of Object.entries(PAGES)) {
      if (only && !only.has(key)) continue;
      await p.goto(base + path);
      report.push({ where: `${w}px ${key}`, found: await p.eval(audit) });
      await p.shot(`${w}-${key}`);
    }
    if (interactive) {
      for (const s of SCENARIOS) {
        if (only && !only.has(s.page)) continue;
        if (s.widths && !s.widths(w)) continue;
        await p.goto(base + PAGES[s.page] + (s.query ?? ""));
        let found;
        try { found = await s.run(p); } catch (e) { found = [`${s.name}: the check failed (${e.message.split("\n")[0]})`]; }
        report.push({ where: `${w}px ${s.name}`, found });
      }
    }
    await p.close();
  }
} finally {
  await chrome.close();
}

let total = 0;
for (const { where, found } of report) {
  total += found.length;
  console.log(`${found.length ? "✗" : "✓"} ${where}${found.length ? `: ${found.length}` : ""}`);
  for (const f of found) console.log(`    ${f}`);
}
console.log(`\n${total ? `${total} problem${total === 1 ? "" : "s"}` : "No layout problems"} in ${report.length} checks (${base}).`);
process.exit(total ? 1 : 0);
