/* ============================================================
   KUNAL PANDYA — PORTFOLIO · REV 3.3 behaviours
   Recipes adapted from creative-frontend/references/animations.md:
   4 particles (hero mesh: assemble + scroll disintegrate),
   5 agentic build, 10 clip-path reveal,
   12 text decode, 13 number odometer.
   Projects: a switch port panel (tablist) that wraps around.
   ============================================================ */
(() => {
  "use strict";

  /* ---------- Shared helpers (from the recipes file) ---------- */
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];

  // Run once when the element scrolls into view.
  function onVisible(el, callback, threshold = 0.3) {
    if (!el) return () => {};
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { io.disconnect(); callback(); }
    }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }

  // Match a canvas to its CSS size, sharp on high-density screens.
  function fitCanvas(canvas, maxDpr = 2) {
    const dpr = Math.min(devicePixelRatio || 1, maxDpr);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  // Animation loop that only runs while the element is on screen. draw(dt, now) gets seconds.
  function loopWhileVisible(el, draw) {
    let raf = 0, last = 0;
    const frame = now => {
      draw(Math.min((now - last) / 1000, 0.05), now);
      last = now;
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (entry.isIntersecting) { last = performance.now(); raf = requestAnimationFrame(frame); }
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }

  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const COLOR = {
    text: css("--text") || "#e7eaf0",
    accent: css("--accent") || "#ff7a1f",
    warn: css("--warn") || "#d6a23a",
    fail: css("--fail") || "#e5484d",
    data: css("--data") || "#8fb3e8"
  };

  /* ---------- Year stamps + top bar ---------- */
  $$(".yr").forEach(el => { el.textContent = String(new Date().getFullYear()); });
  const bar = $(".bar");
  const setBar = () => bar && bar.classList.toggle("solid", scrollY > 40);
  addEventListener("scroll", setBar, { passive: true });
  setBar();
  if (finePointer) document.documentElement.classList.add("has-mouse");

  /* ==========================================================
     HERO: the name as a dot mesh, wired to a map of real work
     (recipe 4, adapted)
     assemble:    scattered dots assemble into the name and the map
     work map:    a trunk leaves the name and branches to every
                  station (jobs) and build (projects); each node
                  lights up with a one-line label as the first
                  packet reaches it. Hover highlights a node and
                  its route; click jumps to it further down.
     disintegrate: scroll breaks everything into dots that drain
                  into the spine below

     Performance (24 fps floor):
     - canvas renders at 1x density (a dot mesh needs no retina)
     - once assembled, the mesh is baked into an offscreen canvas
       and blitted; only lit nodes, labels and packets redraw
     - moving dots are batched into a few paths by alpha bucket
     ========================================================== */
  function heroNetwork() {
    const hero = $("#top");
    const canvas = $("#heroNet");
    const name = $("#name");
    const inner = $("#heroInner");
    const spine = $("#spine");
    const pin = $(".hero-pin");
    if (!hero || !canvas || !name || !canvas.getContext) return;

    const small = () => innerWidth < 760;
    let view, nodes = [], links = new Int32Array(0), map = [], groups = [], packets = [];
    let t0 = 0, settledAt = 0, revealed = false, spineX = 0, progress = 0, lastP = -1, spawnClock = 0;
    let cache = null, hovered = -1, fontPx = 11;
    const pointer = { x: -1e4, y: -1e4, active: false };
    const buckets = Array.from({ length: 8 }, () => []);   // [colour 0..1] x [alpha 0..3]
    const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/<>#";

    // What the map shows comes from the page itself, so it never drifts from the content.
    function sources() {
      const work = $$(".log-entry[data-node]").map(el => ({
        label: el.dataset.node, tag: el.dataset.nodeTag || "", live: el.classList.contains("live"), el
      }));
      const builds = $$(".port-btn").map(btn => {
        const panel = document.getElementById(btn.getAttribute("aria-controls"));
        const tag = panel ? ($(".tag", panel) || {}).textContent || "" : "";
        return { label: $(".port-name", btn).textContent.trim(), tag: tag.split("·")[0].trim(), live: false, el: btn, port: true };
      });
      return [{ title: "WORK", items: work }, { title: "BUILDS", items: builds }];
    }

    function build() {
      view = fitCanvas(canvas, 1);
      const cr = canvas.getBoundingClientRect();
      const s = small() ? 4 : 7;                              // dot pitch

      // ---- Name: rasterise the real <h1>, sample it into nodes ----
      const off = document.createElement("canvas");
      off.width = Math.max(1, Math.round(view.w)); off.height = Math.max(1, Math.round(view.h));
      const o = off.getContext("2d", { willReadFrequently: true });
      o.fillStyle = "#fff";
      for (const span of $$("span", name)) {
        const cs = getComputedStyle(span);
        const r = span.getBoundingClientRect();
        const text = cs.textTransform === "uppercase" ? span.textContent.toUpperCase() : span.textContent;
        o.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        if ("letterSpacing" in o) o.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
        const capH = o.measureText(text).actualBoundingBoxAscent || parseFloat(cs.fontSize) * .7;
        o.fillText(text, r.left - cr.left, r.top - cr.top + (r.height + capH) / 2);
      }
      const data = o.getImageData(0, 0, off.width, off.height).data;
      const grid = new Map();
      nodes = [];
      const scatter = (x, y) => {
        const a = Math.random() * Math.PI * 2, reach = 180 + Math.random() * 380;
        return { sx: x + Math.cos(a) * reach, sy: y + Math.sin(a) * reach };
      };
      let nMinY = Infinity, nMaxY = -Infinity, nMaxX = -Infinity;
      for (let y = 0; y < off.height; y += s) {
        for (let x = 0; x < off.width; x += s) {
          if (data[(y * off.width + x) * 4 + 3] < 128) continue;
          grid.set(`${x / s}|${y / s}`, nodes.length);
          nodes.push({ hx: x, hy: y, x, y, ...scatter(x, y), r: Math.random(), nx: 0, d: 0, dim: false });
          nMinY = Math.min(nMinY, y); nMaxY = Math.max(nMaxY, y); nMaxX = Math.max(nMaxX, x);
        }
      }
      const pairs = [];
      nodes.forEach((n, i) => {
        const c = n.hx / s, r = n.hy / s;
        const right = grid.get(`${c + 1}|${r}`), down = grid.get(`${c}|${r + 1}`), diag = grid.get(`${c + 1}|${r + 1}`);
        if (right !== undefined) pairs.push(i, right);
        if (down !== undefined) pairs.push(i, down);
        if (diag !== undefined && n.r < .22) pairs.push(i, diag);
      });

      // ---- Work map: where there is room for it ----
      const rel = el => { const r = el.getBoundingClientRect(); return { l: r.left - cr.left, t: r.top - cr.top, r: r.right - cr.left, b: r.bottom - cr.top, h: r.height }; };
      const spec = $(".hero .spec"), cta = $(".hero .cta-row"), top = $(".hero-top");
      const specBox = spec && spec.offsetParent ? rel(spec) : null;
      const ctaBox = cta ? rel(cta) : null;
      const topBox = top ? rel(top) : { b: 80 };
      const line = $(".hero-line");
      const textRight = Math.max(nMaxX, line ? rel(line).r : 0);
      const snap = v => Math.round(v / s) * s;
      let region, anchor, stacked = false;
      if (!small() && view.w - textRight > 420) {
        region = { x0: snap(textRight + 90), x1: view.w - 60, y0: snap(topBox.b + 40), y1: snap((specBox || ctaBox).t - 36) };
        anchor = [snap(nMaxX + 2 * s), snap((nMinY + nMaxY) / 2)];
      } else {
        // narrow: under the buttons, branching off the left edge
        stacked = true;
        const y0 = snap((ctaBox ? ctaBox.b : view.h * .7) + 36);
        region = { x0: snap((ctaBox ? ctaBox.l : 20) + 18), x1: view.w - 16, y0: y0 + 18, y1: view.h - 18 };
        anchor = [snap(ctaBox ? ctaBox.l : 20), y0];
      }
      fontPx = stacked ? 9 : 11;
      const all = sources();
      const colW = (region.x1 - region.x0) / 2;
      const rowsMax = Math.max(...all.map(g => g.items.length));
      const minGap = stacked ? 22 : 30;
      const headH = stacked ? 0 : 30;
      const gap = Math.min(stacked ? 30 : 58, (region.y1 - region.y0 - headH) / Math.max(1, rowsMax - 1));
      const fits = Math.max(0, Math.floor((region.y1 - region.y0 - headH) / Math.max(minGap, gap)) + 1);
      map = []; groups = [];
      const trunkY = anchor[1];
      const pathDots = new Map();                             // dedupe dots shared by routes
      const dotAt = (x, y) => {
        const k = `${Math.round(x)}|${Math.round(y)}`;
        if (pathDots.has(k)) return pathDots.get(k);
        nodes.push({ hx: x, hy: y, x, y, ...scatter(x, y), r: Math.random(), nx: 0, d: 0, dim: true });
        pathDots.set(k, nodes.length - 1);
        return nodes.length - 1;
      };
      const route = pts => {                                  // dots every pitch along an orthogonal route
        let prev = -1;
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
          const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / s));
          for (let j = i === 1 ? 0 : 1; j <= n; j++) {
            const k = dotAt(lerp(ax, bx, j / n), lerp(ay, by, j / n));
            if (prev >= 0 && prev !== k) pairs.push(prev, k);
            prev = k;
          }
        }
      };
      all.forEach((g, gi) => {
        const items = g.items.slice(0, gap >= minGap ? g.items.length : fits);
        if (!items.length || (stacked && fits < 2)) return;
        const colX = snap(region.x0 + gi * colW + (stacked ? 14 : 30));
        const busX = colX - (stacked ? 2 : 4) * s;
        const y0 = snap(region.y0 + headH);
        groups.push({ title: g.title, x: busX, y: region.y0 + 4 });
        items.forEach((it, i) => {
          const y = snap(y0 + i * gap);
          const path = [anchor, [busX, trunkY], [busX, y], [colX, y]];
          route(path);
          // the node: a small block of dots, like a port
          const cells = [];
          const cw = stacked ? 3 : 4, ch = stacked ? 2 : 3;
          for (let r = 0; r < ch; r++) for (let c = 0; c < cw; c++) {
            const k = dotAt(colX + c * s, y - Math.floor(ch / 2) * s + r * s);
            cells.push(k);
            if (c) pairs.push(k - 1, k);
            if (r) pairs.push(k - cw, k);
          }
          map.push({ ...it, x: colX, y, w: (cw - 1) * s, path, cells, len: 0, lit: -1, flash: 0, order: map.length });
        });
      });
      // route length, for packets
      map.forEach(m => { let L = 0; for (let i = 1; i < m.path.length; i++) L += Math.abs(m.path[i][0] - m.path[i - 1][0]) + Math.abs(m.path[i][1] - m.path[i - 1][1]); m.len = L; });
      // reveal order: live work first, then the rest top to bottom, alternating columns
      map.sort((a, b) => (b.live - a.live) || (a.y - b.y) || (a.x - b.x)).forEach((m, i) => { m.order = i; });
      map.sort((a, b) => (a.x - b.x) || (a.y - b.y));

      const ctx = view.ctx;
      ctx.font = `500 ${fontPx}px "IBM Plex Mono", monospace`;
      // on a phone only live roles keep their tag; the rest would run off the screen
      map.forEach(m => { if (stacked && !m.live) m.tag = ""; m.text = m.tag ? `${m.label} · ${m.tag}` : m.label; m.tw = ctx.measureText(m.text).width; });

      links = Int32Array.from(pairs);
      let minX = Infinity, maxX = -Infinity;
      nodes.forEach(n => { minX = Math.min(minX, n.hx); maxX = Math.max(maxX, n.hx); });
      nodes.forEach(n => { n.nx = (n.hx - minX) / Math.max(1, maxX - minX); });
      packets = []; cache = null; lastP = -1;
      spineX = spine ? spine.getBoundingClientRect().left - cr.left : 40;
      document.documentElement.classList.add("net-on");
    }

    const DIM = .28;                                         // unlit map dots
    function bake() {
      cache = document.createElement("canvas");
      cache.width = canvas.width; cache.height = canvas.height;
      const g = cache.getContext("2d");
      g.strokeStyle = "rgba(231,234,240,.2)";
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < links.length; i += 2) {
        const a = nodes[links[i]], b = nodes[links[i + 1]];
        if (a.dim && b.dim) continue;                         // routes read as dots, not lines
        g.moveTo(a.hx, a.hy); g.lineTo(b.hx, b.hy);
      }
      g.stroke();
      const sz = small() ? 1.6 : 2;
      g.fillStyle = COLOR.text;
      for (const dim of [false, true]) {
        g.globalAlpha = dim ? DIM : 1;
        g.beginPath();
        for (const n of nodes) if (n.dim === dim) g.rect(n.hx - sz / 2, n.hy - sz / 2, sz, sz);
        g.fill();
      }
      g.globalAlpha = 1;
    }

    // a point at distance t (0..1) along a node's route
    function along(m, t) {
      let d = t * m.len;
      for (let i = 1; i < m.path.length; i++) {
        const [ax, ay] = m.path[i - 1], [bx, by] = m.path[i];
        const l = Math.abs(bx - ax) + Math.abs(by - ay);
        if (d <= l) { const f = l ? d / l : 0; return [lerp(ax, bx, f), lerp(ay, by, f)]; }
        d -= l;
      }
      return m.path[m.path.length - 1];
    }
    const send = (m, reveal = false) => packets.push({ m, t: 0, dur: clamp(m.len / (reveal ? 900 : 320), .35, 3), reveal });

    function hitTest() {
      hovered = -1;
      if (!pointer.active) return;
      map.forEach((m, i) => {
        if (m.lit < 0) return;
        if (pointer.x > m.x - 8 && pointer.x < m.x + m.w + 16 + m.tw && Math.abs(pointer.y - m.y) < 13) hovered = i;
      });
      if (pin) pin.style.cursor = hovered >= 0 ? "pointer" : "";
    }

    function frame(dt, now) {
      const { ctx, w, h } = view;
      const te = clamp((now - t0) / 2200);   // assembly progress
      const p = progress;                    // scroll progress
      const size = small() ? 1.6 : 2;
      ctx.clearRect(0, 0, w, h);

      if (inner && p !== lastP) {
        inner.style.opacity = String(clamp(1 - p * 2.4));
        inner.style.transform = `translateY(${-p * 90}px)`;
        lastP = p;
      }

      if (te >= 1 && p === 0) {
        if (!cache) bake();
        ctx.drawImage(cache, 0, 0, w, h);
      } else {
        for (const n of nodes) {
          const k = easeOut(clamp((te - n.r * .4) / .6));
          let x = lerp(n.sx, n.hx, k), y = lerp(n.sy, n.hy, k);
          n.d = clamp((p * 1.35 - n.nx * .5 - n.r * .15) / .5);
          if (n.d > 0) {
            x = lerp(x, spineX + (n.r - .5) * 4, easeInOut(n.d));
            y = lerp(y, h + 20, n.d * n.d);
          }
          n.x = x; n.y = y;
        }
        const linkAlpha = clamp((te - .55) / .45) * clamp(1 - p * 3);
        if (linkAlpha > 0) {
          ctx.globalAlpha = linkAlpha;
          ctx.strokeStyle = "rgba(231,234,240,.2)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let i = 0; i < links.length; i += 2) {
            const a = nodes[links[i]], b = nodes[links[i + 1]];
            if (a.d > .02 || b.d > .02 || (a.dim && b.dim)) continue;
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          }
          ctx.stroke();
        }
        buckets.forEach(b => { b.length = 0; });
        for (const n of nodes) {
          let alpha = (.25 + .75 * clamp((te - n.r * .4) / .6)) * (n.dim && n.d === 0 ? DIM : 1);
          if (n.d > .7) alpha *= 1 - (n.d - .7) / .3;
          if (alpha <= .02) continue;
          buckets[(n.d > 0 ? 4 : 0) + Math.min(3, Math.floor(alpha * 4))].push(n);
        }
        buckets.forEach((list, i) => {
          if (!list.length) return;
          ctx.globalAlpha = ((i % 4) + 1) / 4;
          ctx.fillStyle = i >= 4 ? COLOR.accent : COLOR.text;
          ctx.beginPath();
          for (const n of list) ctx.rect(n.x - size / 2, n.y - size / 2, size, size);
          ctx.fill();
        });
        ctx.globalAlpha = 1;
      }

      // trunk link forming at the bottom as the mesh drains into the spine
      if (p > 0) {
        ctx.globalAlpha = clamp(p * 2);
        ctx.strokeStyle = COLOR.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(spineX + .5, h * (1 - clamp(p * 1.4) * .55));
        ctx.lineTo(spineX + .5, h);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // ---- The map comes alive once the mesh has settled ----
      if (te < 1) return;
      if (!settledAt) settledAt = now;
      const mapAlpha = clamp(1 - p * 4);
      if (mapAlpha <= 0) return;

      // reveal: one packet per node, in order; the node lights when it lands
      if (!revealed) {
        map.forEach(m => {
          if (m.lit < 0 && !m.sent && now - settledAt > 250 + m.order * 210) { m.sent = true; send(m, true); }
        });
        if (map.every(m => m.lit >= 0)) revealed = true;
      } else if (p < .2) {
        spawnClock += dt;
        while (spawnClock > .55) {
          spawnClock -= .55;
          if (map.length) send(map[Math.floor(Math.random() * map.length)]);
        }
      }

      ctx.globalAlpha = mapAlpha;
      ctx.font = `500 ${fontPx}px "IBM Plex Mono", monospace`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";

      // column headings
      ctx.fillStyle = COLOR.data;
      if (fontPx > 9) groups.forEach(g => ctx.fillText(g.title, g.x, g.y));

      // hovered route in accent
      if (hovered >= 0) {
        const m = map[hovered];
        ctx.strokeStyle = COLOR.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        m.path.forEach(([x, y], i) => (i ? ctx.lineTo(x + .5, y + .5) : ctx.moveTo(x + .5, y + .5)));
        ctx.stroke();
      }

      // packets
      for (const pk of packets) {
        pk.t += dt / pk.dur;
        if (pk.t >= 1) {
          pk.dead = true;
          if (pk.m.lit < 0) pk.m.lit = now;
          pk.m.flash = 1;
          continue;
        }
        const [x, y] = along(pk.m, easeInOut(pk.t));
        ctx.fillStyle = pk.reveal || pk.m.live ? COLOR.accent : COLOR.data;
        ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
      }
      packets = packets.filter(pk => !pk.dead);

      // lit nodes + labels
      map.forEach((m, i) => {
        if (m.lit < 0) return;
        const hot = i === hovered;
        m.flash = Math.max(0, m.flash - dt * 2.5);
        ctx.fillStyle = hot || m.flash > .5 ? COLOR.accent : COLOR.text;
        ctx.beginPath();
        for (const k of m.cells) { const n = nodes[k]; ctx.rect(n.hx - size / 2 - .5, n.hy - size / 2 - .5, size + 1, size + 1); }
        ctx.fill();

        // label decodes in over 400 ms (recipe 12), then stays
        const age = m.old ? 1 : (now - m.lit) / 400;
        let txt = m.text;
        if (age < 1) {
          const shown = Math.floor(age * txt.length);
          txt = txt.split("").map((ch, j) => (j < shown || ch === " " || ch === "·" ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
        }
        const lx = m.x + m.w + (fontPx > 9 ? 14 : 10);
        const cut = m.label.length;
        ctx.fillStyle = hot ? COLOR.accent : COLOR.text;
        ctx.fillText(txt.slice(0, cut), lx, m.y);
        if (txt.length > cut) {
          const w1 = ctx.measureText(txt.slice(0, cut)).width;
          ctx.fillStyle = m.live ? COLOR.pass || "#3fb27f" : "#8a93a3";
          ctx.fillText(txt.slice(cut), lx + w1, m.y);
        }
      });
      ctx.globalAlpha = 1;
    }

    const start = async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      try { build(); } catch { return; }
      t0 = performance.now();

      if (reducedMotion) {             // one still frame: assembled mesh, every node lit
        const still = () => {
          t0 = performance.now() - 5000; settledAt = 1; revealed = true;
          map.forEach(m => { m.lit = 1; m.old = true; });      // lit long ago: no decode
          frame(0, performance.now());
        };
        still();
        addEventListener("resize", () => { build(); still(); });
        return;
      }

      let queued = false;
      const track = () => { queued = false; progress = clamp(-hero.getBoundingClientRect().top / (hero.offsetHeight * .85)); };
      addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(track); } }, { passive: true });
      track();

      if (finePointer && pin) {
        pin.addEventListener("pointermove", e => {
          const r = canvas.getBoundingClientRect();
          pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; pointer.active = true;
          hitTest();
        });
        pin.addEventListener("pointerleave", () => { pointer.active = false; hitTest(); });
      }
      if (pin) pin.addEventListener("click", e => {
        if (hovered < 0 || e.target.closest("a, button")) return;
        const m = map[hovered];
        if (m.port) { m.el.click(); ($("#switch") || m.el).scrollIntoView({ behavior: "smooth", block: "center" }); }
        else m.el.scrollIntoView({ behavior: "smooth", block: "center" });
      });

      let resizeTimer = 0;
      addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          build(); t0 = performance.now() - 5000;
          if (revealed) map.forEach(m => { m.lit = 1; m.old = true; });      // already introduced: no second reveal
        }, 150);
      });
      loopWhileVisible(hero, frame);
    };
    start();
  }

  /* ==========================================================
     SPINE — the trunk link. Updates on scroll only; packets ride
     it with a CSS animation. Each section's port lights when the
     traffic front reaches it.
     ========================================================== */
  function spineFlow() {
    const main = $("#main");
    const fill = $("#spineFill");
    const lane = $("#spinePackets");
    const heads = $$(".stage-head");
    if (!main) return;

    if (reducedMotion) { heads.forEach(h => h.classList.add("lit", "seen")); return; }

    for (let i = 0; i < 4; i++) {
      const el = document.createElement("i");
      if (i % 2 === 0) el.className = "hot";
      el.style.animationDelay = `${-i * .8}s`;
      lane.append(el);
    }

    let tops = [], height = 1;
    const measure = () => {
      const top = main.getBoundingClientRect().top + scrollY;
      height = main.offsetHeight;
      tops = heads.map(h => h.getBoundingClientRect().top + scrollY - top);
    };
    let queued = false;
    const update = () => {
      queued = false;
      // The traffic front sits a little above the bottom of the screen; over the last screen of
      // scroll it catches up so the spine is full when the page ends.
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      const mainTop = main.getBoundingClientRect().top;
      const frontAtEnd = innerHeight * .68 - (mainTop + scrollY - maxScroll);
      const catchUp = clamp(1 - (maxScroll - scrollY) / innerHeight);
      const front = clamp(innerHeight * .68 - mainTop + Math.max(0, height - frontAtEnd) * catchUp, 0, height);
      fill.style.transform = `scaleY(${front / height})`;
      lane.style.height = `${front}px`;
      heads.forEach((h, i) => {
        const lit = front >= tops[i];
        h.classList.toggle("lit", lit);
        if (lit) h.classList.add("seen");
      });
    };
    const request = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    measure();
    addEventListener("scroll", request, { passive: true });
    addEventListener("resize", () => { measure(); request(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { measure(); request(); });
    addEventListener("load", () => { measure(); request(); });
    update();
  }


  /* ==========================================================
     TEXT DECODE (recipe 12) — role line + incident title only
     ========================================================== */
  const GLYPHS = "{}[]()<>/;:=+*&|!?#$%_~^0x";
  async function decode(el, duration = 800) {
    if (reducedMotion || !el) return;
    const text = el.textContent;
    const make = (tag, cls, content = "") => Object.assign(document.createElement(tag), { className: cls, textContent: content });
    const visual = make("span", "");
    visual.setAttribute("aria-hidden", "true");
    const chars = [];
    text.split(/(\s+)/).forEach(part => {
      if (!part) return;
      if (/^\s+$/.test(part)) { visual.append(" "); return; }
      const word = make("span", "decode-word");
      for (const letter of part) {
        const c = make("span", "decode-char");
        c.append(make("span", "", letter));
        word.append(c);
        chars.push(c);
      }
      visual.append(word);
    });
    el.replaceChildren(make("span", "decode-sr", text), visual);

    const jumble = () => chars.forEach(c => {
      if (!c.classList.contains("is-set")) c.dataset.glyph = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
    });
    jumble();
    const timer = setInterval(jumble, 55);
    const hold = duration * .25, each = (duration * .75) / chars.length;
    await wait(hold);
    const start = performance.now();
    for (let i = 0; i < chars.length;) {
      const due = Math.min(chars.length, Math.floor((performance.now() - start) / each) + 1);
      while (i < due) chars[i++].classList.add("is-set");
      await new Promise(requestAnimationFrame);
    }
    clearInterval(timer);
    await wait(260);
    if (el.contains(visual)) el.textContent = text;
  }

  /* ==========================================================
     NUMBER ODOMETER (recipe 13)
     ========================================================== */
  function setOdometer(el, value, suffix = "") {
    const text = String(value) + suffix;
    if (reducedMotion) { el.textContent = text; return; }
    const sr = Object.assign(document.createElement("span"), { className: "odo-sr", textContent: text });
    const visual = document.createElement("span");
    visual.setAttribute("aria-hidden", "true");
    visual.style.display = "inline-flex";
    [...text].forEach((ch, i) => {
      const cell = document.createElement("span");
      if (/\d/.test(ch)) {
        cell.className = "odo-digit";
        const strip = document.createElement("span");
        strip.className = "odo-strip";
        strip.style.setProperty("--i", i);
        strip.style.setProperty("--d", 9);           // start high so every digit visibly rolls
        for (let d = 0; d < 10; d++) strip.append(Object.assign(document.createElement("span"), { textContent: d }));
        cell.append(strip);
      } else cell.textContent = ch;
      visual.append(cell);
    });
    el.replaceChildren(sr, visual);
    el.offsetHeight;                                 // commit the start position so the roll animates
    const digits = text.match(/\d/g) || [];
    $$(".odo-strip", el).forEach((s, i) => s.style.setProperty("--d", digits[i]));
  }

  /* ==========================================================
     AGENTIC BUILD (recipe 5) — Testify assembles itself
     ========================================================== */
  async function agentBuild(root) {
    if (reducedMotion) return;
    const stage = $(".agent-stage", root);
    const prompt = $(".agent-prompt", root);
    const cursor = $(".agent-cursor", root);
    const status = $(".agent-status", root);
    const skip = $(".agent-skip", root);
    const steps = $$("[data-step]", root);
    const promptText = prompt.textContent;
    let skipped = false;

    const finish = () => {
      root.classList.remove("is-building");
      steps.forEach(el => el.classList.add("is-placed"));
      cursor.style.opacity = 0;
      skip.hidden = true;
      status.textContent = skipped ? "" : "Build passed";
    };
    skip.hidden = false;
    skip.onclick = () => { skipped = true; prompt.textContent = promptText; finish(); };
    root.classList.add("is-building");

    for (let i = 1; i <= promptText.length && !skipped; i++) {
      prompt.textContent = promptText.slice(0, i);
      await wait(24);
    }
    await wait(250);

    let from = "translate(0px, 0px)";
    for (const el of steps) {
      if (skipped) return;
      status.textContent = el.dataset.step + "…";
      const box = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
      const to = `translate(${r.left - box.left + Math.min(r.width, 160)}px, ${r.top - box.top + Math.min(r.height / 2, 24)}px)`;
      cursor.style.opacity = 1;
      await cursor.animate({ transform: [from, to] }, { duration: 420, easing: "cubic-bezier(0.3, 0, 0.1, 1)", fill: "forwards" }).finished;
      from = to;
      el.classList.add("is-placed");
      el.animate(
        { opacity: [0, 1], transform: ["translateY(10px) scale(0.98)", "none"] },
        { duration: 280, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" }
      );
      await wait(180);
    }
    if (!skipped) { status.textContent = "Done"; await wait(600); finish(); }
  }

  /* ==========================================================
     SWITCH PORT PANEL — projects. A tablist styled as a switch
     front panel. Selecting a port blinks its activity LED, plugs
     a patch line down to the screen and wipes the project in.
     Prev / next and the arrow keys wrap 07 → 01.
     ========================================================== */
  function switchPanel(root) {
    const ports = $$('[role="tab"]', root);
    const panels = $$('[role="tabpanel"]', root);
    const screen = $("#screen", root);
    const patch = $("#patch", root);
    const label = $("#screenLabel", root);
    const row = $(".port-row", root);
    const n = ports.length;
    let current = 0;

    function placePatch(i) {
      const box = root.getBoundingClientRect();
      const r = ports[i].getBoundingClientRect();
      const len = screen.getBoundingClientRect().top - r.bottom;
      // On narrow screens the ports wrap; a cable from an upper row would cross the ports below it.
      patch.hidden = r.bottom < row.getBoundingClientRect().bottom - 2;
      patch.style.left = `${Math.round(r.left - box.left + r.width / 2)}px`;
      patch.style.top = `${r.bottom - box.top}px`;
      patch.style.height = `${Math.max(0, len)}px`;
      patch.style.setProperty("--len", `${Math.max(0, len - 5)}px`);
    }

    function restart(el, cls) {
      el.classList.toggle(cls, false);
      el.getBoundingClientRect();                    // flush so the CSS animation restarts
      el.classList.toggle(cls, true);
    }

    function select(i, focus) {
      i = ((i % n) + n) % n;                         // wrap around
      const changed = i !== current;
      current = i;
      ports.forEach((p, k) => {
        const on = k === i;
        p.setAttribute("aria-selected", String(on));
        p.tabIndex = on ? 0 : -1;
      });
      panels.forEach((panel, k) => { panel.hidden = k !== i; });
      if (label) label.textContent = `PORT ${String(i + 1).padStart(2, "0")} · LINK UP`;
      if (focus) ports[i].focus();
      placePatch(i);
      if (!changed || reducedMotion) return;
      restart(ports[i], "blink");
      restart(patch, "run");
      restart(panels[i], "wipe");
    }

    ports.forEach((p, i) => p.addEventListener("click", () => select(i)));
    row.addEventListener("keydown", e => {
      const map = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: n - 1 };
      if (e.key in map) { e.preventDefault(); select(map[e.key], true); }
    });
    $$("[data-dir]", root).forEach(b => b.addEventListener("click", () => select(current + Number(b.dataset.dir))));
    addEventListener("resize", () => placePatch(current));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => placePatch(current));
    select(0);
  }

  /* ==========================================================
     INCIDENT REPLAY: the production line, built from the same
     dot mesh as the hero. As the section scrolls in, dots pour
     out of the spine and assemble the line; once it pins, scroll
     scrubs the story. Products flow in real time, but whether
     stations run, queue or drain comes from the scrubbed
     position, so scrolling back rewinds the incident.

     Performance: the settled mesh is baked per state (a handful
     of distinct states), so a settled frame is one blit plus a
     few dozen moving packets. Dots in motion are batched by colour.
     ========================================================== */
  function incidentReplay() {
    const root = $("#replay");
    const canvas = $("#lineCanvas");             // moving things: products, packets, labels
    const meshCanvas = $("#meshCanvas");         // the dot mesh, redrawn only when the state changes
    if (!root || !canvas || !meshCanvas || !$("#caseBar") || !$("#replayStage") || !$("#zoomCanvas") || reducedMotion) return;
    document.documentElement.classList.add("replay-on");

    const steps = $$(".inc-step");
    const beats = $$("[data-beat]", root);
    const status = $("#rpStatus");
    const stateLabel = $("#rpState");
    const caption = $("#rpCaption");
    const meter = $("#rpMeter");
    const outage = $("#rpOutage");
    const bar = $("#caseBar");

    // The pinned replay clears the top bar plus the pinned Siemens bar
    const setBarH = () => { if (bar) document.documentElement.style.setProperty("--case-bar-h", `${bar.offsetHeight}px`); };
    setBarH();

    // Story beats as fractions of the pinned scroll distance.
    const B = [0, .18, .38, .58, .78];
    const T = {
      build: [.03, .15],          // release travels dev -> database
      down: [.20, .25],           // test station 1, then 2, go down
      trace: [.40, .55],          // trace walks from the stalled station to one procedure
      patch: [.60, .73],          // fix travels dev -> database
      up: [.80, .85]              // stations come back in order
    };
    const seg = (p, [a, b]) => clamp((p - a) / (b - a));
    const C = { line: "rgba(231,234,240,.2)", muted: "#8a93a3", pass: "#3fb27f", ...COLOR };

    let ctx, mctx, dpr = 1, W = 0, H = 0, ox = 0, L, dots = [], links = new Int32Array(0), meshKey = "";

    /* ----- Layout + the dot mesh ----- */
    function layout() {
      ({ ctx } = fitCanvas(canvas, 2));
      ({ ctx: mctx } = fitCanvas(meshCanvas, 1));     // a dot mesh needs no retina, same as the hero
      dpr = canvas.width / Math.max(1, canvas.clientWidth);
      const spine = $("#spine");
      const cr = canvas.getBoundingClientRect();
      const sr = spine ? spine.getBoundingClientRect() : cr;
      const pin = root.getBoundingClientRect();          // content column starts where the pin does
      ox = Math.max(0, pin.left - cr.left);
      W = canvas.clientWidth - ox; H = canvas.clientHeight;
      const narrow = W < 560;
      const s = narrow ? 5 : 7;                            // dot pitch, same as the hero
      const snap = v => Math.round(v / s) * s;
      const pad = narrow ? 6 : 20;
      const lineY = snap(H * (narrow ? .3 : .28));
      const boxW = snap(narrow ? 50 : 112), boxH = snap(narrow ? 25 : 42);
      const dbW = snap(Math.min(narrow ? 125 : 252, W * .38)), dbH = snap(Math.min(narrow ? 70 : 112, H * .3));
      L = {
        narrow, s, pad, lineY, boxW, boxH,
        font: narrow ? 9 : 12,
        spineX: sr.left + sr.width / 2 - cr.left - ox,
        stations: [
          { name: "TEST STATION 1", x: snap(W * .24), breaks: true },
          { name: "TEST STATION 2", x: snap(W * .50), breaks: true },
          { name: "PACKUP", x: snap(W * .76), breaks: false }
        ],
        db: { x: snap(W * .5), y: snap(H * .73), w: dbW, h: dbH },
        dev: { x: pad + (narrow ? 20 : 36), y: snap(H * .73), w: snap(narrow ? 30 : 42), h: snap(narrow ? 20 : 28) },
        gap: narrow ? 9 : 15,
        speed: narrow ? 46 : 70
      };
      L.rowH = (L.db.h - 2 * s) / 4;
      buildMesh();
      meshKey = "";
    }

    const linkPts = st => {
      const { db, lineY, boxH } = L, midY = lineY + (db.y - db.h / 2 - lineY) * .55, lx = db.x + (st.x - db.x) * .35;
      return [[st.x, lineY + boxH / 2], [st.x, midY], [lx, midY], [lx, db.y - db.h / 2]];
    };
    const badRowY = () => L.db.y - L.db.h / 2 + L.s + 2.5 * L.rowH;
    const tracePts = () => [...linkPts(L.stations[1]), [L.stations[1].x * .35 + L.db.x * .65, badRowY()]];
    const devPts = () => [[L.dev.x + L.dev.w / 2, L.dev.y], [L.db.x - L.db.w / 2, L.dev.y]];

    function polyLen(pts) { let t = 0; for (let i = 1; i < pts.length; i++) t += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return t; }
    function at(pts, t) {                                  // point at fraction t along a polyline
      let d = t * polyLen(pts);
      for (let i = 1; i < pts.length; i++) {
        const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (d <= l) { const f = l ? d / l : 0; return [lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)]; }
        d -= l;
      }
      return pts[pts.length - 1];
    }

    // Each dot knows what it belongs to, so state can recolour it.
    function buildMesh() {
      const { s } = L;
      dots = []; const pairs = [];
      const add = (x, y, g, f = 0) => {
        const r = Math.random();
        dots.push({ hx: x, hy: y, g, f, r, u: Math.random() });   // u: where along the Siemens bar it leaves from
        return dots.length - 1;
      };
      const rect = (cx, cy, w, h, g) => {
        const cols = Math.round(w / s), rows = Math.round(h / s), x0 = cx - w / 2, y0 = cy - h / 2, idx = [];
        for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
          const k = add(x0 + i * s, y0 + j * s, typeof g === "function" ? g(j, rows) : g);
          idx.push(k);
          if (i) pairs.push(k - 1, k);
          if (j) pairs.push(k - cols - 1, k);
        }
        return idx;
      };
      const line = (pts, g) => {
        const len = polyLen(pts), n = Math.max(1, Math.round(len / s));
        let prev = -1;
        for (let i = 0; i <= n; i++) {
          const [x, y] = at(pts, i / n);
          const k = add(x, y, g, i / n);
          if (prev >= 0) pairs.push(prev, k);
          prev = k;
        }
      };
      line([[L.pad, L.lineY], [W - L.pad, L.lineY]], "belt");
      L.stations.forEach((st, k) => { line(linkPts(st), "link" + k); });
      line(devPts(), "dev");
      L.stations.forEach((st, k) => rect(st.x, L.lineY, L.boxW, L.boxH, "st" + k));
      rect(L.dev.x, L.dev.y, L.dev.w, L.dev.h, "dev");
      rect(L.db.x, L.db.y, L.db.w, L.db.h, (j, rows) => {
        const yy = L.db.y - L.db.h / 2 + j * s;
        return Math.abs(yy - badRowY()) <= s / 2 ? "bad" : "db";
      });
      links = Int32Array.from(pairs);
    }

    /* ----- State at a story position ----- */
    function stateAt(p) {
      const down = L.stations.map((st, i) => st.breaks && p >= T.down[0] + i * (T.down[1] - T.down[0]) && p < T.up[0] + i * (T.up[1] - T.up[0]));
      const anyDown = down.some(Boolean);
      return {
        down, anyDown,
        shipped: p >= T.build[1], found: p >= T.trace[1], fixed: p >= T.patch[1],
        trace: p >= T.trace[0] && p < T.up[0] ? seg(p, T.trace) : 0
      };
    }
    function dotColor(d, S) {
      const g = d.g;
      if (g[0] === "s" && g[1] === "t") {
        const k = +g[2];
        return S.down[k] ? C.fail : (!L.stations[k].breaks && S.anyDown) ? C.muted : C.text;
      }
      if (g.startsWith("link")) {
        const k = +g[4];
        if (k === 1 && S.trace && d.f <= S.trace) return C.warn;
        return S.down[k] ? C.fail : C.muted;
      }
      if (g === "bad") return !S.shipped ? C.text : S.fixed ? C.pass : S.found ? C.fail : C.accent;
      if (g === "dev") return C.text;
      return C.muted;                                    // belt, db body
    }
    const keyOf = S => `${S.down}|${S.anyDown}|${S.shipped}|${S.found}|${S.fixed}|${S.trace ? Math.round(S.trace * 40) : 0}`;

    /* ----- Drawing ----- */
    const buckets = new Map();
    function drawMesh(g, S, a) {
      // a = assembly 0..1; at 1 every dot is home
      const sz = L.narrow ? 1.6 : 2;
      // The dots pour out of the Siemens bar above: the role becomes the incident
      let x0 = L.spineX, x1 = L.spineX, y0 = -20;
      if (a < 1 && bar) {
        const b = bar.getBoundingClientRect(), c = canvas.getBoundingClientRect();
        x0 = b.left - c.left - ox; x1 = b.right - c.left - ox; y0 = b.bottom - c.top;
      }
      for (const d of dots) {
        const k = easeOut(clamp((a - d.r * .45) / .55));
        d.k = k;
        d.x = lerp(lerp(x0, x1, d.u), d.hx, easeInOut(k));
        d.y = lerp(y0, d.hy, easeOut(clamp(k * 1.3)));
      }
      const linkA = clamp((a - .7) / .3);
      if (linkA > 0) {
        g.globalAlpha = linkA;
        g.strokeStyle = C.line; g.lineWidth = 1;
        g.beginPath();
        for (let i = 0; i < links.length; i += 2) { const p = dots[links[i]], q = dots[links[i + 1]]; g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); }
        g.stroke();
        g.globalAlpha = 1;
      }
      buckets.clear();
      for (const d of dots) {
        if (d.k <= 0) continue;
        const c = d.k < .97 ? C.accent : dotColor(d, S);   // in transit: spine traffic colour
        let b = buckets.get(c); if (!b) buckets.set(c, b = []);
        b.push(d);
      }
      buckets.forEach((list, c) => {
        g.fillStyle = c; g.beginPath();
        for (const d of list) g.rect(d.x - sz / 2, d.y - sz / 2, sz, sz);
        g.fill();
      });
    }

    function label(text, x, y, color, align = "center") { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(text, x, y); }

    // Products on the belt
    let items = [], spawnIn = 0;
    function stepItems(dt, S, p) {
      const v = L.speed * (p >= T.up[0] ? 1.6 : 1);
      spawnIn -= dt;
      if (spawnIn <= 0) {
        spawnIn = L.gap * 2.6 / L.speed;
        if (!items.length || items[items.length - 1].x > L.pad + L.gap * 1.2) items.push({ x: L.pad, tested: false });
      }
      let limit = Infinity;
      for (const it of items) {
        let target = it.x + v * dt;
        L.stations.forEach((st, k) => {
          const stop = st.x - L.boxW / 2 - 6;
          if (S.down[k] && it.x <= stop + .5) target = Math.min(target, stop);
          if (!st.breaks && it.x > st.x + L.boxW / 2) it.tested = true;
        });
        target = Math.min(target, limit - L.gap);
        it.x = Math.max(it.x, target);
        limit = it.x;
      }
      items = items.filter(it => it.x < W - L.pad);
    }

    function draw(now, p, a) {
      const S = stateAt(p);
      const { db, lineY, boxW, boxH } = L;
      ctx.setTransform(dpr, 0, 0, dpr, ox * dpr, 0);
      ctx.clearRect(-ox, 0, W + ox, H);

      // Mesh layer: every frame while assembling, then only when the state changes
      const key = a >= 1 ? keyOf(S) : "moving";
      if (key === "moving" || key !== meshKey) {
        mctx.setTransform(1, 0, 0, 1, ox, 0);
        mctx.clearRect(-ox, 0, W + ox, H);
        drawMesh(mctx, S, a);
        meshKey = key;
      }

      const show = clamp((a - .85) / .15);                // labels and traffic arrive last
      if (show <= 0) return;
      ctx.globalAlpha = show;
      ctx.font = `500 ${L.font}px "IBM Plex Mono", monospace`;
      ctx.textBaseline = "middle";

      // Labels
      label(L.narrow ? "IN" : "LINE IN", L.pad, lineY - boxH / 2 - 14, C.muted, "left");
      label(L.narrow ? "OUT" : "SHIP", W - L.pad, lineY - boxH / 2 - 14, C.muted, "right");
      L.stations.forEach((st, k) => {
        const starved = !st.breaks && S.anyDown;
        const col = S.down[k] ? C.fail : starved ? C.muted : C.pass;
        // "TEST STATION 1 · RUN" above the box (two lines on narrow screens): name muted, state in its colour
        const word = S.down[k] ? "DOWN" : starved ? "IDLE" : "RUN";
        const blink = !S.down[k] || Math.floor(now / 400) % 2;
        const y0 = lineY - boxH / 2 - 14;
        if (L.narrow) {
          ctx.font = `500 8px "IBM Plex Mono", monospace`;      // long names need room on a phone
          label(st.name, st.x, y0 - 13, C.muted);
          ctx.font = `500 ${L.font}px "IBM Plex Mono", monospace`;
          if (blink) label(word, st.x, y0, col);
        } else {
          const head = `${st.name} · `, w1 = ctx.measureText(head).width, w2 = ctx.measureText(word).width;
          const x0 = st.x - (w1 + w2) / 2;
          label(head, x0, y0, C.muted, "left");
          if (blink) label(word, x0 + w1, y0, col, "left");
        }
      });
      label("DEV", L.dev.x, L.dev.y - L.dev.h / 2 - 12, C.text);
      if (!L.narrow) label("C#/.NET", L.dev.x, L.dev.y + L.dev.h / 2 + 14, C.muted);
      label(L.narrow ? "SQL · PROCS" : "SQL · STORED PROCEDURES", db.x, db.y + db.h / 2 + 16, C.muted);
      if (S.shipped && !L.narrow) label(S.fixed ? "v2.1" : "v2", db.x + db.w / 2 + 10, badRowY(), S.fixed ? C.pass : S.found ? C.fail : C.accent, "left");

      // Products: squares riding the belt, green once they pass test
      const sz = L.narrow ? 6 : 8;
      for (const it of items) {
        const inside = L.stations.some(st => Math.abs(it.x - st.x) < boxW / 2 - 2);
        if (inside) continue;                             // hidden while a station works on it
        ctx.fillStyle = it.tested ? C.pass : C.text;
        ctx.fillRect(it.x - sz / 2, lineY - sz / 2, sz, sz);
      }

      // Queries: running stations talk to the database; failing calls never come back
      L.stations.forEach((st, k) => {
        if (!st.breaks && S.anyDown) return;
        for (let j = 0; j < 2; j++) {
          const t = ((now / 1000) * .45 + k * .31 + j * .5) % 1;
          const there = t < .5;
          if (S.down[k] && !there) continue;
          const [x, y] = at(linkPts(st), there ? t * 2 : 2 - t * 2);
          ctx.fillStyle = S.down[k] ? C.fail : C.data;
          ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
        }
      });

      // Trace head
      if (S.trace > 0 && S.trace < 1) {
        const [x, y] = at(tracePts(), S.trace);
        ctx.fillStyle = C.warn; ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
        if (!L.narrow) label("TRACE", x + 12, y, C.warn, "left");
      }
      // Release, then the forward fix, travel dev -> database
      const packet = (t, color, text) => {
        if (t <= 0 || t >= 1) return;
        const [x, y] = at(devPts(), easeInOut(t));
        ctx.fillStyle = color; ctx.fillRect(x - 5, y - 5, 10, 10);
        label(text, x, y - 16, color);
      };
      packet(seg(p, T.build), C.accent, "RELEASE");
      packet(seg(p, T.patch), C.pass, L.narrow ? "FIX" : "FIX FORWARD");
      ctx.globalAlpha = 1;
    }

    /* ----- DOM side: status, beats, caption, outage ----- */
    let beatNow = -1;
    const states = steps.map(s => [s.dataset.state, s.dataset.label]);
    const texts = steps.map(s => $("p", s).textContent);
    let swapTimer = 0;
    function setBeat(i) {
      if (i === beatNow) return;
      beatNow = i;
      status.dataset.state = states[i][0];
      stateLabel.textContent = states[i][1];
      beats.forEach((b, k) => { b.classList.toggle("on", k < i); b.classList.toggle("now", k === i); });
      root.style.setProperty("--state", `var(--${states[i][0] === "down" ? "fail" : states[i][0] === "triage" ? "warn" : "pass"})`);
      caption.classList.add("swap");
      clearTimeout(swapTimer);
      swapTimer = setTimeout(() => { caption.textContent = texts[beatNow]; caption.classList.remove("swap"); }, 160);
    }

    /* ----- The expand: the Siemens card from the Log opens into the frame around the replay -----
       The pinned stretch has two parts: a short intro (the card expands, its header becomes the
       bar, the replay reveals, dots pour out of the bar), then the story itself. */
    const pinEl = $(".replay-pin", root);
    const stage = $("#replayStage");
    const zoom = $("#zoomCanvas");
    const stats = bar ? $(".case-stats", bar) : null;
    let F = 110 / 270;                                      // intro share of the pinned scroll: 110vh of it (set in measure)
    let zctx, ZW = 0, ZH = 0, zx = 28, colW = 0, barH = 0, statsH = 0, lastI = -1;
    function zoomLayout() {
      ({ ctx: zctx, w: ZW, h: ZH } = fitCanvas(zoom, 1));
      zx = pinEl.getBoundingClientRect().left - zoom.getBoundingClientRect().left;
      colW = pinEl.clientWidth;
      barH = bar.offsetHeight; statsH = stats ? stats.offsetHeight : 0;
      lastI = -1;
    }
    const BAR_TOP = 74;                                     // matches .replay-on .case-bar { top }
    function dotRect(x0, y0, x1, y1, alpha) {               // a frame made of mesh dots
      const s = 7;
      zctx.globalAlpha = alpha;
      zctx.beginPath();
      const nx = Math.max(1, Math.round((x1 - x0) / s)), ny = Math.max(1, Math.round((y1 - y0) / s));
      for (let i = 0; i <= nx; i++) { const x = lerp(x0, x1, i / nx); zctx.rect(x - 1, y0 - 1, 2, 2); zctx.rect(x - 1, y1 - 1, 2, 2); }
      for (let j = 1; j < ny; j++) { const y = lerp(y0, y1, j / ny); zctx.rect(x0 - 1, y - 1, 2, 2); zctx.rect(x1 - 1, y - 1, 2, 2); }
      zctx.fill();
    }
    function brackets(x0, y0, x1, y1) {                     // accent corners lead the expansion
      const arm = 4, s = 7;
      zctx.globalAlpha = 1;
      zctx.fillStyle = COLOR.accent;
      zctx.beginPath();
      for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
        for (let k = 0; k <= arm; k++) { zctx.rect(cx + dx * k * s - 1.5, cy - 1.5, 3, 3); zctx.rect(cx - 1.5, cy + dy * k * s - 1.5, 3, 3); }
      }
      zctx.fill();
    }
    function intro(i) {
      // 1. fly: the card comes down from the Log above, trailing dots
      // 2. expand: it lands, its frame opens to fill the screen, the card rises into the bar
      // 3. reveal: the stats fade, the replay is revealed top to bottom
      const H = pinEl.clientHeight;
      const cardH = barH + statsH;
      const centerTop = (H - cardH) / 2;
      const f = easeOut(clamp(i / .24));                    // flight
      const e = easeInOut(clamp((i - .26) / .4));           // card -> frame
      const flyTop = lerp(-cardH - 90, centerTop, f);
      const barTop = lerp(flyTop, BAR_TOP, e);
      bar.style.transform = `translateY(${(barTop - BAR_TOP).toFixed(1)}px)`;
      bar.style.opacity = String(clamp(i / .03));
      if (stats) stats.style.opacity = String(1 - clamp((i - .42) / .14));
      const r = easeOut(clamp((i - .6) / .24));             // the replay is revealed top to bottom
      stage.style.opacity = r > 0 ? "1" : "0";
      stage.style.clipPath = r < 1 ? `inset(0 0 ${((1 - r) * 100).toFixed(2)}% 0)` : "none";

      if (Math.abs(i - lastI) < 1e-4) return;              // the canvas only redraws when it moves
      lastI = i;
      zctx.clearRect(0, 0, ZW, ZH);
      if (i <= 0) return;
      const cx0 = zx - 18, cx1 = zx + colW + 18;

      // flight trail: dots streaming back up toward the Log, thinning out
      if (f < 1) {
        const s = 7, tail = Math.min(barTop - 14, H * .6 * (1 - f) + 120);
        zctx.fillStyle = COLOR.accent;
        for (const x of [cx0, cx1]) {
          for (let d = 0; d < tail; d += s) {
            const y = barTop - 14 - d;
            if (y < 0) break;
            zctx.globalAlpha = .9 * (1 - d / tail);
            zctx.fillRect(x - 1, y - 1, 2, 2);
          }
        }
      }

      const pad = lerp(18, 0, e);
      const x0 = lerp(cx0, 8, e), x1 = lerp(cx1, ZW - 8, e);
      const y0 = lerp(barTop - pad - 14, 64, e), y1 = lerp(barTop + cardH + 18, H - 8, e);
      zctx.fillStyle = COLOR.text;
      dotRect(x0, y0, x1, y1, .32 * clamp((f - .6) / .4 + e));   // the frame settles in as it lands
      if (e > .6) dotRect(x0, BAR_TOP + barH + 8, x1, BAR_TOP + barH + 8, .2 * clamp((e - .6) / .4));
      if (r > 0 && r < 1) {
        const top = stage.getBoundingClientRect().top - zoom.getBoundingClientRect().top;
        const y = top + stage.clientHeight * r;
        zctx.fillStyle = COLOR.accent;
        dotRect(x0, y, x1, y, .9);
        zctx.fillStyle = COLOR.text;
      }
      brackets(x0, y0, x1, y1);
      zctx.globalAlpha = 1;
    }

    /* ----- Scroll: intro, then the pinned story ----- */
    let target = 0, shown = 0, iTarget = 0, iShown = 0;
    const measure = () => {
      const r = root.getBoundingClientRect();
      F = clamp(innerHeight * 1.1 / Math.max(1, r.height - innerHeight), .1, .8);
      const raw = clamp(-r.top / Math.max(1, r.height - innerHeight));
      iTarget = clamp(raw / F);
      target = clamp((raw - F) / (1 - F));
    };
    addEventListener("scroll", measure, { passive: true });
    addEventListener("resize", () => { setBarH(); layout(); zoomLayout(); measure(); });
    beats.forEach(b => b.addEventListener("click", () => {
      const r = root.getBoundingClientRect();
      const span = r.height - innerHeight;
      scrollTo({ top: scrollY + r.top + span * (F + (1 - F) * (B[+b.dataset.beat] + .02)), behavior: "smooth" });
    }));

    layout(); zoomLayout(); measure(); shown = target; iShown = iTarget;
    { const S = stateAt(0); for (let i = 0; i < 400; i++) stepItems(1 / 30, S, 0); }   // line already running
    caption.textContent = texts[0];

    loopWhileVisible(root, (dt, now) => {
      const ease = Math.min(1, dt * 9);
      shown += (target - shown) * ease;
      iShown += (iTarget - iShown) * ease;
      if (Math.abs(target - shown) < .0005) shown = target;
      if (Math.abs(iTarget - iShown) < .001) iShown = iTarget;
      intro(iShown);
      let a = clamp((iShown - .74) / .24);                  // dots pour out of the bar at the end of the intro
      if (a > .99) a = 1;
      const S = stateAt(shown);
      stepItems(dt, S, shown);
      draw(now, shown, a);
      let b = 0; B.forEach((v, i) => { if (shown >= v) b = i; });
      setBeat(b);
      meter.style.transform = `scaleX(${shown})`;
      const out = clamp((shown - T.down[0]) / (T.up[1] - T.down[0]));
      outage.textContent = shown < T.down[0] ? "0 MIN" : shown >= T.up[1] ? "< 1 H" : `${Math.round(out * 55)} MIN`;
    });
  }

  /* ==========================================================
     EDGE BOUNCE: scrolling past the top or bottom stretches the
     page a little and springs it back. Normal scrolling stays
     native and 1:1; this only runs when the page cannot move.
     ========================================================== */
  function edgeBounce() {
    if (reducedMotion) return;
    const parts = [$("#top"), $("#main")].filter(Boolean);
    if (!parts.length) return;
    document.documentElement.classList.add("edge-bounce");
    const MAX = 140;                                       // furthest the page can stretch, px
    let offset = 0, raf = 0, last = 0, held = 0, touchY = null;
    const maxScroll = () => Math.max(0, document.documentElement.scrollHeight - innerHeight);
    const apply = () => {
      const v = Math.abs(offset) < .5 ? "" : `translateY(${offset.toFixed(1)}px)`;
      parts.forEach(el => { el.style.transform = v; });
    };
    const settle = now => {                                // spring back once input stops
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      if (now - held > 90) offset *= Math.exp(-dt * 11);
      if (Math.abs(offset) < .5) { offset = 0; apply(); raf = 0; return; }
      apply();
      raf = requestAnimationFrame(settle);
    };
    const pull = delta => {                                // resistance grows as it stretches
      offset = clamp(offset + delta * (1 - Math.abs(offset) / MAX) * .45, -MAX, MAX);
      held = performance.now();
      apply();
      if (!raf) { last = held; raf = requestAnimationFrame(settle); }
    };
    addEventListener("wheel", e => {
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (scrollY <= 0 && dy < 0) pull(-dy);
      else if (scrollY >= maxScroll() - 1 && dy > 0) pull(-dy);
    }, { passive: true });
    addEventListener("touchstart", e => { touchY = e.touches[0].clientY; }, { passive: true });
    addEventListener("touchmove", e => {
      if (touchY === null) return;
      const y = e.touches[0].clientY, dy = y - touchY;
      touchY = y;
      if ((scrollY <= 0 && dy > 0) || (scrollY >= maxScroll() - 1 && dy < 0)) pull(dy);
    }, { passive: true });
    addEventListener("touchend", () => { touchY = null; held = 0; }, { passive: true });
  }

  /* ---------- Wire up ---------- */
  heroNetwork();
  incidentReplay();                                  // before the spine measures the page
  spineFlow();
  edgeBounce();

  const role = $("#role");
  if (role) setTimeout(() => decode(role, 900), 1300);   // after the mesh has mostly assembled
  onVisible($("#inc-title"), () => decode($("#inc-title")), .6);

  $$(".odometer").forEach(el => onVisible(el, () => setOdometer(el, +el.dataset.value, el.dataset.suffix || ""), .6));

  const vuln = $("#vuln");
  if (reducedMotion) { if (vuln) vuln.classList.add("in"); }
  else onVisible(vuln, () => vuln.classList.add("in"), .5);

  const sw = $("#switch");
  if (sw) switchPanel(sw);

  const testify = $(".pcard.agent");
  if (testify && !reducedMotion) {
    testify.classList.add("is-building");            // hold the blocks back until the build runs
    onVisible(testify, () => agentBuild(testify), .35);
  }
})();
