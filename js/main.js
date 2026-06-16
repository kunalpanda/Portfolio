/* ============================================================
   KUNAL PANDYA — PORTFOLIO · sheet behaviors
   Zone rail progress · scroll reveals · spec counters · rotator
   ============================================================ */
(() => {
  "use strict";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];

  /* ---------- Year stamps ---------- */
  const year = String(new Date().getFullYear());
  const y1 = $("#year"), y2 = $("#tbYear");
  if (y1) y1.textContent = year;
  if (y2) y2.textContent = year;

  /* ---------- Zone rail: progress fill + active zone ---------- */
  const railFill = $("#railFill");
  const railLinks = $$(".rail a");
  const zones = $$("[data-zone]").filter(el => el.tagName === "SECTION");

  function onScroll() {
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    if (railFill && max > 0) {
      railFill.style.height = `${(window.scrollY / max) * 100}%`;
    }
    // active zone = last section whose top has passed 45% of the viewport
    let active = zones[0];
    for (const z of zones) {
      if (z.getBoundingClientRect().top <= window.innerHeight * 0.45) active = z;
    }
    const id = active ? active.dataset.zone : null;
    railLinks.forEach(a => a.classList.toggle("active", a.dataset.zone === id));
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- Scroll reveals ---------- */
  const revealEls = $$(".reveal");
  if (reduced || !("IntersectionObserver" in window)) {
    revealEls.forEach(el => el.classList.add("in"));
  } else {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      }
    }, { threshold: 0.12 });
    revealEls.forEach(el => io.observe(el));
  }

  /* ---------- Spec counters (instrument readout tick-up) ---------- */
  const counters = $$(".count");

  function runCounter(el) {
    const target = parseFloat(el.dataset.count);
    const suffix = el.dataset.suffix || "";
    if (reduced) { el.textContent = target + suffix; return; }
    const duration = 1200;
    const start = performance.now();
    function frame(now) {
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      el.textContent = Math.round(target * eased) + suffix;
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  if ("IntersectionObserver" in window && !reduced) {
    const cio = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) {
          runCounter(e.target);
          cio.unobserve(e.target);
        }
      }
    }, { threshold: 0.6 });
    counters.forEach(el => cio.observe(el));
  } else {
    counters.forEach(runCounter);
  }

  /* ---------- Hero rotator ---------- */
  const rotator = $("#rotator");
  const words = [
    "agentic AI systems",
    "fault-tolerant distributed systems",
    "CI/CD automation",
    "full-stack platforms"
  ];
  if (rotator && !reduced) {
    let i = 0;
    setInterval(() => {
      rotator.classList.add("fading");
      setTimeout(() => {
        i = (i + 1) % words.length;
        rotator.textContent = words[i];
        rotator.classList.remove("fading");
      }, 260);
    }, 3200);
  }
})();
