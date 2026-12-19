/* GSM-MCSN 19 Dec 2026 earthquake dashboard. Data: window.DASH (data.js, built by scripts/02_analysis.py). */
(function () {
  "use strict";
  const D = window.DASH;
  const $ = (id) => document.getElementById(id);
  const NS = "http://www.w3.org/2000/svg";

  // ------------------------------------------------------------------ helpers
  const fmt = {
    n: (v, d = 0) => (v == null || isNaN(v) ? "–" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })),
    c: (v) => { // compact
      if (v == null || isNaN(v)) return "–";
      const a = Math.abs(v);
      if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
      if (a >= 1e4) return Math.round(v / 1e3) + "K";
      if (a >= 1e3) return (v / 1e3).toFixed(1) + "K";
      return Math.round(v).toString();
    },
    p: (v, d = 0) => (v == null ? "–" : (v * 100).toFixed(d) + "%"),
    s: (v, d = 2) => (v == null || isNaN(v) ? "–" : (v > 0 ? "+" : "") + Number(v).toFixed(d)),
  };
  const roman = (m) => (m < 1.5 ? "I" : m < 2.5 ? "II" : m < 3.5 ? "III" : m < 4.5 ? "IV" : "V+");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const mmt = (sec) => { // seconds after 10:30:00 MMT -> clock string
    const m = 30 + Math.floor(sec / 60), s = sec - Math.floor(sec / 60) * 60;
    return `10:${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
  };
  function svgEl(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  const tip = $("tip");
  function showTip(html, ev) {
    tip.innerHTML = html; tip.style.display = "block";
    const pad = 14, r = tip.getBoundingClientRect();
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  const hideTip = () => { tip.style.display = "none"; };
  const row = (k, v) => `<div class="t-row"><span>${k}</span><span>${v}</span></div>`;

  function legend(id, items) {
    $(id).innerHTML = items.map((it) => {
      const k = it.kind || "dot";
      let sw = "";
      if (k === "dot") sw = `<i class="key-dot" style="background:${it.color}"></i>`;
      else if (k === "ring") sw = `<i class="key-dot" style="border:2px solid ${it.color};width:10px;height:10px"></i>`;
      else if (k === "dia") sw = `<i class="key-dia" style="background:${it.color}"></i>`;
      else if (k === "line") sw = `<i class="key-line" style="border-color:${it.color}"></i>`;
      else if (k === "dash") sw = `<i class="key-dash"></i>`;
      else if (k === "band") sw = `<i class="key-band" style="background:${it.color}"></i>`;
      else if (k === "sq") sw = `<i class="key-sq" style="background:${it.color}"></i>`;
      return `<span>${sw}${esc(it.label)}</span>`;
    }).join("");
  }

  // ------------------------------------------------------------------ table
  function table(id, cols, rows, opt = {}) {
    const host = $(id);
    let sortK = opt.sort || null, dir = opt.dir || -1;
    function draw() {
      const rs = rows.slice();
      if (sortK) rs.sort((a, b) => {
        const x = a[sortK], y = b[sortK];
        if (x == null) return 1; if (y == null) return -1;
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
      });
      let h = '<table class="dt"><thead><tr>';
      for (const c of cols) h += `<th class="${c.num ? "num" : ""}" data-k="${c.k}">${esc(c.label)}${sortK === c.k ? (dir > 0 ? " ▲" : " ▼") : ""}</th>`;
      h += "</tr></thead><tbody>";
      for (const r of rs) {
        h += "<tr>";
        for (const c of cols) {
          const v = r[c.k];
          h += `<td class="${c.num ? "num" : ""}">${c.html ? c.html(v, r) : c.f ? c.f(v, r) : esc(v == null ? "–" : v)}</td>`;
        }
        h += "</tr>";
      }
      host.innerHTML = h + "</tbody></table>";
      host.querySelectorAll("th").forEach((th) => th.addEventListener("click", () => {
        const k = th.dataset.k; if (sortK === k) dir = -dir; else { sortK = k; dir = -1; } draw();
      }));
    }
    draw();
  }

  function observe(host, fn) {
    if (host._ro) host._ro.disconnect();
    host._ro = new ResizeObserver(() => requestAnimationFrame(fn));
    host._ro.observe(host);
  }
  // ------------------------------------------------------------------ chart
  function scaler(ax, r0, r1) {
    const f = ax.log ? Math.log10 : (v) => v, a = f(ax.min), b = f(ax.max);
    return (v) => r0 + ((f(ax.log ? Math.max(v, ax.min * 1e-3) : v) - a) / (b - a)) * (r1 - r0);
  }
  function ticks(ax) {
    if (ax.ticks) return ax.ticks;
    if (ax.log) {
      const out = [], ms = ax.mult || [1, 2, 5];
      for (let e = Math.floor(Math.log10(ax.min)); e <= Math.ceil(Math.log10(ax.max)); e++)
        for (const m of ms) { const v = m * 10 ** e; if (v >= ax.min * 0.999 && v <= ax.max * 1.001) out.push(+v.toPrecision(6)); }
      return out;
    }
    const span = ax.max - ax.min, s0 = span / (ax.n || 5), mag = 10 ** Math.floor(Math.log10(s0));
    const st = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= s0);
    const out = [];
    for (let v = Math.ceil(ax.min / st) * st; v <= ax.max + 1e-9; v += st) out.push(+v.toFixed(10));
    return out;
  }
  const tickFmt = (v) => (Math.abs(v) >= 1000 ? fmt.n(v) : +Number(v).toPrecision(3) + "");

  function plot(id, cfg) {
    const host = $(id);
    let lastW = 0;
    function render() {
      const W = host.clientWidth || 480;
      if (W === lastW) return; lastW = W;
      host.innerHTML = "";
      const H = cfg.height || 290;
      const m = Object.assign({ l: 50, r: 18, t: 12, b: 40 }, cfg.margin || {});
      const svg = svgEl("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": cfg.aria || "" }, host);
      const X = scaler(cfg.x, m.l, W - m.r), Y = scaler(cfg.y, H - m.b, m.t);
      const yc = (v) => Math.min(Math.max(v, cfg.y.min), cfg.y.max);
      for (const t of ticks(cfg.y)) {
        const y = Y(t);
        svgEl("line", { x1: m.l, x2: W - m.r, y1: y, y2: y, class: "gridl" }, svg);
        svgEl("text", { x: m.l - 6, y: y + 3.5, "text-anchor": "end" }, svg).textContent = (cfg.y.fmt || tickFmt)(t);
      }
      for (const t of ticks(cfg.x)) {
        const x = X(t);
        if (cfg.x.grid) svgEl("line", { x1: x, x2: x, y1: m.t, y2: H - m.b, class: "gridl" }, svg);
        svgEl("line", { x1: x, x2: x, y1: H - m.b, y2: H - m.b + 4, class: "axisl" }, svg);
        svgEl("text", { x, y: H - m.b + 16, "text-anchor": "middle" }, svg).textContent = (cfg.x.fmt || tickFmt)(t);
      }
      svgEl("line", { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, class: "axisl" }, svg);
      if (cfg.x.label) svgEl("text", { x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = cfg.x.label;
      if (cfg.y.label) {
        const cy = (m.t + H - m.b) / 2;
        svgEl("text", { x: 11, y: cy, "text-anchor": "middle", transform: `rotate(-90 11 ${cy})` }, svg).textContent = cfg.y.label;
      }
      const cid = "c" + Math.random().toString(36).slice(2);
      const cp = svgEl("clipPath", { id: cid }, svgEl("defs", {}, svg));
      svgEl("rect", { x: m.l, y: m.t - 4, width: W - m.l - m.r, height: H - m.t - m.b + 4 }, cp);
      const g = svgEl("g", { "clip-path": `url(#${cid})` }, svg);
      const top = svgEl("g", {}, svg);
      const labels = svgEl("g", {}, svg);
      for (const L of cfg.layers) {
        if (L.type === "band") {
          let d = "";
          L.x.forEach((xv, i) => { d += (i ? "L" : "M") + X(xv) + "," + Y(yc(L.hi[i])); });
          for (let i = L.x.length - 1; i >= 0; i--) d += "L" + X(L.x[i]) + "," + Y(yc(L.lo[i]));
          svgEl("path", { d: d + "Z", style: `fill:${L.color};stroke:none` }, g);
        } else if (L.type === "line") {
          let d = "", pen = false;
          L.x.forEach((xv, i) => {
            const yv = L.y[i];
            if (yv == null || isNaN(yv)) { pen = false; return; }
            d += (pen ? "L" : "M") + X(xv) + "," + Y(yc(yv)); pen = true;
          });
          const attrs = L.ref ? { d, class: "ref" } : { d, style: `fill:none;stroke:${L.color};stroke-width:${L.width || 2};stroke-linejoin:round;stroke-linecap:round;${L.opacity ? "stroke-opacity:" + L.opacity : ""}` };
          svgEl("path", attrs, g);
          if (L.endLabel) {
            const i = L.x.length - 1;
            svgEl("text", { x: X(L.x[i]) + 4, y: Y(yc(L.y[i])) + 3.5, class: "lbl" }, labels).textContent = L.endLabel;
          }
        } else if (L.type === "hline" || L.type === "vline") {
          const isH = L.type === "hline";
          const p = isH ? Y(L.v) : X(L.v);
          svgEl("line", isH ? { x1: m.l, x2: W - m.r, y1: p, y2: p, class: "ref" } : { x1: p, x2: p, y1: m.t, y2: H - m.b, class: "ref" }, g);
          if (L.label) {
            const t = svgEl("text", isH ? { x: W - m.r - 2, y: p - 4, "text-anchor": "end" } : { x: p + 4, y: m.t + 10 }, labels);
            t.textContent = L.label;
          }
        } else if (L.type === "err") {
          for (const d of L.data) {
            svgEl("line", { x1: X(d.x), x2: X(d.x), y1: Y(yc(d.lo)), y2: Y(yc(d.hi)), style: `stroke:${L.color};stroke-width:1.5` }, g);
          }
        } else if (L.type === "pts") {
          for (const d of L.data) {
            if (d.y == null || isNaN(d.y)) continue;
            const x = X(d.x), y = Y(yc(d.y)), r = L.r || 4.5;
            const col = d.color || L.color;
            const st = L.hollow ? `fill:var(--surface);stroke:${col};stroke-width:2` : `fill:${col};stroke:var(--surface);stroke-width:2`;
            if ((d.shape || L.shape) === "dia") svgEl("path", { d: `M${x},${y - r - 1}L${x + r + 1},${y}L${x},${y + r + 1}L${x - r - 1},${y}Z`, style: st }, top);
            else svgEl("circle", { cx: x, cy: y, r, style: st }, top);
            if (d.label) {
              const anchor = d.anchor || "start";
              svgEl("text", { x: x + (anchor === "start" ? 8 : anchor === "end" ? -8 : 0), y: y + (d.dy != null ? d.dy : 3.5), "text-anchor": anchor, class: "lbl" }, labels).textContent = d.label;
            }
            if (L.tip) {
              const h = svgEl("circle", { cx: x, cy: y, r: 11, class: "hit" }, top);
              h.addEventListener("mousemove", (ev) => showTip(L.tip(d), ev));
              h.addEventListener("mouseleave", hideTip);
            }
          }
        }
      }
      if (cfg.cross) {
        const xs = cfg.cross.x.map(X);
        const xh = svgEl("line", { y1: m.t, y2: H - m.b, class: "xh", style: "display:none" }, svg);
        const ov = svgEl("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
        svg.appendChild(top);
        ov.addEventListener("mousemove", (ev) => {
          const bb = svg.getBoundingClientRect(), px = ((ev.clientX - bb.left) / bb.width) * W;
          let k = 0; xs.forEach((v, i) => { if (Math.abs(v - px) < Math.abs(xs[k] - px)) k = i; });
          xh.setAttribute("x1", xs[k]); xh.setAttribute("x2", xs[k]); xh.style.display = "";
          showTip(cfg.cross.tip(k), ev);
        });
        ov.addEventListener("mouseleave", () => { xh.style.display = "none"; hideTip(); });
      }
    }
    render();
    observe(host, render);
    return { redraw: () => { lastW = 0; render(); } };
  }

  // horizontal bars: rows [{label, value, color, tip, endLabel}]
  function hbars(id, rows, o = {}) {
    const host = $(id);
    let lastW = 0;
    function render() {
      const W = host.clientWidth || 480; if (W === lastW) return; lastW = W;
      host.innerHTML = "";
      const lw = o.labelW || 150, rw = o.rightW || 56, bh = Math.min(o.barH || 14, 24), gap = o.gap || 10;
      const H = rows.length * (bh + gap) + 24;
      const svg = svgEl("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": o.aria || "" }, host);
      const max = o.max || Math.max(...rows.map((r) => r.value)) * 1.05;
      const X = (v) => lw + (v / max) * (W - lw - rw);
      for (const t of ticks({ min: 0, max, n: 4 })) {
        svgEl("line", { x1: X(t), x2: X(t), y1: 0, y2: H - 18, class: "gridl" }, svg);
        svgEl("text", { x: X(t), y: H - 4, "text-anchor": "middle" }, svg).textContent = (o.tickFmt || tickFmt)(t);
      }
      rows.forEach((r, i) => {
        const y = i * (bh + gap) + 4;
        svgEl("text", { x: lw - 8, y: y + bh / 2 + 4, "text-anchor": "end", class: "lbl" }, svg).textContent = r.label;
        if (r.segments) {
          let x0 = 0; const tot = r.segments.reduce((a, s) => a + s.v, 0);
          r.segments.forEach((s, j) => {
            if (!s.v) return;
            const w = (s.v / tot) * (X(max) - lw) - (j < r.segments.length - 1 ? 2 : 0);
            const xs = lw + (x0 / tot) * (X(max) - lw);
            const rad = 4;
            const rect = svgEl("rect", { x: xs, y, width: Math.max(w, 0.5), height: bh, rx: rad, style: `fill:${s.color}` }, svg);
            rect.addEventListener("mousemove", (ev) => showTip(r.tip(s), ev)); rect.addEventListener("mouseleave", hideTip);
            x0 += s.v;
          });
          if (r.endLabel) svgEl("text", { x: X(max) + 6, y: y + bh / 2 + 4, class: "lbl" }, svg).textContent = r.endLabel;
        } else {
          const x1 = X(Math.max(r.value, 0)), w = x1 - lw, rad = Math.min(4, w / 2);
          const d = `M${lw},${y}H${x1 - rad}Q${x1},${y} ${x1},${y + rad}V${y + bh - rad}Q${x1},${y + bh} ${x1 - rad},${y + bh}H${lw}Z`;
          const p = svgEl("path", { d, style: `fill:${r.color}` }, svg);
          if (r.tip) { p.addEventListener("mousemove", (ev) => showTip(r.tip, ev)); p.addEventListener("mouseleave", hideTip); }
          svgEl("text", { x: x1 + 6, y: y + bh / 2 + 4, class: "lbl" }, svg).textContent = r.endLabel != null ? r.endLabel : (o.valFmt || tickFmt)(r.value);
        }
      });
      if (o.ref != null) {
        svgEl("line", { x1: X(o.ref), x2: X(o.ref), y1: 0, y2: H - 18, class: "ref" }, svg);
        if (o.refLabel) svgEl("text", { x: X(o.ref) + 4, y: H - 22 }, svg).textContent = o.refLabel;
      }
    }
    render();
    observe(host, render);
  }

  // vertical columns
  function columns(id, rows, o = {}) {
    const host = $(id);
    let lastW = 0;
    function render(force) {
      const W = host.clientWidth || 400; if (W === lastW && !force) return; lastW = W;
      host.innerHTML = "";
      const H = o.height || 220, m = { l: 46, r: 10, t: 18, b: 36 };
      const svg = svgEl("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": o.aria || "" }, host);
      const max = o.max || Math.max(...rows.map((r) => r.value)) * 1.12;
      const Y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
      for (const t of ticks({ min: 0, max, n: 4 })) {
        svgEl("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: "gridl" }, svg);
        svgEl("text", { x: m.l - 6, y: Y(t) + 3.5, "text-anchor": "end" }, svg).textContent = fmt.c(t);
      }
      svgEl("line", { x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0), class: "axisl" }, svg);
      const band = (W - m.l - m.r) / rows.length, bw = Math.min(24, band * 0.6);
      rows.forEach((r, i) => {
        const cx = m.l + band * (i + 0.5), x0 = cx - bw / 2, y1 = Y(r.value), rad = Math.min(4, (Y(0) - y1) / 2);
        const d = r.value > 0 ? `M${x0},${Y(0)}V${y1 + rad}Q${x0},${y1} ${x0 + rad},${y1}H${x0 + bw - rad}Q${x0 + bw},${y1} ${x0 + bw},${y1 + rad}V${Y(0)}Z` : "";
        if (d) {
          const p = svgEl("path", { d, style: `fill:${r.color}` }, svg);
          p.addEventListener("mousemove", (ev) => showTip(r.tip, ev)); p.addEventListener("mouseleave", hideTip);
        }
        svgEl("text", { x: cx, y: y1 - 5, "text-anchor": "middle", class: "lbl" }, svg).textContent = fmt.c(r.value);
        svgEl("text", { x: cx, y: H - m.b + 15, "text-anchor": "middle" }, svg).textContent = r.label;
        if (r.sub) svgEl("text", { x: cx, y: H - m.b + 28, "text-anchor": "middle" }, svg).textContent = r.sub;
      });
    }
    render();
    observe(host, () => render());
    return { update: (nr) => { rows = nr; render(true); } };
  }

  // ------------------------------------------------------------------ theme + maps
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  };
  // Esri gray canvas: works from file:// (no referer needed)
  const TILE = (dark) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${dark ? "World_Dark_Gray_Base" : "World_Light_Gray_Base"}/MapServer/tile/{z}/{y}/{x}`;
  const maps = [];
  function baseMap(id, opt = {}) {
    const map = L.map(id, Object.assign({ scrollWheelZoom: false, zoomSnap: 0.25, center: [16.95, 95.9], zoom: 8 }, opt));
    const tl = L.tileLayer(TILE(isDark()), {
      maxZoom: 16,
      attribution: "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
    }).addTo(map);
    maps.push({ map, tl });
    return map;
  }
  function applyTheme() { maps.forEach(({ tl }) => tl.setUrl(TILE(isDark()))); }
  $("themeBtn").addEventListener("click", () => {
    document.documentElement.dataset.theme = isDark() ? "light" : "dark"; applyTheme();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

  const C = { s1: "var(--s1)", s2: "var(--s2)", s3: "var(--s3)", ink: "var(--ink)", ink2: "var(--ink-2)", neutral: "var(--neutral)",
    s1w: "var(--s1-wash)", s2w: "var(--s2-wash)" };
  const epi = Object.fromEntries(D.epicentres.map((e) => [e.source, e]));
  const gmS = D.gm.stations;
  const gmBy = Object.fromEntries(gmS.map((s) => [s.station_place, s]));
  const H = D.headline, ET = D.gm.event_terms, SP = D.spectra, FE = D.felt, EX = D.exposure.by_scenario;
  const b16 = SP.buildings.find((b) => b.station === "High-rise 16th floor" && b.reference.startsWith("same"));

  // ================================================================== OVERVIEW
  const ge3 = (s) => s.III + s.IV + s["V+"];
  const tiles = [
    { lab: "Local magnitude (GSM-MCSN)", val: `ML ${D.ml.mean.toFixed(2)} <small>± ${D.ml.se.toFixed(2)}</small>`, ctx: `${D.ml.n} free-field stations · DMH 4.7, USGS mb 4.6, TMD 4.8` },
    { lab: "Epicentre spread", val: `${D.source_summary.max_pair_offset_km.toFixed(0)} km`, ctx: `4 solutions · GSM-MCSN ${epi["GSM-MCSN"].distance_from_DMH_km} km from DMH` },
    { lab: "Strongest free-field PGV", val: `${H.max_ground_pgv.toFixed(2)} <small>mm/s</small>`, ctx: `${H.max_ground_pgv_station}, ${gmBy[H.max_ground_pgv_station].distance_from_DMH_epicentre_km} km · MMI ${gmBy[H.max_ground_pgv_station].MMI_estimate_from_PGV}` },
    { lab: "Building amplification", val: `${H.amp_pgv_building_range[0]}–${H.amp_pgv_building_range[1]}×`, ctx: "PGV in 4 buildings vs. the Yangon free-field median" },
    { lab: "Felt on floor 4 and up", val: fmt.p(FE.upper_rate), ctx: `${FE.fisher.table_upper_vs_lower[0][0]}/${FE.fisher.table_upper_vs_lower[0][0] + FE.fisher.table_upper_vs_lower[0][1]} vs ${fmt.p(FE.lower_rate)} on G–3rd · p = ${FE.fisher.p_one_sided.toFixed(3)}` },
    { lab: "People in the MMI ≥ III zone", val: fmt.c(ge3(EX.DMH)), ctx: `expected felt ≈ ${fmt.c(EX.DMH.expected_ge_III)} · ${fmt.c(EX.DMH.IV)} at MMI IV` },
  ];
  $("tiles").innerHTML = tiles.map((t) => `<div class="tile"><div class="lab">${t.lab}</div><div class="val">${t.val}</div><div class="ctx">${t.ctx}</div></div>`).join("");

  const tt = D.travel_time, wad = D.wadati, near50 = D.seismicity.events.filter((e) => e.dist <= 50);
  const dex = D.nearest_faults.find((f) => f.slip === "Dextral");
  const seq = near50.filter((e) => e.mag >= 5 && e.year >= 2020).sort((a, b) => a.d_usgs - b.d_usgs)[0];
  const findings = [
    `<b>Location.</b> All four solutions fall within ${D.source_summary.max_pair_offset_km.toFixed(0)} km of each other, in the Maubin–Twante–Nyaungdon reach of the Ayeyarwady delta. That is ${dex ? dex.d_km.toFixed(0) : "~95"} km west of the dextral Sagaing fault system and not on any GEM-mapped active fault. The area is active, though: USGS lists ${near50.length} earlier M≥3.5 events within 50 km, including M${Math.max(...near50.map((e) => e.mag)).toFixed(1)} (1978). ${seq ? `The closest analogue is the ${seq.date} M${seq.mag} (part of an M4.1–5.1 sequence within 20 minutes). Its USGS epicentre is only ${seq.d_usgs} km from today's USGS epicentre, so the same delta source appears to be reactivating.` : ""}`,
    `<b>Timing and depth.</b> A Pg fit to the 14 near-regional P picks gives V<sub>p</sub> ≈ ${tt.pg.vp.toFixed(2)} km/s and an origin time of ${mmt(tt.pg.t0)} MMT, matching DMH (10:30:36). Depth is unconstrained: χ² changes by less than ${Math.max(...tt.depth_curve.map((d) => d.dchi2)).toFixed(1)} between 2 and 20 km. Regional P travels at an apparent ${tt.pn.v.toFixed(1)} km/s (Pn), and the Wadati diagram gives V<sub>p</sub>/V<sub>s</sub> = ${wad.vpvs.toFixed(2)} ± ${wad.vpvs_se.toFixed(2)}.`,
    `<b>Magnitude.</b> The free-field ML of ${D.ml.mean.toFixed(2)} ± ${D.ml.se.toFixed(2)} (n = ${D.ml.n}) agrees with DMH 4.7 and TMD 4.8. Building records would inflate ML by +${D.ml.building_bias.toFixed(2)}, so excluding them is essential.`,
    `<b>Weak shaking, depleted high frequencies.</b> Observed PGV is ${fmt.p(Math.exp(ET.PGV.event_term))} and PGA ${fmt.p(Math.exp(ET.PGA.event_term))} of the BSSA14/CY14 M4.6 median (event terms ${ET.PGV.event_term.toFixed(2)} and ${ET.PGA.event_term.toFixed(2)} ln units). The larger PGA deficit points to strong high-frequency attenuation in the delta sediments and/or a low stress drop. Free-field motion in Yangon reached only MMI II–III.`,
    `<b>Buildings resonate.</b> The 16th-floor/ground-floor spectral ratio of the same high-rise peaks at T = ${b16.T_peak_s.toFixed(2)} s (×${b16.ratio_peak.toFixed(0)}), i.e. ${(SP.T_per_storey_local).toFixed(3)} s per storey. The Kamaryut and Mingalartaungnyunt records peak at ≈0.75 s (mid-rise) and Sanchaung at ≈0.36 s (low-rise). Yangon's soft-sediment site period (≈0.7–1.4 s from H/V) overlaps the mid- and high-rise building periods.`,
    `<b>Felt reports match the instruments.</b> ${FE.felt_any} of ${FE.total} respondents felt the event. On floor 4 and up it was ${fmt.p(FE.upper_rate)}, against ${fmt.p(FE.lower_rate)} on the ground to 3rd floor (Fisher one-sided p = ${FE.fisher.p_one_sided.toFixed(3)}). That reproduces the instrumental contrast: free-field PGV is below the MMI III threshold (${D.gm.mmi3_pgv_mms} mm/s), while the building records reach it.`,
    `<b>Exposure.</b> The station-calibrated map puts ${fmt.c(ge3(EX.DMH))} people (WorldPop 2020) in the MMI ≥ III zone and ${fmt.c(EX.DMH.IV)} in the MMI IV zone around Maubin. Probabilistically, about ${fmt.c(EX.DMH.expected_ge_III)} would have experienced MMI ≥ III. No MMI V or higher is modelled, so damage is not expected. MIMU lists ${D.assets["Health facilities (MIMU)"].IV} health facilities, ${D.assets["Schools (MIMU)"].IV} schools and ${D.assets["Bridges (MIMU)"].IV} bridges in the MMI IV zone.`,
  ];
  $("findings").innerHTML = findings.map((f) => `<li>${f}</li>`).join("");

  // ================================================================== SOURCE
  {
    const map = baseMap("mapSource");
    const pts = [];
    // ellipse for GSM-MCSN trial (semi-axes 4 km N-S, 3 km E-W)
    const g = epi["GSM-MCSN"], ell = [];
    for (let a = 0; a <= 360; a += 6) {
      const t = (a * Math.PI) / 180;
      ell.push([g.latitude_N + (4 / 111.2) * Math.cos(t), g.longitude_E + (3 / (111.2 * Math.cos((g.latitude_N * Math.PI) / 180))) * Math.sin(t)]);
    }
    L.polygon(ell, { className: "ellipse", weight: 1 }).addTo(map);
    const offs = { DMH: [0, -10], USGS: [0, -10], TMD: [8, 0], "GSM-MCSN": [0, 12] };
    const dirs = { DMH: "top", USGS: "top", TMD: "right", "GSM-MCSN": "bottom" };
    for (const e of D.epicentres) {
      const ll = [e.latitude_N, e.longitude_E]; pts.push(ll);
      L.circleMarker(ll, { radius: e.source === "DMH" ? 8 : 6, className: e.source === "DMH" ? "mk-epi" : "mk-epi-off", weight: 2, fillOpacity: 1 })
        .bindTooltip(`<b>${e.source}</b> (${e.status})<br>${e.magnitude} ${e.mag_type} · ${e.origin_time_MMT} MMT<br>${e.latitude_N}°N ${e.longitude_E}°E · depth ${e.depth_note} km${e.note ? "<br>" + esc(e.note) : ""}`)
        .addTo(map);
      L.tooltip({ permanent: true, direction: dirs[e.source], offset: offs[e.source], className: "lab-tt" }).setLatLng(ll).setContent(e.source).addTo(map);
    }
    const seen = {};
    for (const s of gmS) {
      let ll = [s.lat, s.lon];
      const key = ll.join(); if (seen[key]) ll = [s.lat + 0.004 * seen[key], s.lon + 0.004 * seen[key]]; seen[key] = (seen[key] || 0) + 1;
      if (s.distance_from_DMH_epicentre_km < 100) pts.push(ll);
      L.circleMarker(ll, { radius: 6, className: s.kind === "ground" ? "mk-ground" : "mk-building", weight: 2, fillOpacity: 1 })
        .bindTooltip(`<b>${esc(s.station_place)}</b> <span class="mm">${esc(s.station_place_mm)}</span><br>${s.kind === "ground" ? "free-field" : "building response likely"} · ${esc(s.data_source)}<br>${s.distance_from_DMH_epicentre_km} km · PGV ${s.PGV_max_component_mm_s} mm/s · PGA ${s.PGA_max_component_mg} mg · MMI ${s.MMI_estimate_from_PGV}<br><i>${esc(s.coord_note)}</i>`)
        .addTo(map);
    }
    for (const s of D.phase_only_stations) {
      L.circleMarker([s.lat, s.lon], { radius: 5, className: "mk-phase", weight: 2, fillOpacity: 1 }).bindTooltip(`<b>${s.station}</b> (phase picks only)<br>${s.coord_note}`).addTo(map);
    }
    map.fitBounds(L.latLngBounds(pts).pad(0.08));
    legend("lgSrc", [{ label: "DMH official epicentre", color: C.ink }, { label: "Other solutions", color: C.ink, kind: "ring" },
      { label: "Free-field station", color: C.s1 }, { label: "Building-response station", color: C.s2 }, { label: "Phase-only station", color: C.ink2, kind: "ring" }]);

    table("tblEpi", [
      { k: "source", label: "Source" }, { k: "origin_time_MMT", label: "Time (MMT)" },
      { k: "magnitude", label: "Mag", num: true, f: (v, r) => `${v} ${r.mag_type}` },
      { k: "latitude_N", label: "Lat °N", num: true }, { k: "longitude_E", label: "Lon °E", num: true },
      { k: "depth_note", label: "Depth km", num: true }, { k: "offset_from_DMH_km_calc", label: "Offset km", num: true, f: (v) => fmt.n(v, 1) },
    ], D.epicentres);
    $("srcKv").innerHTML = [
      ["Pg origin time", `${mmt(tt.pg.t0)} MMT (V<sub>p</sub> ${tt.pg.vp} km/s, n = ${tt.pg.n})`],
      ["Wadati origin time", `${mmt(wad.t0)} ± ${wad.t0_se.toFixed(1)} s`],
      ["V<sub>p</sub>/V<sub>s</sub>", `${wad.vpvs.toFixed(2)} ± ${wad.vpvs_se.toFixed(2)} (5 stations)`],
      ["P residual RMS", `${tt.rms_res_P} s (GSM-MCSN trial solution)`],
      ["USGS solution", `${esc(D.usgs_event.place)} · ${D.usgs_event.nst} stations · gap ${D.usgs_event.gap}° · ${D.usgs_event.status}`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");

    // travel times
    $("ttNote").innerHTML = `Pg fit (≤120 km): V<sub>p</sub> ${tt.pg.vp} km/s, t<sub>0</sub> ${mmt(tt.pg.t0)}. Regional P: apparent ${tt.pn.v} km/s (2 stations). S: apparent ${tt.s_apparent.v} km/s.`;
    const dPg = Array.from({ length: 40 }, (_, i) => i * 4);
    const dPn = [120, 520];
    plot("chTT", {
      height: 270, x: { min: 0, max: 520, label: "Distance from trial epicentre (km)" }, y: { min: 30, max: 165, label: "Seconds after 10:30:00 MMT" },
      layers: [
        { type: "line", x: dPg, y: dPg.map((d) => tt.pg.t0 + Math.sqrt(d * d + tt.pg.h ** 2) / tt.pg.vp), color: C.s1 },
        { type: "line", x: dPn, y: dPn.map((d) => tt.pn.intercept + d / tt.pn.v), color: C.s1, opacity: 0.5 },
        { type: "line", x: [0, 520], y: [0, 520].map((d) => tt.s_apparent.intercept + d / tt.s_apparent.v), color: C.s3 },
        { type: "pts", data: tt.P.map((p) => ({ x: p.dist, y: p.t, ...p })), color: C.s1,
          tip: (d) => `<b>${esc(d.station)}</b> · P<br>${row("Distance", d.dist + " km")}${row("Arrival", mmt(d.t))}${row("Residual", fmt.s(d.res) + " s")}${row("Uncertainty", "±" + d.unc + " s")}` },
        { type: "pts", data: tt.S.map((p) => ({ x: p.dist, y: p.t, ...p })), color: C.s3, shape: "dia",
          tip: (d) => `<b>${esc(d.station)}</b> · S<br>${row("Distance", d.dist + " km")}${row("Arrival", mmt(d.t))}${row("Residual", fmt.s(d.res) + " s")}` },
      ],
    });
    legend("lgTT", [{ label: "P picks", color: C.s1 }, { label: "S picks", color: C.s3, kind: "dia" }, { label: "Pg / Pn fits", color: C.s1, kind: "line" }, { label: "S fit", color: C.s3, kind: "line" }]);
    table("tvTT", [{ k: "station", label: "Station" }, { k: "phase", label: "Phase" }, { k: "dist", label: "km", num: true }, { k: "t", label: "s after 10:30", num: true }, { k: "res", label: "Residual s", num: true }],
      [...tt.P.map((p) => ({ ...p, phase: "P" })), ...tt.S.map((p) => ({ ...p, phase: "S" }))], { sort: "dist", dir: 1 });

    // Wadati
    $("wadNote").innerHTML = `S−P against P arrival. The slope gives V<sub>p</sub>/V<sub>s</sub> − 1 and the x-intercept the origin time. Mixing direct and refracted phases biases t<sub>0</sub> early.`;
    plot("chWad", {
      height: 270, x: { min: 30, max: 110, label: "P arrival (s after 10:30:00 MMT)" }, y: { min: 0, max: 60, label: "S − P (s)" },
      layers: [
        { type: "line", x: [wad.t0, 110], y: [0, (wad.vpvs - 1) * (110 - wad.t0)], color: C.s1 },
        { type: "pts", data: wad.points.map((p, i) => ({ x: p.tp, y: p.sp, label: p.station, anchor: i >= 3 ? "end" : "start", dy: i >= 3 ? -6 : 3.5, ...p })), color: C.s1,
          tip: (d) => `<b>${esc(d.station)}</b><br>${row("Distance", d.dist + " km")}${row("P", mmt(d.tp))}${row("S − P", d.sp.toFixed(2) + " s")}` },
      ],
    });
    table("tvWad", [{ k: "station", label: "Station" }, { k: "dist", label: "km", num: true }, { k: "tp", label: "P (s)", num: true }, { k: "sp", label: "S−P (s)", num: true }], wad.points);

    // ML
    $("mlNote").innerHTML = `Free-field mean ${D.ml.mean} ± ${D.ml.sd} (SD). Building records average ${D.ml.building_mean} (+${D.ml.building_bias}). Distance trend ${fmt.s(D.ml.dist_slope_per_100km)} per 100 km (p = ${D.ml.dist_slope_p}), driven by Nay Pyi Taw.`;
    plot("chML", {
      height: 270, x: { min: 20, max: 400, log: true, label: "Distance (km, log)", ticks: [20, 50, 100, 200, 400] }, y: { min: 4.2, max: 5.6, label: "ML" },
      layers: [
        { type: "hline", v: D.ml.mean, label: `Free-field mean ${D.ml.mean}` },
        { type: "pts", data: D.ml.stations.map((s) => ({ x: s.dist, y: s.ML, color: s.used_in_mean === "yes" ? C.s1 : C.s2, shape: s.used_in_mean === "yes" ? "c" : "dia", ...s })),
          tip: (d) => `<b>${esc(d.station)}</b><br>${row("ML", d.ML)}${row("Distance", d.dist + " km")}${row("Used in mean", d.used_in_mean)}${d.note ? row("Note", esc(d.note)) : ""}` },
      ],
    });
    legend("lgML", [{ label: "Free-field (used)", color: C.s1 }, { label: "Building response (excluded)", color: C.s2, kind: "dia" }]);
    table("tvML", [{ k: "station", label: "Station" }, { k: "dist", label: "km", num: true }, { k: "ML", label: "ML", num: true }, { k: "used_in_mean", label: "Used" }], D.ml.stations, { sort: "dist", dir: 1 });
  }

  // ================================================================== GROUND MOTION
  {
    const cv = D.gm.curves;
    $("gmLede").innerHTML = `Horizontal geometric-mean PGV and PGA from ${gmS.filter((s) => s.PGV_horizontal_geomean_mm_s != null).length} records are compared with the equal-weight BSSA14/CY14 median for M4.6. A random-effects event term from ${ET.PGV.n} free-field stations is <b>${ET.PGV.event_term.toFixed(2)} ± ${ET.PGV.event_term_se.toFixed(2)}</b> (PGV) and <b>${ET.PGA.event_term.toFixed(2)} ± ${ET.PGA.event_term_se.toFixed(2)}</b> (PGA). Motions were about half (PGV) and a quarter (PGA) of what the models predict, equivalent to a GMPE magnitude of ${ET.PGV.implied_M.toFixed(1)} (PGV). The within-event scatter after correction is small (σ = ${ET.PGV.sd_resid.toFixed(2)}).`;
    let imt = "PGV", vs = "300";
    function draw() {
      const k = `${imt}_${vs}`, rr = cv.r, valid = rr.map((r) => r <= cv.rmax_valid);
      const cut = (a) => a.map((v, i) => (valid[i] ? v : null));
      const xs = rr.filter((r, i) => valid[i]);
      const field = imt === "PGV" ? "PGV_horizontal_geomean_mm_s" : "PGA_horizontal_geomean_mg";
      const unit = imt === "PGV" ? "mm/s" : "mg";
      const pts = gmS.filter((s) => s[field] != null).map((s) => ({ x: s.distance_from_DMH_epicentre_km, y: s[field], color: s.kind === "ground" ? C.s1 : C.s2, shape: s.kind === "ground" ? "c" : "dia", s }));
      $("chGM").innerHTML = ""; $("chGM").dataset.k = k;
      plot("chGM", {
        height: 320, x: { min: 20, max: 400, log: true, label: "Epicentral distance from DMH (km)", ticks: [20, 30, 50, 100, 200, 400] },
        y: { min: 0.01, max: 10, log: true, label: imt === "PGV" ? "PGV (mm/s)" : "PGA (mg)", mult: [1, 3] },
        layers: [
          { type: "band", x: xs, lo: cv[k + "_cal_lo"].filter((v, i) => valid[i]), hi: cv[k + "_cal_hi"].filter((v, i) => valid[i]), color: C.s1w },
          { type: "line", x: rr, y: cut(cv[k]), ref: true },
          { type: "line", x: rr, y: cut(cv[k + "_cal"]), color: C.s1 },
          { type: "pts", data: pts, tip: (d) => `<b>${esc(d.s.station_place)}</b> <span class="mm">${esc(d.s.station_place_mm)}</span><br>${row("Type", d.s.kind === "ground" ? "free-field" : "building response")}${row("Distance", d.x + " km")}${row(imt + " (geo-mean)", d.y + " " + unit)}${row("Residual (ln)", fmt.s(d.s[imt.toLowerCase() + "_resid_ln"]))}${row("Vs30 proxy", fmt.n(d.s.vs30_proxy) + " m/s")}${d.s.note ? row("Note", esc(d.s.note)) : ""}` },
        ],
      });
    }
    legend("lgGM", [{ label: "Free-field", color: C.s1 }, { label: "Building response", color: C.s2, kind: "dia" },
      { label: "BSSA14/CY14 M4.6 median", kind: "dash" }, { label: "Calibrated median ± φ", color: C.s1, kind: "line" }]);
    draw();
    document.querySelectorAll("#segIMT button").forEach((b) => b.addEventListener("click", () => { imt = b.dataset.v; document.querySelectorAll("#segIMT button").forEach((x) => x.classList.toggle("on", x === b)); draw(); }));
    document.querySelectorAll("#segVs button").forEach((b) => b.addEventListener("click", () => { vs = b.dataset.v; document.querySelectorAll("#segVs button").forEach((x) => x.classList.toggle("on", x === b)); draw(); }));

    // amplification bars (stations 50-60 km)
    const amp = gmS.filter((s) => s.distance_from_DMH_epicentre_km >= 50 && s.distance_from_DMH_epicentre_km <= 60 && s.amp_pgv_vs_ygn_ground != null)
      .sort((a, b) => b.amp_pgv_vs_ygn_ground - a.amp_pgv_vs_ygn_ground);
    $("ampNote").innerHTML = `Horizontal geo-mean PGV divided by the geometric mean of Yangon free-field stations at 50–60 km (${D.gm.ygn_ground_med_pgv} mm/s). Building records are ${H.amp_pgv_building_range[0]}–${H.amp_pgv_building_range[1]}× the free-field level and last longer (D5–95 ${D.durations.building_mean} s vs ${D.durations.ground_mean} s).`;
    hbars("chAmp", amp.map((s) => ({
      label: s.station_place, value: s.amp_pgv_vs_ygn_ground, color: s.kind === "ground" ? C.s1 : C.s2, endLabel: s.amp_pgv_vs_ygn_ground.toFixed(1) + "×",
      tip: `<b>${esc(s.station_place)}</b><br>${row("PGV geo-mean", s.PGV_horizontal_geomean_mm_s + " mm/s")}${row("Ratio", s.amp_pgv_vs_ygn_ground.toFixed(2) + "×")}${row("D5–95", s.duration_D5_95_horizontal_s + " s")}${row("Dominant f", (s.dominant_horizontal_freq_Hz || "–") + " Hz")}`,
    })), { labelW: 160, ref: 1, refLabel: "free-field median", aria: "PGV amplification by station" });
    legend("lgAmp", [{ label: "Free-field", color: C.s1, kind: "sq" }, { label: "Building response", color: C.s2, kind: "sq" }]);

    table("tblSta", [
      { k: "station_place", label: "Station", html: (v, r) => `${esc(v)} <span class="mm">${esc(r.station_place_mm)}</span>` },
      { k: "kind", label: "Type", html: (v) => `<span class="pill">${v === "ground" ? "free-field" : "building"}</span>` },
      { k: "data_source", label: "Source" },
      { k: "distance_from_DMH_epicentre_km", label: "Dist km", num: true },
      { k: "PGV_max_component_mm_s", label: "PGV max mm/s", num: true },
      { k: "PGA_max_component_mg", label: "PGA max mg", num: true },
      { k: "PGV_horizontal_geomean_mm_s", label: "PGV geo mm/s", num: true },
      { k: "MMI_estimate_from_PGV", label: "MMI", num: true },
      { k: "pgv_resid_ln", label: "PGV resid", num: true, f: (v) => fmt.s(v) },
      { k: "pga_resid_ln", label: "PGA resid", num: true, f: (v) => fmt.s(v) },
      { k: "duration_D5_95_horizontal_s", label: "D5–95 s", num: true },
      { k: "dominant_horizontal_freq_Hz", label: "f dom Hz", num: true },
      { k: "in_calib", label: "Calib.", f: (v) => (v ? "yes" : "") },
      { k: "note", label: "Note" },
    ], gmS, { sort: "distance_from_DMH_epicentre_km", dir: 1 });
  }

  // ================================================================== BUILDINGS & SITE
  {
    const T = SP.T;
    const B = ["High-rise 16th floor", "Kamaryut", "Mingalartaungnyunt", "Sanchaung"];
    const bInfo = Object.fromEntries(SP.buildings.filter((b) => b.reference === "Yangon ground mean").map((b) => [b.station, b]));
    $("bldLede").innerHTML = `Pseudo-spectral acceleration (5% damping) at 16 periods. The Yangon free-field reference is the geometric mean of ${SP.ref_stations.length} stations at 50–60 km (${SP.ref_stations.join(", ")}). It peaks at T ≈ ${SP.ref_peak_T} s. Dividing a building record by the free-field spectrum isolates the structure's own resonance.`;
    $("segBld").innerHTML = B.map((b, i) => `<button data-v="${esc(b)}" class="${i === 0 ? "on" : ""}">${esc(b)}</button>`).join("");
    const ratioKeys = Object.keys(SP.ratios);
    let sel = B[0];
    function draw() {
      const st = SP.stations[sel], is16 = sel === "High-rise 16th floor";
      const gf = SP.stations["High-rise ground floor"].H;
      const ymax = Math.ceil(Math.max(...st.H, ...SP.ref_hi) / 2) * 2 + 1;
      $("chSpec").innerHTML = "";
      plot("chSpec", {
        height: 300, x: { min: 0.1, max: 2, log: true, label: "Period T (s)", ticks: [0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2], grid: true },
        y: { min: 0, max: ymax, label: "PSA horizontal (mg)" },
        layers: [
          { type: "band", x: T, lo: SP.ref_lo, hi: SP.ref_hi, color: C.s1w },
          { type: "line", x: T, y: SP.ref_mean, color: C.s1 },
          ...(is16 ? [{ type: "line", x: T, y: gf, color: C.s3 }] : []),
          { type: "line", x: T, y: st.H, color: C.s2 },
          { type: "pts", data: T.map((t, i) => ({ x: t, y: st.H[i] })), color: C.s2, r: 3 },
        ],
        cross: { x: T, tip: (i) => `<b>T = ${T[i]} s</b>${row(esc(sel), st.H[i].toFixed(2) + " mg")}${is16 ? row("Same building, ground floor", gf[i].toFixed(2) + " mg") : ""}${row("Yangon free-field mean", SP.ref_mean[i].toFixed(2) + " mg")}${row("Ratio to free-field", (st.H[i] / SP.ref_mean[i]).toFixed(1) + "×")}` },
      });
      legend("lgSpec", [{ label: sel, color: C.s2, kind: "line" }, ...(is16 ? [{ label: "Same building, ground floor", color: C.s3, kind: "line" }] : []),
        { label: "Yangon free-field mean ± 1 SD", color: C.s1, kind: "line" }]);
      table("tvSpec", [{ k: "T", label: "T (s)", num: true }, { k: "b", label: sel + " (mg)", num: true }, { k: "g", label: "Free-field mean (mg)", num: true }, { k: "r", label: "Ratio", num: true }],
        T.map((t, i) => ({ T: t, b: st.H[i], g: SP.ref_mean[i], r: +(st.H[i] / SP.ref_mean[i]).toFixed(2) })), { sort: "T", dir: 1 });

      // ratio chart
      const kSel = `${sel} / Yangon ground mean`;
      const others = ratioKeys.filter((k) => k !== kSel && k.endsWith("Yangon ground mean"));
      const own = is16 ? SP.ratios["High-rise 16th floor / same building, ground floor"] : null;
      const info = is16 ? b16 : bInfo[sel];
      const rsel = SP.ratios[kSel];
      $("chRatio").innerHTML = "";
      plot("chRatio", {
        height: 300, x: { min: 0.1, max: 2, log: true, label: "Period T (s)", ticks: [0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2], grid: true },
        y: { min: 0, max: 14, label: "Spectral ratio" },
        layers: [
          ...others.map((k) => ({ type: "line", x: T, y: SP.ratios[k], color: C.neutral, width: 1.5, opacity: 0.7 })),
          { type: "hline", v: 1, label: "no amplification" },
          { type: "line", x: T, y: rsel, color: C.s2 },
          ...(own ? [{ type: "line", x: T, y: own, color: C.s3 }] : []),
          { type: "pts", data: [{ x: info.T_peak_s, y: info.ratio_peak, label: `T₀ ≈ ${info.T_peak_s.toFixed(2)} s · ×${info.ratio_peak.toFixed(1)}`, anchor: info.T_peak_s > 0.9 ? "end" : "start", dy: -8 }], color: own ? C.s3 : C.s2,
            tip: (d) => `<b>${esc(sel)}</b><br>${row("Peak period", info.T_peak_s.toFixed(2) + " s")}${row("Frequency", info.f_peak_Hz.toFixed(2) + " Hz")}${row("Peak ratio", "×" + info.ratio_peak.toFixed(1))}${row("Reference", info.reference)}` },
        ],
        cross: { x: T, tip: (i) => `<b>T = ${T[i]} s</b>${row("vs free-field mean", rsel[i].toFixed(2) + "×")}${own ? row("vs own ground floor", own[i].toFixed(2) + "×") : ""}` },
      });
      legend("lgRatio", [{ label: `${sel} / free-field mean`, color: C.s2, kind: "line" }, ...(own ? [{ label: "16th floor / own ground floor", color: C.s3, kind: "line" }] : []),
        { label: "Other buildings", color: C.neutral, kind: "line" }]);
      $("ratioNote").innerHTML = is16
        ? `The cleanest estimate: 16th floor ÷ ground floor of the same building. N-S peak ${b16.comp_peaks["N-S"].T} s (×${b16.comp_peaks["N-S"].ratio}), E-W ${b16.comp_peaks["E-W"].T} s (×${b16.comp_peaks["E-W"].ratio}).`
        : `No paired ground record exists for this building, so the reference is the Yangon free-field mean. The peak marks the likely fundamental mode.`;
    }
    draw();
    document.querySelectorAll("#segBld button").forEach((b) => b.addEventListener("click", () => { sel = b.dataset.v; document.querySelectorAll("#segBld button").forEach((x) => x.classList.toggle("on", x === b)); draw(); }));

    table("tblBld", [
      { k: "station", label: "Record" }, { k: "reference", label: "Reference" },
      { k: "T_peak_s", label: "T₀ (s)", num: true, f: (v) => v.toFixed(2) }, { k: "f_peak_Hz", label: "f₀ (Hz)", num: true, f: (v) => v.toFixed(2) },
      { k: "ratio_peak", label: "Peak ×", num: true, f: (v) => v.toFixed(1) },
      { k: "storeys_rule_0p1N", label: "N (0.1N)", num: true, f: (v) => Math.round(v) },
      { k: "storeys_local_ratio", label: "N (local)", num: true, f: (v) => Math.round(v) },
      { k: "storeys_asce7_rcmrf", label: "N (ASCE 7)", num: true, f: (v) => Math.round(v) },
    ], SP.buildings);
    const bd = SP.bands.find((b) => b.band === "8-15 storeys");
    $("bandNote").innerHTML = `Local rule: T₀ = ${SP.T_per_storey_local} s per storey, calibrated on the 16-storey record. That is stiffer than the generic 0.1 s/storey. In the 8–15-storey period band (0.75–1.5 s) the 16th floor averaged ${bd.hr16_mean_mg} mg against ${bd.ground_mean_mg} mg on the free field (×${(bd.hr16_mean_mg / bd.ground_mean_mg).toFixed(1)}). Vertical building records peak near ${SP.vertical_peaks["Kamaryut"]} s (floor-slab response).`;

    // H/V dot plot
    const hv = SP.hvsr.filter((h) => h.dist < 200);
    const names = hv.map((h) => h.station);
    plot("chHV", {
      height: 40 + hv.length * 26, margin: { l: 150, r: 18, t: 8, b: 40 },
      x: { min: 0.2, max: 3, log: true, label: "Period (s)", ticks: [0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3], grid: true },
      y: { min: -0.7, max: hv.length - 0.3, ticks: names.map((_, i) => i), fmt: (i) => names[i] || "" },
      layers: [
        { type: "pts", data: hv.map((h, i) => ({ x: h.T_hv_peak, y: i, h })), color: C.s1,
          tip: (d) => `<b>${esc(d.h.station)}</b><br>${row("H/V peak period", d.h.T_hv_peak.toFixed(2) + " s")}${row("H/V amplitude", d.h.hv_peak.toFixed(1))}${row("Vs30 proxy", fmt.n(d.h.vs30_proxy) + " m/s")}` },
        { type: "pts", data: hv.filter((h) => h.T_dominant_from_freq).map((h) => ({ x: h.T_dominant_from_freq, y: hv.indexOf(h), h })), color: C.s3, shape: "dia",
          tip: (d) => `<b>${esc(d.h.station)}</b><br>${row("Dominant horizontal period", d.h.T_dominant_from_freq.toFixed(2) + " s")}${row("Frequency", (1 / d.h.T_dominant_from_freq).toFixed(2) + " Hz")}` },
      ],
    });
    legend("lgHV", [{ label: "H/V peak (PSA ratio)", color: C.s1 }, { label: "1 / dominant horizontal frequency", color: C.s3, kind: "dia" }]);
    table("tvHV", [{ k: "station", label: "Station" }, { k: "T_hv_peak", label: "H/V T (s)", num: true }, { k: "hv_peak", label: "H/V amp", num: true },
      { k: "T_dominant_from_freq", label: "1/f dom (s)", num: true, f: (v) => (v ? v.toFixed(2) : "–") }, { k: "vs30_proxy", label: "Vs30 proxy", num: true, f: (v) => fmt.n(v) }], SP.hvsr);
  }

  // ================================================================== FELT
  {
    const bf = FE.by_floor;
    $("feltLede").innerHTML = `${FE.total} reports collected by GSM-MCSN, ${FE.felt_any} felt (felt or weakly felt). The reports cluster in Yangon townships 45–65 km from the epicentre, plus 3 from Maubin near the epicentre, all of which felt clear shaking.`;
    $("floorNote").innerHTML = `Floors 4 and up: ${FE.fisher.table_upper_vs_lower[0][0]} of ${FE.fisher.table_upper_vs_lower[0][0] + FE.fisher.table_upper_vs_lower[0][1]} felt. Ground to 3rd: ${FE.fisher.table_upper_vs_lower[1][0]} of ${FE.fisher.table_upper_vs_lower[1][0] + FE.fisher.table_upper_vs_lower[1][1]}. Odds ratio ${FE.fisher.odds_ratio}, Fisher one-sided p = ${FE.fisher.p_one_sided}, Mann-Whitney p = ${FE.mannwhitney_p} on the 0/1/2 score.`;
    const segC = { felt: "var(--b-felt)", weak: "var(--b-weak)", not: "var(--b-not)" };
    hbars("chFloor", bf.map((g) => ({
      label: `${g.group} (n=${g.n})`, value: 1, endLabel: fmt.p(g.rate) + " felt",
      segments: [{ v: g.felt, color: segC.felt, name: "Felt" }, { v: g.weak, color: segC.weak, name: "Weakly felt" }, { v: g.not, color: segC.not, name: "Not felt" }],
      tip: (s) => `<b>${g.group}</b> · ${s.name}<br>${row("Reports", s.v + " of " + g.n)}${row("Felt (any)", fmt.p(g.rate) + ` (95% CI ${fmt.p(g.lo95)}–${fmt.p(g.hi95)})`)}`,
    })), { labelW: 130, rightW: 74, max: 1, barH: 22, tickFmt: () => "", aria: "Felt share by floor group" });
    legend("lgFloor", [{ label: "Felt", color: segC.felt, kind: "sq" }, { label: "Weakly felt", color: segC.weak, kind: "sq" }, { label: "Not felt", color: segC.not, kind: "sq" }]);
    const yg = gmS.filter((s) => s.kind === "ground" && s.distance_from_DMH_epicentre_km >= 50 && s.distance_from_DMH_epicentre_km <= 60);
    const bl = gmS.filter((s) => s.kind === "building");
    const rng = (a, k) => `${Math.min(...a.map((s) => s[k])).toFixed(1)}–${Math.max(...a.map((s) => s[k])).toFixed(1)}`;
    $("feltVsInst").innerHTML = `<b>Instrumental check.</b> Yangon free-field PGV was ${rng(yg, "PGV_max_component_mm_s")} mm/s (MMI ${rng(yg, "MMI_estimate_from_PGV")}), below the MMI III threshold of ${D.gm.mmi3_pgv_mms} mm/s. Building records reached ${rng(bl, "PGV_max_component_mm_s")} mm/s (MMI ${rng(bl, "MMI_estimate_from_PGV")}). That is why people on upper floors felt it and most people near the ground did not.`;

    const map = baseMap("mapFelt");
    const ramp = ["var(--o1)", "var(--o2)", "var(--o3)", "var(--o4)", "var(--o5)", "var(--o6)"];
    const ORANGE = ["#fde0cf", "#fbc2a2", "#f8a374", "#f47230", "#d95a1c", "#b04612"];
    const fc = D.townships.features.filter((f) => f.properties.n_reports > 0);
    const layer = L.geoJSON({ type: "FeatureCollection", features: fc }, {
      style: (f) => {
        const p = f.properties, sh = p.felt_any / p.n_reports;
        return { color: "#666", weight: 0.8, fillColor: ORANGE[Math.min(5, Math.round(sh * 5))], fillOpacity: 0.8 };
      },
      onEachFeature: (f, l) => {
        const p = f.properties;
        l.bindTooltip(`<b>${esc(p.TS)}</b> <span class="mm">${esc(p.TS_MMR)}</span><br>${p.felt_any} of ${p.n_reports} felt · mean score ${(p.mean_score || 0).toFixed(2)}<br>Modelled free-field MMI ${p.mmi_pw.toFixed(1)} · ${p.repi_min.toFixed(0)} km from DMH epicentre`, { sticky: true });
      },
    }).addTo(map);
    L.geoJSON({ type: "FeatureCollection", features: D.townships.features.filter((f) => !f.properties.n_reports) }, { style: { className: "ts-line", weight: 0.5 }, interactive: false }).addTo(map);
    layer.bringToFront();
    for (const f of fc) {
      const c = L.geoJSON(f).getBounds().getCenter();
      L.tooltip({ permanent: true, direction: "center", className: "lab-tt" }).setLatLng(c).setContent(String(f.properties.n_reports)).addTo(map);
    }
    map.fitBounds(layer.getBounds().pad(0.05));
    legend("lgFeltMap", [0, 0.2, 0.4, 0.6, 0.8, 1].map((v, i) => ({ label: fmt.p(v), color: ORANGE[i], kind: "sq" })));
    void ramp;

    table("tblFelt", [{ k: "no", label: "#", num: true }, { k: "township", label: "Township" }, { k: "floor_group", label: "Floor group" }, { k: "floor", label: "Floor" },
      { k: "felt", label: "Felt?" }, { k: "note", label: "Observation" }], FE.reports, { sort: "no", dir: 1 });
  }

  // ================================================================== EXPOSURE
  {
    const G = D.grid;
    $("expLede").innerHTML = `The calibrated ground-motion model is evaluated on a 30″ (~0.9 km) grid with slope-proxy Vs30, converted to MMI, and intersected with WorldPop 2020 population and MIMU layers. Switch the epicentre to see the location sensitivity. The event term is re-fitted for each epicentre. Station check: modelled MMI at Twante is ${gmBy.Twante.mmi_model != null ? gmBy.Twante.mmi_model.toFixed(2) : "–"}, against ${gmBy.Twante.mmi_pgv_max.toFixed(2)} observed.`;
    const map = baseMap("mapExp");
    map.fitBounds(G.bounds);
    let scen = "DMH";
    const overlay = L.imageOverlay(G.mmi_png[scen], G.bounds, { opacity: 0.85, interactive: false }).addTo(map);
    let contour = null, epiMk = null;
    const ts = L.geoJSON(D.townships, {
      style: { className: "ts-line", weight: 0.7 },
      onEachFeature: (f, l) => {
        const p = f.properties;
        l.bindTooltip(() => {
          const m = scen === "DMH" ? p.mmi_pw : scen === "USGS" ? p.mmi_pw_usgs : p.mmi_pw_gsm;
          return `<b>${esc(p.TS)}</b> <span class="mm">${esc(p.TS_MMR)}</span> · ${esc(p.ST)}<br>${row("Population (in box)", fmt.c(p.pop))}${row("Pop-weighted MMI", m.toFixed(2) + " (" + roman(m) + ")")}${row("Max MMI (DMH)", p.mmi_max.toFixed(2))}${row("Pop. in MMI ≥ III (DMH)", fmt.c(p.pop_ge_III))}${row("Schools / health fac.", p.n_schools + " / " + p.n_health)}${p.n_reports ? row("Felt reports", p.felt_any + " of " + p.n_reports + " felt") : ""}`;
        }, { sticky: true });
      },
    }).addTo(map);
    const lyH = L.layerGroup(D.health.map((h) => L.circleMarker([h.lat, h.lon], { radius: 4, className: "mk-health", weight: 1.5, fillOpacity: 1 })
      .bindTooltip(`<b>${esc(h.name)}</b><br>${esc(h.level || "")}${h.beds ? " · " + esc(h.beds) + " beds" : ""} · ${esc(h.ts)}<br>MMI ${h.mmi.toFixed(2)} (DMH) / ${h.mmi_gsm.toFixed(2)} (GSM) · ${h.repi} km`))).addTo(map);
    const lyB = L.layerGroup(D.bridges.map((b) => L.circleMarker([b.lat, b.lon], { radius: 3.5, className: "mk-bridge", weight: 1.5, fillOpacity: 1 })
      .bindTooltip(`<b>${esc(b.name)}</b> (bridge)<br>${b.length_ft ? b.length_ft + " ft · " : ""}${b.year ? "built " + b.year + " · " : ""}${esc(b.ts)}<br>MMI ${b.mmi.toFixed(2)} · ${b.repi} km`)));
    const lyT = L.layerGroup(D.towns.filter((t) => t.level !== "Other Town").map((t) => {
      const mk = L.circleMarker([t.lat, t.lon], { radius: 3.5, className: "mk-town", weight: 1.5, fillOpacity: 1 }).bindTooltip(`<b>${esc(t.name)}</b> <span class="mm">${esc(t.mm)}</span><br>${esc(t.level)} · MMI ${t.mmi.toFixed(2)} · ${t.repi} km`);
      return t.level === "Main Town" ? mk : L.layerGroup([mk, L.tooltip({ permanent: true, direction: "right", offset: [5, 0], className: "lab-tt" }).setLatLng([t.lat, t.lon]).setContent(t.name)]);
    })).addTo(map);
    const lyS = L.layerGroup(gmS.filter((s) => s.mmi_model != null).map((s) => L.circleMarker([s.lat, s.lon], { radius: 5, className: s.kind === "ground" ? "mk-ground" : "mk-building", weight: 2, fillOpacity: 1 })
      .bindTooltip(`<b>${esc(s.station_place)}</b><br>Observed MMI ${s.mmi_pgv_max.toFixed(2)} · model ${s.mmi_model.toFixed(2)}${s.kind !== "ground" ? "<br>(building record, not used in calibration)" : ""}`))).addTo(map);
    function setScen(sv) {
      scen = sv; overlay.setUrl(G.mmi_png[sv]);
      if (contour) map.removeLayer(contour);
      contour = L.geoJSON(G.contours[sv], {
        style: (f) => ({ className: "mmi-contour", weight: f.properties.level % 1 === 0 ? 1.6 : 0.8, dashArray: f.properties.level % 1 === 0 ? null : "3 3" }),
        onEachFeature: (f, l) => l.bindTooltip(`MMI ${f.properties.level.toFixed(1)}`, { sticky: true }),
      }).addTo(map);
      if (epiMk) map.removeLayer(epiMk);
      const e = epi[sv];
      epiMk = L.circleMarker([e.latitude_N, e.longitude_E], { radius: 7, className: "mk-epi", weight: 2, fillOpacity: 1 }).bindTooltip(`${sv} epicentre`).addTo(map);
      const s = EX[sv];
      popChart.update(D.exposure.bins.map((b, i) => ({
        label: b, sub: ["<1.5", "1.5–2.5", "2.5–3.5", "3.5–4.5", "≥4.5"][i], value: s[b], color: G.ramp[[0, 3, 7, 11, 12][i]],
        tip: `<b>MMI ${b}</b> (${sv} epicentre)${row("Population", fmt.n(s[b]))}${row("Share of box", fmt.p(s[b] / D.exposure.total_pop, 1))}`,
      })));
      $("popNote").innerHTML = `${sv} epicentre, event term ${s.event_term.toFixed(2)}. Box population ${fmt.c(D.exposure.total_pop)}. Expected people at MMI ≥ III, allowing for φ = ${ET.PGV.phi.toFixed(2)} scatter: <b>${fmt.c(s.expected_ge_III)}</b>. Within 25 km: ${fmt.c(s.pop_within_25km)}. Max modelled MMI ${s.max_mmi.toFixed(1)}.`;
    }
    const popChart = columns("chPop", [], { height: 220, aria: "Population by MMI bin" });
    setScen("DMH");
    ts.bringToFront();
    document.querySelectorAll("#segScen button").forEach((b) => b.addEventListener("click", () => { document.querySelectorAll("#segScen button").forEach((x) => x.classList.toggle("on", x === b)); setScen(b.dataset.v); }));
    const tog = (id, ly) => $(id).addEventListener("change", (ev) => (ev.target.checked ? ly.addTo(map) : map.removeLayer(ly)));
    tog("lyHealth", lyH); tog("lyBridge", lyB); tog("lyTown", lyT); tog("lySta", lyS);
    map.fitBounds(G.bounds);

    // MMI legend
    const pos = (m) => ((m - G.mmi_lo) / (G.mmi_hi - G.mmi_lo)) * 100;
    $("mmiLegend").innerHTML = `<span>MMI</span><div><div class="bar" style="background:linear-gradient(90deg,${G.ramp.join(",")})"></div><div class="ticks">${[[1.5, "1.5"], [2, "II"], [2.5, "2.5"], [3, "III"], [3.5, "3.5"], [4, "IV"]].map(([v, t]) => `<span style="left:${pos(v)}%">${t}</span>`).join("")}</div></div>`;
    legend("lgExpMap", [{ label: "Health facility", color: C.s3 }, { label: "Bridge", color: C.ink }, { label: "Town", color: C.ink, kind: "ring" }, { label: "MMI contour", kind: "dash" }]);

    const A = D.assets;
    table("tblAssets", [{ k: "name", label: "MIMU layer" }, { k: "n", label: "In box", num: true }, { k: "II", label: "MMI II", num: true, f: (v) => fmt.n(v) },
      { k: "III", label: "MMI III", num: true, f: (v) => fmt.n(v) }, { k: "IV", label: "MMI IV", num: true, f: (v) => fmt.n(v) }, { k: "ge_III_gsm", label: "≥ III (GSM epi.)", num: true, f: (v) => fmt.n(v) }],
    Object.entries(A).map(([k, v]) => ({ name: k, ...v })));

    const tsRows = D.townships.features.map((f) => f.properties).filter((p) => p.pop_ge_III > 0);
    table("tblTs", [
      { k: "TS", label: "Township", html: (v, r) => `${esc(v)} <span class="mm">${esc(r.TS_MMR)}</span>` }, { k: "ST", label: "State/Region" },
      { k: "pop", label: "Population", num: true, f: (v) => fmt.c(v) }, { k: "mmi_pw", label: "MMI (pop-wt)", num: true, f: (v) => v.toFixed(2) },
      { k: "mmi_max", label: "MMI max", num: true, f: (v) => v.toFixed(2) }, { k: "pop_ge_III", label: "Pop ≥ III", num: true, f: (v) => fmt.c(v) },
      { k: "expected_ge_III", label: "Expected ≥ III", num: true, f: (v) => fmt.c(v) }, { k: "repi_min", label: "Nearest km", num: true, f: (v) => v.toFixed(0) },
      { k: "n_schools", label: "Schools", num: true }, { k: "n_health", label: "Health", num: true }, { k: "n_reports", label: "Reports", num: true, f: (v, r) => (v ? `${r.felt_any}/${v}` : "") },
    ], tsRows, { sort: "pop_ge_III", dir: -1 });
    const fac = [...D.health.map((h) => ({ kind: "Health", name: h.name, detail: `${h.level || ""}${h.beds ? ", " + h.beds + " beds" : ""}`, ts: h.ts, repi: h.repi, mmi: h.mmi, mmi_gsm: h.mmi_gsm })),
      ...D.bridges.map((b) => ({ kind: "Bridge", name: b.name, detail: `${b.length_ft ? b.length_ft + " ft" : ""}${b.year ? ", " + b.year : ""}`, ts: b.ts, repi: b.repi, mmi: b.mmi, mmi_gsm: b.mmi_gsm }))]
      .sort((a, b) => b.mmi - a.mmi).slice(0, 60);
    table("tblFac", [{ k: "kind", label: "Type" }, { k: "name", label: "Name" }, { k: "detail", label: "Detail" }, { k: "ts", label: "Township" },
      { k: "repi", label: "km", num: true }, { k: "mmi", label: "MMI DMH", num: true, f: (v) => v.toFixed(2) }, { k: "mmi_gsm", label: "MMI GSM", num: true, f: (v) => v.toFixed(2) }], fac, { sort: "mmi", dir: -1 });
  }

  // ================================================================== CONTEXT
  {
    const S = D.seismicity;
    $("ctxLede").innerHTML = `USGS ComCat lists ${S.n_300km} M≥3.5 events within 300 km since 1900, ${S.n_100km_M4_since1973} of them M≥4 within 100 km since 1973. The largest nearby events are the 1930 Bago (M7.4) and Pyu (M7.5) earthquakes on the Sagaing fault, 130–170 km to the NE. The epicentral area itself has a cluster of moderate shocks (M4–5.7) with no mapped active fault.`;
    const map = baseMap("mapCtx");
    L.geoJSON(D.adm1, { style: { className: "adm1", weight: 0.8 }, interactive: false }).addTo(map);
    const cls = (s) => (s && s.startsWith("Dextral") ? "Dextral" : s && s.startsWith("Reverse") ? "Reverse" : "Other");
    L.geoJSON(D.faults, { style: (f) => ({ className: "fault-" + cls(f.properties.slip), weight: 2 }), onEachFeature: (f, l) => l.bindTooltip(`${esc(f.properties.slip || "unknown")} fault · ${esc(f.properties.name)} (${esc(f.properties.catalog_name)})`, { sticky: true }) }).addTo(map);
    const rad = (m) => 2 + 1.6 * Math.max(m - 3.5, 0) ** 1.5;
    for (const e of S.events.slice().sort((a, b) => b.mag - a.mag)) {
      L.circleMarker([e.lat, e.lon], { radius: rad(e.mag), className: e.dist <= 50 ? "quake-near" : "quake", weight: 1, fillOpacity: 1 })
        .bindTooltip(`<b>M${e.mag}</b> · ${e.year}<br>${esc(e.place)}<br>depth ${e.depth ?? "–"} km · ${e.dist} km from DMH epicentre`).addTo(map);
      if (e.mag >= 7) L.tooltip({ permanent: true, direction: "right", offset: [rad(e.mag), 0], className: "lab-tt" }).setLatLng([e.lat, e.lon]).setContent(`M${e.mag} ${e.year}`).addTo(map);
    }
    const ev = epi.DMH;
    L.circleMarker([ev.latitude_N, ev.longitude_E], { radius: 9, className: "mk-epi", weight: 3, fillOpacity: 1 }).bindTooltip("19 Dec 2026 M4.7 (DMH)").addTo(map);
    L.tooltip({ permanent: true, direction: "left", offset: [-10, 0], className: "lab-tt" }).setLatLng([ev.latitude_N, ev.longitude_E]).setContent("19 Dec 2026").addTo(map);
    for (const t of D.towns_wide.filter((t) => ["Union Capital", "State/Region Capital"].includes(t.level))) {
      L.circleMarker([t.lat, t.lon], { radius: 3, className: "mk-town", weight: 1.5, fillOpacity: 1 }).bindTooltip(t.name).addTo(map);
    }
    map.setView([17.3, 96.0], 7);
    legend("lgCtx", [{ label: "Dextral fault", color: C.s1, kind: "line" }, { label: "Reverse fault", color: C.s2, kind: "line" }, { label: "Other fault", color: C.s3, kind: "line" },
      { label: "Earthquake (size ∝ M)", color: C.ink2 }, { label: "Within 50 km", color: C.ink }]);
    table("tblNear", [{ k: "date", label: "Date" }, { k: "mag", label: "M", num: true }, { k: "dist", label: "km", num: true }, { k: "depth", label: "Depth", num: true }, { k: "place", label: "USGS place" }],
      S.events.filter((e) => e.dist <= 50), { sort: "date", dir: -1 });
    table("tblBig", [{ k: "date", label: "Date" }, { k: "mag", label: "M", num: true }, { k: "dist", label: "km", num: true }, { k: "place", label: "USGS place" }], S.largest_300km, { sort: "mag", dir: -1 });
    table("tblFault", [{ k: "name", label: "GEM id" }, { k: "slip", label: "Slip" }, { k: "d_km", label: "km", num: true }, { k: "bearing", label: "Bearing °", num: true }], D.nearest_faults, { sort: "d_km", dir: 1 });
  }

  // ================================================================== METHODS
  $("methodsCard").innerHTML = `<h3>Methods</h3><ul class="tight">
    <li><b>Travel times:</b> weighted grid search for Pg (≤120 km): t = t₀ + √(Δ² + h²)/V<sub>p</sub>, h 2–20 km. Linear fits for regional P and S. Weighted Wadati regression of S−P on P (5 stations).</li>
    <li><b>Ground-motion model:</b> equal-weight BSSA14 + CY14 median curves (M4.6, depth 10 km, point source, R<sub>jb</sub> ≈ R<sub>epi</sub>) from the reference repo's OpenQuake run, interpolated in ln R and ln Vs30 (180/300/760 m/s). Random-effects event term η = τ²Σr / (φ² + nτ²) on 8 free-field stations with two horizontals within 200 km (Mingaladon RS3D dropped as a duplicate site; building records excluded).</li>
    <li><b>Intensity:</b> Worden et al. (2012) PGV→MMI, without magnitude or distance terms. P(MMI ≥ III) uses φ on ln PGV.</li>
    <li><b>Spectra:</b> horizontal geometric mean of 5% PSA. Building periods from spectral-ratio peaks, refined with a parabolic fit in log T. Site periods from the H/V ratio of PSA, a proxy only, not a microtremor HVSR.</li>
    <li><b>Felt reports:</b> felt = "felt" or "weakly felt". Upper (4th+, high-rise) vs lower (G–3rd) floors compared with a one-sided Fisher exact test. Townships matched to MIMU adm3 (Hlaingtharya → Hlaingtharya (East)).</li>
    <li><b>Exposure:</b> 30″ grid (WorldPop 2020 population, SRTM-slope Vs30), MIMU adm3 zonal statistics, and point sampling of MIMU facilities.</li></ul>
    <h3 style="margin-top:10px">Caveats</h3><ul class="tight">
    <li>Station coordinates are approximate (public Raspberry Shake coordinates rounded to ~1 km, or town/township centroids). All distances in the analysis are the GSM-MCSN published values.</li>
    <li>Slope-based Vs30 is a weak proxy in a flat delta. The H/V results show a deep soft-sediment resonance that Vs30 does not capture, so local amplification at 0.7–1.4 s is likely under-represented in the map.</li>
    <li>The GMPE-equivalent magnitude (${ET.PGV.implied_M.toFixed(1)}) reflects regional attenuation and source spectrum. It is not a magnitude estimate.</li>
    <li>Felt reports are a self-selected sample (n = 44) and 20 do not state a floor.</li>
    <li>Building storey estimates come from generic period formulas. They indicate scale, not a structural assessment.</li></ul>`;
  $("dataCard").innerHTML = `<h3>Data sources</h3><ul class="tight">
    <li><b>GSM-MCSN release, 19 Dec 2026</b> (this repo): epicentres, ground motion, components, 5% PSA, phase arrivals, local magnitude, felt reports, felt by floor.</li>
    <li><b>MIMU GIS</b> (<a href="https://geonode.themimu.info" target="_blank" rel="noopener">geonode.themimu.info</a>, WFS): state/region and township boundaries (v9.4), towns (pplp1), health facilities 2020, schools (Lower Myanmar 2019), bridges.</li>
    <li><b>USGS ComCat</b>: us7000u789 and the M≥3.5 catalogue (1900–2026, 600 km).</li>
    <li><b>GEM Global Active Faults</b> (harmonized; EOS SE Asia faults in this region).</li>
    <li><b>Reference repo</b> <a href="https://github.com/geonet-myanmar/maubin-earthquake-dashboard" target="_blank" rel="noopener">geonet-myanmar/maubin-earthquake-dashboard</a>: WorldPop 2020 + SRTM-slope Vs30 grid (Earth Engine), BSSA14/CY14 curves and τ/φ (OpenQuake), Raspberry Shake station coordinates.</li>
    <li>Basemap: Esri World Gray Canvas (© Esri, HERE, Garmin, © OpenStreetMap contributors).</li></ul>
    <h3 style="margin-top:10px">Reproduce</h3>
    <p class="note" style="margin:0">python scripts/01_fetch_data.py → python scripts/02_analysis.py → open dashboard/index.html. Result tables are in data/processed/.</p>`;
  $("foot").innerHTML = `Generated ${D.meta.generated} · Analysis of GSM-MCSN trial data. Not an official DMH product. Intensities are modelled estimates.`;
})();
