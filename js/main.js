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
     HERO — the name as a network mesh (recipe 4, adapted)
     portrait: scattered packets assemble into the name
     firewall: the cursor inspects links and drops threat packets
     disintegrate: scroll breaks the mesh into packets that flow
                   into the spine below

     Performance (24 fps floor):
     - canvas renders at 1x density (a dot mesh needs no retina)
     - once assembled, the mesh is baked into an offscreen canvas
       and blitted; only packets and the firewall patch redraw
     - moving dots are batched into a few paths by alpha bucket
     - adaptive quality: if frames run slower than 24 fps for
       half a second, traffic is thinned, then the mesh coarsened
     ========================================================== */
  function heroNetwork() {
    const hero = $("#top");
    const canvas = $("#heroNet");
    const name = $("#name");
    const inner = $("#heroInner");
    const dropsEl = $("#drops");
    const spine = $("#spine");
    if (!hero || !canvas || !name || !canvas.getContext) return;

    const small = () => innerWidth < 760;
    const R = 120;                               // firewall radius
    let view, nodes = [], links = new Int32Array(0), amb = [], ambLinks = [], packets = [], bursts = [];
    let t0 = 0, spineX = 0, progress = 0, lastP = -1, drops = 0, spawnClock = 0;
    let cache = null, quality = 0, slowTime = 0;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false, seen: false };
    const buckets = Array.from({ length: 8 }, () => []);   // [colour 0..1] x [alpha 0..3]

    function build() {
      view = fitCanvas(canvas, 1);
      const cr = canvas.getBoundingClientRect();
      const step = (small() ? 4 : 7) + (quality >= 2 ? 2 : 0);

      // Rasterise the real <h1> text at its real position, then sample it into nodes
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
      let minX = Infinity, maxX = -Infinity;
      for (let y = 0; y < off.height; y += step) {
        for (let x = 0; x < off.width; x += step) {
          if (data[(y * off.width + x) * 4 + 3] < 128) continue;
          const angle = Math.random() * Math.PI * 2;
          const reach = 180 + Math.random() * 380;
          grid.set(`${x / step}|${y / step}`, nodes.length);
          nodes.push({
            hx: x, hy: y, x, y,
            sx: x + Math.cos(angle) * reach, sy: y + Math.sin(angle) * reach,
            r: Math.random(), nx: 0, d: 0, flash: 0, local: false, lx: x, ly: y
          });
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        }
      }
      const spanX = Math.max(1, maxX - minX);
      nodes.forEach(n => { n.nx = (n.hx - minX) / spanX; });

      // Mesh links: right and down neighbours, plus some diagonals
      const pairs = [];
      nodes.forEach((n, i) => {
        const c = n.hx / step, r = n.hy / step;
        const right = grid.get(`${c + 1}|${r}`), down = grid.get(`${c}|${r + 1}`), diag = grid.get(`${c + 1}|${r + 1}`);
        if (right !== undefined) pairs.push(i, right);
        if (down !== undefined) pairs.push(i, down);
        if (diag !== undefined && n.r < .22) pairs.push(i, diag);
      });
      links = Int32Array.from(pairs);

      // Ambient network around the name
      const count = Math.round((small() ? 16 : 34) * (quality >= 1 ? .5 : 1));
      amb = Array.from({ length: count }, () => ({
        x: Math.random() * view.w, y: Math.random() * view.h,
        vx: (Math.random() - .5) * 8, vy: (Math.random() - .5) * 8
      }));
      ambLinks = [];
      amb.forEach((a, i) => {
        amb.map((b, j) => [j, (a.x - b.x) ** 2 + (a.y - b.y) ** 2])
          .filter(([j]) => j !== i).sort((p, q) => p[1] - q[1]).slice(0, 2)
          .forEach(([j]) => { if (i < j) ambLinks.push(i, j); });
      });
      packets = []; bursts = []; cache = null; lastP = -1;
      spineX = spine ? spine.getBoundingClientRect().left - cr.left : 40;
      document.documentElement.classList.add("net-on");
    }

    // The settled mesh, drawn once into an offscreen canvas
    function bake() {
      cache = document.createElement("canvas");
      cache.width = canvas.width; cache.height = canvas.height;
      const g = cache.getContext("2d");
      g.strokeStyle = "rgba(231,234,240,.2)";
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < links.length; i += 2) {
        const a = nodes[links[i]], b = nodes[links[i + 1]];
        g.moveTo(a.hx, a.hy); g.lineTo(b.hx, b.hy);
      }
      g.stroke();
      const s = small() ? 1.6 : 2;
      g.fillStyle = COLOR.text;
      g.beginPath();
      for (const n of nodes) g.rect(n.hx - s / 2, n.hy - s / 2, s, s);
      g.fill();
    }

    function spawnPacket() {
      if (!nodes.length || !amb.length) return;
      const src = amb[Math.floor(Math.random() * amb.length)];
      const target = Math.floor(Math.random() * nodes.length);
      const n = nodes[target];
      const dist = Math.hypot(n.hx - src.x, n.hy - src.y);
      packets.push({ sx: src.x, sy: src.y, target, t: 0, dur: clamp(dist / 280, .6, 3), threat: Math.random() < .18, x: src.x, y: src.y });
    }

    function drop(p) {
      p.dead = true;
      bursts.push({ x: p.x, y: p.y, t: 0 });
      drops++;
      if (dropsEl) dropsEl.textContent = String(drops).padStart(3, "0");
    }

    function adapt(dt) {
      // dt is capped at 50 ms by the loop; anything over 1/24 s is below the floor
      if (dt > 1 / 24) slowTime += dt; else slowTime = Math.max(0, slowTime - dt * .5);
      if (slowTime > .5 && quality < 2) {
        quality++; slowTime = 0;
        build(); t0 = performance.now() - 5000;
      }
    }

    function frame(dt, now) {
      adapt(dt);
      const { ctx, w, h } = view;
      const te = clamp((now - t0) / 2200);   // assembly progress
      const p = progress;                    // scroll progress
      const size = small() ? 1.6 : 2;
      ctx.clearRect(0, 0, w, h);

      if (inner && p !== lastP) {            // style writes only when the scroll position changed
        inner.style.opacity = String(clamp(1 - p * 2.4));
        inner.style.transform = `translateY(${-p * 90}px)`;
        lastP = p;
      }

      // pointer follows with a little lag, which reads as weight
      const follow = 1 - Math.exp(-14 * dt);
      pointer.x += (pointer.tx - pointer.x) * follow;
      pointer.y += (pointer.ty - pointer.y) * follow;
      const pa = pointer.active && p < .2 && te >= 1;

      // ---- Ambient network ----
      const ambAlpha = clamp(1 - p * 2) * clamp(te * 2);
      for (const a of amb) {
        a.x += a.vx * dt; a.y += a.vy * dt;
        if (a.x < 0 || a.x > w) a.vx *= -1;
        if (a.y < 0 || a.y > h) a.vy *= -1;
      }
      if (ambAlpha > 0) {
        ctx.globalAlpha = ambAlpha;
        ctx.strokeStyle = "rgba(231,234,240,.07)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < ambLinks.length; i += 2) { const a = amb[ambLinks[i]], b = amb[ambLinks[i + 1]]; ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
        ctx.stroke();
        ctx.fillStyle = "rgba(231,234,240,.35)";
        ctx.beginPath();
        for (const a of amb) ctx.rect(a.x - 1.5, a.y - 1.5, 3, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (te >= 1 && p === 0) {
        // ---- Settled: blit the baked mesh, redraw only the firewall patch ----
        if (!cache) bake();
        ctx.drawImage(cache, 0, 0, w, h);
        if (pa) {
          const reach = R + 10;
          for (const n of nodes) {
            const dx = n.hx - pointer.x, dy = n.hy - pointer.y;
            n.local = dx * dx + dy * dy < reach * reach;
            if (!n.local) continue;
            const dd = Math.hypot(dx, dy);
            const push = dd < R && dd > .01 ? Math.pow(1 - dd / R, 2) * 28 : 0;
            n.lx = n.hx + (push ? dx / dd * push : 0);
            n.ly = n.hy + (push ? dy / dd * push : 0);
          }
          ctx.save();
          ctx.beginPath();
          ctx.arc(pointer.x, pointer.y, reach, 0, Math.PI * 2);
          ctx.clip();
          ctx.clearRect(pointer.x - reach, pointer.y - reach, reach * 2, reach * 2);
          ctx.strokeStyle = COLOR.warn;
          ctx.globalAlpha = .75;
          ctx.beginPath();
          for (let i = 0; i < links.length; i += 2) {
            const a = nodes[links[i]], b = nodes[links[i + 1]];
            if (!a.local || !b.local) continue;
            ctx.moveTo(a.lx, a.ly); ctx.lineTo(b.lx, b.ly);
          }
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.fillStyle = COLOR.text;
          ctx.beginPath();
          for (const n of nodes) if (n.local) ctx.rect(n.lx - size / 2, n.ly - size / 2, size, size);
          ctx.fill();
          ctx.restore();
        }
      } else {
        // ---- Moving: assemble and/or disintegrate, batched draws ----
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
            if (a.d > .02 || b.d > .02) continue;
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          }
          ctx.stroke();
        }
        buckets.forEach(b => { b.length = 0; });
        for (const n of nodes) {
          let alpha = .25 + .75 * clamp((te - n.r * .4) / .6);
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

      // ---- Packets ----
      if (te > .7 && p < .25) {
        spawnClock += dt;
        const every = (small() ? .42 : .2) * (quality >= 1 ? 2 : 1);
        while (spawnClock > every) { spawnClock -= every; spawnPacket(); }
      }
      const packetAlpha = clamp(1 - p * 4);
      if (packetAlpha > 0) ctx.lineWidth = 1;
      for (const pk of packets) {
        if (pk.dead) continue;
        pk.t += dt / pk.dur;
        const n = nodes[pk.target];
        const nx = te >= 1 && p === 0 ? n.hx : n.x, ny = te >= 1 && p === 0 ? n.hy : n.y;
        pk.x = lerp(pk.sx, nx, pk.t); pk.y = lerp(pk.sy, ny, pk.t);
        if (pk.threat) {
          if (pa && Math.hypot(pk.x - pointer.x, pk.y - pointer.y) < R) { drop(pk); continue; }
          if (pk.t > .85) { drop(pk); continue; }   // the perimeter catches the rest
        }
        if (pk.t >= 1) { pk.dead = true; n.flash = 1; continue; }
        if (packetAlpha <= 0) continue;
        const back = clamp(pk.t - .06);
        ctx.globalAlpha = .55 * packetAlpha;
        ctx.strokeStyle = pk.threat ? COLOR.fail : COLOR.text;
        ctx.beginPath();
        ctx.moveTo(lerp(pk.sx, nx, back), lerp(pk.sy, ny, back));
        ctx.lineTo(pk.x, pk.y);
        ctx.stroke();
        ctx.globalAlpha = packetAlpha;
        ctx.fillStyle = pk.threat ? COLOR.fail : COLOR.text;
        ctx.fillRect(pk.x - 1.5, pk.y - 1.5, 3, 3);
      }
      packets = packets.filter(pk => !pk.dead);

      // arrival flashes (a handful of nodes at most)
      ctx.fillStyle = COLOR.accent;
      for (const n of nodes) {
        if (n.flash <= 0) continue;
        n.flash = Math.max(0, n.flash - dt * 3);
        ctx.globalAlpha = n.flash * packetAlpha;
        ctx.fillRect(n.hx - 2, n.hy - 2, 4, 4);
      }

      // dropped threats: a small X that fades
      ctx.strokeStyle = COLOR.fail;
      for (const b of bursts) {
        b.t += dt * 2.2;
        if (b.t >= 1) continue;
        const s = 4 + b.t * 4;
        ctx.globalAlpha = 1 - b.t;
        ctx.beginPath();
        ctx.moveTo(b.x - s, b.y - s); ctx.lineTo(b.x + s, b.y + s);
        ctx.moveTo(b.x + s, b.y - s); ctx.lineTo(b.x - s, b.y + s);
        ctx.stroke();
      }
      bursts = bursts.filter(b => b.t < 1);

      // firewall ring around the cursor
      if (pa) {
        ctx.globalAlpha = .55;
        ctx.strokeStyle = COLOR.warn;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = .85;
        ctx.fillStyle = COLOR.warn;
        ctx.font = "500 11px 'IBM Plex Mono', monospace";
        ctx.fillText("FW · INSPECT", pointer.x + R * .72, pointer.y - R * .72);
      }
      ctx.globalAlpha = 1;
    }

    const start = async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      try { build(); } catch { return; }
      t0 = performance.now();

      if (reducedMotion) {             // one still frame: the assembled mesh
        t0 = performance.now() - 5000;
        frame(0, performance.now());
        addEventListener("resize", () => { build(); frame(0, performance.now()); });
        return;
      }

      // The hero scrolls normally; progress is how far it has left the screen
      let queued = false;
      const track = () => { queued = false; progress = clamp(-hero.getBoundingClientRect().top / (hero.offsetHeight * .85)); };
      addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(track); } }, { passive: true });
      track();
      if (finePointer) {
        const pin = $(".hero-pin");
        pin.addEventListener("pointermove", e => {
          const r = canvas.getBoundingClientRect();
          pointer.tx = e.clientX - r.left; pointer.ty = e.clientY - r.top;
          if (!pointer.seen) { pointer.x = pointer.tx; pointer.y = pointer.ty; pointer.seen = true; }
          pointer.active = true;
        });
        pin.addEventListener("pointerleave", () => { pointer.active = false; pointer.seen = false; });
      }
      let resizeTimer = 0;
      addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { build(); t0 = performance.now() - 5000; }, 150);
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
      const front = clamp(innerHeight * .68 - main.getBoundingClientRect().top, 0, height);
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
     INCIDENT REPLAY — sticky status panel follows the steps
     ========================================================== */
  function incidentReplay() {
    const panel = $("#incPanel");
    const steps = $$(".inc-step");
    const phases = $$(".inc-phases li");
    const stateLabel = $("#incState");
    const meter = $("#incMeter");
    if (!panel || !steps.length) return;
    let current = -1, queued = false;
    const update = () => {
      queued = false;
      const line = innerHeight * .55;
      let idx = 0;
      steps.forEach((s, i) => { if (s.getBoundingClientRect().top <= line) idx = i; });
      if (idx === current) return;
      current = idx;
      const s = steps[idx];
      steps.forEach((el, i) => el.classList.toggle("now", i === idx));
      phases.forEach((el, i) => { el.classList.toggle("on", i < idx); el.classList.toggle("now", i === idx); });
      panel.dataset.state = s.dataset.state;
      if (stateLabel) stateLabel.textContent = s.dataset.label;
      if (meter) meter.style.transform = `scaleX(${(idx + 1) / steps.length})`;
    };
    addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  /* ---------- Wire up ---------- */
  heroNetwork();
  spineFlow();
  incidentReplay();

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