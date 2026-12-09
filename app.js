/*
 * Application script. Everything is inside a block { ... } so that no variable
 * leaks into the global scope (window). Main parts, in order:
 *   1. constants and state (what the user has done)
 *   2. persistence (localStorage)
 *   3. MAP: SVG drawing of the sectors and of the zoomed sector tree
 *   4. selection and concept card
 *   5. STATUS, QUEST and SYSTEM views
 *   6. search, events (clicks, keyboard)
 *   7. routing with the URL #hash
 */
{
  /* ---------- 1. constants and state ---------- */
  // Data comes from data.js (window.LP), loaded just before this script in index.html.
  const L = window.LP,
    B = L.branches,
    BI = {};
  B.forEach((b) => (BI[b.id] = b));
  // The 4 states of a concept, and their rank (used to compare states).
  const ST = [
    ["none", "À EXPLORER"],
    ["prog", "EN COURS"],
    ["acq", "ACQUIS"],
    ["mas", "MAÎTRISÉ"],
  ];
  const STN = Object.fromEntries(ST),
    RK = { none: 0, prog: 1, acq: 2, mas: 3 };
  const PR = { 1: "CORE", 2: "IMPORTANT", 3: "BONUS" },
    STEP = { 1: "COMPRENDRE", 2: "PRATIQUER", 3: "APPROFONDIR" },
    TAG = { std: "STANDARD", use: "UTILE", niche: "NICHE" };
  const LS = "lp-state-v1", // localStorage key
    REVIEW_DAYS = 45;
  const REPO = "https://github.com/exiasunn/learning-path-cyber";
  // Escape text before inserting it into HTML (prevents XSS from user notes or imports).
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  const $ = (s) => document.querySelector(s);
  const today = () => new Date().toISOString().slice(0, 10);
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Empty user state. "states" maps a node id to none / prog / acq / mas.
  const blank = () => ({
    v: 1,
    states: Object.assign({}, L.init),
    obj: {},
    res: {},
    notes: {},
    proof: {},
    at: {},
    custom: [],
    updated: 0,
  });
  /* ---------- input validation ----------
   * An imported JSON (or a modified localStorage) is untrusted input.
   * cleanState() rebuilds a fresh state and copies only the values we expect,
   * with the right type. Anything else is dropped. This prevents HTML injection
   * through values that are later inserted into the page (e.g. a state or a priority).
   */
  const ID_RE = /^[a-z0-9-]{1,40}$/; // node ids: "f-cia", "c-lx3k9a"…
  const CUSTOM_ID_RE = /^c-[a-z0-9]{1,20}$/; // ids of concepts added by the user
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const HTTP_RE = /^https?:\/\//; // only http(s) links: blocks "javascript:" URLs

  function isObj(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }
  function str(x, max) {
    if (typeof x !== "string") return "";
    return x.slice(0, max || 2000);
  }
  function strList(x) {
    if (!Array.isArray(x)) return [];
    return x.filter((s) => typeof s === "string").map((s) => str(s, 500));
  }
  function boolList(x) {
    if (!Array.isArray(x)) return [];
    return x.map((v) => v === true);
  }
  // Copy a map { nodeId: value } keeping only valid ids and values that pass "check".
  function cleanMap(x, check) {
    const out = {};
    if (!isObj(x)) return out;
    for (const id of Object.keys(x)) {
      if (!ID_RE.test(id)) continue; // also rejects "__proto__"
      const v = check(x[id]);
      if (v !== undefined) out[id] = v;
    }
    return out;
  }
  function cleanNode(n) {
    if (!isObj(n)) return null;
    if (!CUSTOM_ID_RE.test(n.id)) return null;
    if (!Object.hasOwn(BI, n.b)) return null; // unknown sector
    const resources = Array.isArray(n.r) ? n.r : [];
    const tools = Array.isArray(n.tl) ? n.tl : [];
    return {
      id: n.id,
      custom: true,
      b: n.b,
      g: str(n.g, 40) || "Ajouts",
      t: str(n.t, 80) || "Sans titre",
      s: str(n.s, 12),
      p: [1, 2, 3].includes(n.p) ? n.p : 2,
      w: str(n.w),
      o: strList(n.o),
      r: resources.filter(Array.isArray).map((r) => {
        const step = [1, 2, 3].includes(r[0]) ? r[0] : 1;
        const url = typeof r[2] === "string" && HTTP_RE.test(r[2]) ? str(r[2], 500) : "";
        return [step, str(r[1], 200), url];
      }),
      tl: tools.filter(Array.isArray).map((t) => {
        const tag = ["std", "use", "niche"].includes(t[2]) ? t[2] : "use";
        return [str(t[0], 80), str(t[1], 200), tag];
      }),
      j: str(n.j, 200),
      q: strList(n.q),
      k: str(n.k, 200),
      pre: strList(n.pre).filter((id) => ID_RE.test(id)),
      rel: strList(n.rel).filter((id) => ID_RE.test(id)),
    };
  }
  function cleanState(j) {
    const out = blank();
    if (!isObj(j)) return out;
    out.states = cleanMap(j.states, (v) =>
      typeof v === "string" && Object.hasOwn(RK, v) && v !== "none" ? v : undefined,
    );
    out.obj = cleanMap(j.obj, boolList);
    out.res = cleanMap(j.res, boolList);
    out.notes = cleanMap(j.notes, (v) => str(v, 20000));
    out.proof = cleanMap(j.proof, (v) => str(v, 500));
    out.at = cleanMap(j.at, (v) => (typeof v === "string" && DATE_RE.test(v) ? v : undefined));
    out.custom = (Array.isArray(j.custom) ? j.custom : []).map(cleanNode).filter(Boolean);
    out.updated = typeof j.updated === "number" ? j.updated : 0;
    return out;
  }

  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(LS) || "null");
      if (j && j.v) return cleanState(j);
    } catch (e) {}
    return blank();
  }
  // S = user state, N = all nodes (data + custom ones), byId = index by id, sel = selection.
  let S = load(),
    N = [],
    byId = {},
    sel = null;

  const st = (id) => S.states[id] || "none";
  // A node is "available" when it is not started and all its prerequisites are at least ACQUIRED.
  const avail = (n) => st(n.id) === "none" && (n.pre || []).every((p) => RK[st(p)] >= 2);
  const vis = (n) => (avail(n) ? "av" : st(n.id));
  // "To review": acquired more than REVIEW_DAYS days ago (864e5 ms = 1 day).
  const due = (id) =>
    RK[st(id)] >= 2 && S.at[id] && (Date.now() - Date.parse(S.at[id])) / 864e5 > REVIEW_DAYS;
  const unlocks = (id) => N.filter((n) => (n.pre || []).includes(id));
  const host = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  };
  const isUrl = (u) => /^https?:\/\//.test(u || "");
  const done = (ns) => ns.filter((n) => RK[st(n.id)] >= 2).length;
  let ORDER = {};
  // Merge data nodes and user-added nodes, then sort each sector by priority and group.
  function rebuild() {
    N = L.nodes.concat(S.custom || []);
    byId = {};
    N.forEach((n) => (byId[n.id] = n));
    B.forEach((b) => {
      const ns = N.filter((n) => n.b === b.id),
        gs = [...new Set(ns.map((n) => n.g))];
      ORDER[b.id] = ns
        .sort((a, z) => a.p - z.p || gs.indexOf(a.g) - gs.indexOf(z.g))
        .map((n) => n.id);
    });
  }

  /* ---------- 2. persistence: this browser only (localStorage) ---------- */
  function save() {
    S.updated = Date.now();
    try {
      localStorage.setItem(LS, JSON.stringify(S));
    } catch (e) {
      // localStorage full or disabled (e.g. private browsing): progress stays in memory only
    }
  }

  /* ---------- 3. MAP: radar of the sectors + zoom into one sector (SVG) ---------- */
  const POS = {
    F: [0, 0],
    O: [0, -1],
    S: [1, -0.5],
    D: [1, 0.5],
    G: [0, 1],
    P: [-1, 0.5],
    V: [-1, -0.5],
  };
  const VB0 = { x: -440, y: -400, w: 880, h: 850 };
  let mapSec = undefined,
    vb = { ...VB0 },
    anim = 0,
    baseVb = { ...VB0 },
    dragged = false;
  function stationXY(id) {
    const [a, b] = POS[id];
    return [a * 300, b * 270];
  }
  function globe(x, y, r) {
    let h = `<circle class="gl" cx="${x}" cy="${y}" r="${r}"/>`;
    [0.35, 0.7].forEach(
      (k) =>
        (h += `<ellipse class="mer" cx="${x}" cy="${y}" rx="${r * k}" ry="${r}"/><ellipse class="mer" cx="${x}" cy="${y}" rx="${r}" ry="${r * k}"/>`),
    );
    return h;
  }
  function arc(x, y, r, p) {
    if (p <= 0) return "";
    if (p >= 1) return `<circle class="arc" cx="${x}" cy="${y}" r="${r}"/>`;
    const a = -Math.PI / 2 + p * 2 * Math.PI,
      x2 = x + r * Math.cos(a),
      y2 = y + r * Math.sin(a);
    return `<path class="arc" d="M${x} ${y - r} A${r} ${r} 0 ${p > 0.5 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
  }
  // Tier of a node = depth in the prerequisite chain inside its sector:
  // 0 if it has no prerequisite in the sector, otherwise 1 + the highest tier of its prerequisites.
  // (recursive, with memo in "tier"; d > 30 is a safety stop against cycles)
  function tiers(bid) {
    const ns = N.filter((n) => n.b === bid),
      inS = new Set(ns.map((n) => n.id)),
      tier = {};
    const T = (id, d = 0) => {
      if (tier[id] != null) return tier[id];
      const n = byId[id],
        ps = (n.pre || []).filter((p) => inS.has(p));
      return (tier[id] = d > 30 || !ps.length ? 0 : 1 + Math.max(...ps.map((p) => T(p, d + 1))));
    };
    ns.forEach((n) => T(n.id));
    return { ns, tier, inS };
  }
  function ordered(bid) {
    const { ns, tier } = tiers(bid);
    return ns.sort((a, z) => tier[a.id] - tier[z.id] || a.p - z.p);
  }
  function radarSvg() {
    const pair = {};
    N.forEach((n) =>
      (n.pre || []).forEach((p) => {
        const q = byId[p];
        if (q && q.b !== n.b) {
          const k = [q.b, n.b].sort().join("");
          pair[k] = (pair[k] || 0) + 1;
        }
      }),
    );
    let h = "";
    [120, 240, 360].forEach(
      (r, i) => (h += `<circle class="rg${i === 1 ? " d" : ""}" cx="0" cy="0" r="${r}"/>`),
    );
    h += `<line class="rg" x1="-420" y1="0" x2="420" y2="0"/><line class="rg" x1="0" y1="-400" x2="0" y2="400"/>`;
    for (let d = 0; d < 360; d += 30) {
      const a = ((d - 90) * Math.PI) / 180;
      h += `<text class="deg" x="${(Math.cos(a) * 382).toFixed(1)}" y="${(Math.sin(a) * 382 + 4).toFixed(1)}">${String(d).padStart(3, "0")}</text>`;
    }
    Object.entries(pair).forEach(([k, c]) => {
      const [x1, y1] = stationXY(k[0]),
        [x2, y2] = stationXY(k[1]);
      h += `<line class="xl" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    });
    B.forEach((b) => {
      const [x, y] = stationXY(b.id),
        ns = N.filter((n) => n.b === b.id),
        d = done(ns),
        r = b.id === "F" ? 62 : 48,
        lab = `${b.code} ${b.name.toUpperCase()}`,
        fw = Math.round(30 + lab.length * 9.4 + 48),
        right = x > 0,
        fx = right ? x - 8 - fw : x + 8,
        px0 = right ? fx + fw : fx,
        fy = y - r - 56;
      h += `<g class="stn${b.id === "F" ? " ctr" : ""}" data-go="${b.id}" tabindex="0" role="link" aria-label="Secteur ${esc(b.name)}, ${d} sur ${ns.length} acquis">
   ${globe(x, y, r)}<circle class="arc0" cx="${x}" cy="${y}" r="${r + 9}"/>${arc(x, y, r + 9, ns.length ? d / ns.length : 0)}
   <line class="pole" x1="${px0}" y1="${fy + 26}" x2="${px0}" y2="${y - r - 10}"/><rect class="flag" x="${fx}" y="${fy}" width="${fw}" height="27"/><rect class="sq" x="${fx + 7}" y="${fy + 8}" width="11" height="11"/>
   <text class="fl" x="${fx + 25}" y="${fy + 19}">${esc(lab)}</text><text class="fn" x="${fx + fw - 8}" y="${fy + 19}" text-anchor="end">${d}/${ns.length}</text></g>`;
      const os = ordered(b.id),
        rr = r + 30,
        a0 = -90 + 32,
        a1 = 270 - 32;
      os.forEach((n, i) => {
        const a = ((a0 + (a1 - a0) * (os.length > 1 ? i / (os.length - 1) : 0.5)) * Math.PI) / 180,
          sx = x + Math.cos(a) * rr,
          sy = y + Math.sin(a) * rr;
        h += `<rect class="sat s-${st(n.id)}${vis(n) === "av" ? " av" : ""}${n.p === 1 ? " core" : ""}${sel && sel.id === n.id ? " sel" : ""}" data-sat="${esc(n.id)}" x="${(sx - 6).toFixed(1)}" y="${(sy - 6).toFixed(1)}" width="12" height="12"><title>${esc(n.t)} — ${vis(n) === "av" ? "DISPONIBLE" : STN[st(n.id)]}</title></rect>`;
      });
    });
    return h;
  }
  /* Zoomed view: inside a sector globe, one ring per prerequisite depth (tier), one ball per concept. */
  function wrapN(t, max = 15, lines = 3) {
    const w = t.split(" "),
      L = [""];
    w.forEach((x) => {
      const c = L[L.length - 1];
      if ((c + " " + x).trim().length <= max || !c) L[L.length - 1] = (c + " " + x).trim();
      else L.push(x);
    });
    if (L.length > lines) {
      L.length = lines;
      L[lines - 1] = L[lines - 1].slice(0, max - 1) + "…";
    }
    return L;
  }
  function sectorLayout(bid) {
    const { ns, tier } = tiers(bid),
      [cx, cy] = stationXY(bid),
      maxT = Math.max(0, ...ns.map((n) => tier[n.id])),
      pos = {},
      rings = [];
    let R = 0;
    for (let t = 0; t <= maxT; t++) {
      const items = ns.filter((n) => tier[n.id] === t);
      if (!items.length) continue;
      R = Math.max(t === 0 ? 112 : R + 108, (items.length * 118) / (2 * Math.PI));
      const ang = (n) => {
        const ps = (n.pre || []).filter((p) => pos[p]);
        if (!ps.length) return null;
        let sx = 0,
          sy = 0;
        ps.forEach((p) => {
          sx += Math.cos(pos[p].a);
          sy += Math.sin(pos[p].a);
        });
        return Math.atan2(sy, sx);
      };
      const norm = (a) => (((a + Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      items.sort((a, z) => {
        const A = ang(a),
          Z = ang(z);
        return (A == null ? 99 : norm(A)) - (Z == null ? 99 : norm(Z)) || a.p - z.p;
      });
      const k = items.length,
        step = (2 * Math.PI) / k,
        f = ang(items[0]),
        off = f == null ? -Math.PI / 2 + (t % 2 ? step / 2 : 0) : f;
      items.forEach((n, i) => {
        const a = off + i * step;
        pos[n.id] = { a, x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R };
      });
      const la = k > 1 ? off + step / 2 : off + Math.PI;
      rings.push({ t, R, la });
    }
    const Rb = R + 78,
      M = Rb + 44,
      sh = M * 0.05;
    return {
      ns,
      pos,
      rings,
      cx,
      cy,
      Rb,
      box: { x: cx - M, y: cy - M + sh, w: 2 * M, h: 2 * M },
    };
  }
  function sectorSvg(bid) {
    const b = BI[bid],
      Lo = sectorLayout(bid),
      P = Lo.pos,
      { cx, cy, Rb, ns } = Lo,
      d = done(ns);
    const s = sel && sel.t === "n" && P[sel.id] ? sel.id : null,
      sn = s && byId[s],
      rel = new Set(s ? [s, ...(sn.pre || []), ...unlocks(s).map((u) => u.id)] : []);
    let h = `<g class="inner${bid === "F" ? " ctr" : ""}"><circle class="gl" cx="${cx}" cy="${cy}" r="${Rb}"/>`;
    [0.35, 0.7].forEach(
      (k) =>
        (h += `<ellipse class="mer" cx="${cx}" cy="${cy}" rx="${Rb * k}" ry="${Rb}"/><ellipse class="mer" cx="${cx}" cy="${cy}" rx="${Rb}" ry="${Rb * k}"/>`),
    );
    h += `<circle class="arc0" cx="${cx}" cy="${cy}" r="${Rb + 12}"/>${arc(cx, cy, Rb + 12, ns.length ? d / ns.length : 0)}</g>`;
    h += Lo.rings
      .map(
        (r) =>
          `<circle class="lvl" cx="${cx}" cy="${cy}" r="${r.R}"/><text class="lvt" x="${(cx + Math.cos(r.la) * r.R).toFixed(1)}" y="${(cy + Math.sin(r.la) * r.R + 4).toFixed(1)}">NIVEAU ${r.t + 1}</text>`,
      )
      .join("");
    h += `<g class="core0" data-back="1" role="link" tabindex="0" aria-label="Retour au radar"><circle cx="${cx}" cy="${cy}" r="34"/><text x="${cx}" y="${cy - 2}">${b.code}</text><text class="sm" x="${cx}" y="${cy + 13}">${d}/${ns.length}</text></g>`;
    ns.forEach((n) =>
      (n.pre || []).forEach((p) => {
        const a = P[p],
          c = P[n.id];
        if (!a || !c) return;
        const cls = s ? (n.id === s ? "hp" : p === s ? "hu" : "mu") : "";
        const mx = (a.x + c.x) / 2,
          my = (a.y + c.y) / 2,
          kx = cx + (mx - cx) * 1.08,
          ky = cy + (my - cy) * 1.08;
        h += `<path class="ed ${cls}" d="M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${kx.toFixed(1)} ${ky.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}"/>`;
      }),
    );
    ns.forEach((n) => {
      const p = P[n.id],
        v = vis(n),
        ext = (n.pre || []).filter((q) => byId[q] && byId[q].b !== bid).length,
        L = wrapN(n.t);
      const cls = `ball s-${st(n.id)}${v === "av" ? " av" : ""}${s === n.id ? " sel" : ""}${s && !rel.has(n.id) ? " dim" : ""}`;
      h += `<g class="${cls}" data-card="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.t)}, ${v === "av" ? "disponible" : STN[st(n.id)]}"><title>${esc(n.t)}${ext ? " — " + ext + " prérequis dans d'autres secteurs" : ""}</title>
   ${n.p === 1 ? `<circle class="cr" cx="${p.x}" cy="${p.y}" r="19"/>` : ""}<circle class="bb" cx="${p.x}" cy="${p.y}" r="13"/>${ext ? `<circle class="xd" cx="${p.x + 13}" cy="${p.y - 13}" r="4"/>` : ""}
   ${L.map((l, i) => `<text x="${p.x}" y="${p.y + 34 + i * 13}">${esc(l)}</text>`).join("")}</g>`;
    });
    return { h, box: Lo.box, Rb };
  }
  function setVb(v) {
    vb = { ...v };
    const s = $("#msvg");
    if (s) s.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
  }
  function animVb(t, ms, done) {
    cancelAnimationFrame(anim);
    if (RM) {
      setVb(t);
      done && done();
      return;
    }
    const s0 = { ...vb },
      t0 = performance.now();
    const f = (now) => {
      const p = Math.min(1, (now - t0) / ms),
        e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2,
        v = {};
      for (const k in t) v[k] = s0[k] + (t[k] - s0[k]) * e;
      setVb(v);
      if (p < 1) anim = requestAnimationFrame(f);
      else done && done();
    };
    anim = requestAnimationFrame(f);
  }
  function mapHead() {
    const tabs = `<div class="stabs">${B.map((x) => `<a href="#sec-${x.id}" class="${x.id === mapSec ? "on" : ""}">${x.code}</a>`).join("")}</div>`;
    if (!mapSec)
      return `<h2>SECTOR NAV</h2><span class="muted">${done(N)}/${N.length} ACQUIS</span><span class="sp"></span>${tabs}`;
    const b = BI[mapSec],
      ns = N.filter((n) => n.b === mapSec);
    return `<a class="chip" href="#map" style="text-decoration:none;border:1px solid var(--faint);display:inline-flex;align-items:center">◀ NAV</a><h2>${b.code} ${esc(b.name.toUpperCase())}</h2><span class="muted">${done(ns)}/${ns.length} ACQUIS</span><span class="sp"></span>${tabs}`;
  }
  function ensureShell() {
    if ($("#msvg")) return;
    $("#v-map").innerHTML =
      `<div class="mhead" id="mhead"></div><div class="mbox"><svg id="msvg" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Carte des secteurs"></svg><div class="zoom"><button id="zi" aria-label="Zoomer">+</button><button id="zo" aria-label="Dézoomer">−</button><button id="zr" aria-label="Recadrer">⟲</button></div></div>
 <div class="mleg"><span><i style="border-color:#5a5045"></i>À explorer</span><span><i style="border-style:dashed"></i>Disponible</span><span><i style="border-color:var(--org);background:var(--org)"></i>En cours</span><span><i style="border-color:var(--teal);background:var(--teal)"></i>Acquis</span><span><i style="border-color:#fff;background:var(--red)"></i>Maîtrisé</span><span><b style="color:var(--red);font-weight:400">◯</b> anneau rouge = CORE</span><span><b style="color:var(--org);font-weight:400">●</b> prérequis dans un autre secteur</span></div>`;
    setVb(VB0);
    bindZoom();
  }
  function fitMobile(box) {
    const m = $(".mbox");
    if (!m) return;
    if (innerWidth > 900 || !box) {
      m.style.height = "";
      return;
    }
    m.style.height = Math.round((m.clientWidth * box.h) / box.w) + "px";
  }
  function drawMap() {
    ensureShell();
    $("#mhead").innerHTML = mapHead();
    $(".zoom").style.display = mapSec ? "" : "none";
    if (mapSec) {
      const S2 = sectorSvg(mapSec);
      $("#msvg").innerHTML = S2.h;
      fitMobile(S2.box);
    } else {
      $("#msvg").innerHTML = radarSvg();
      fitMobile(null);
    }
  }
  /* Transition: continuous zoom into the globe (its content is already drawn small inside it). */
  const easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
    ss = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
  function zpath(A, Z, e) {
    const w = A.w * Math.pow(Z.w / A.w, e),
      h = A.h * Math.pow(Z.h / A.h, e),
      k = Math.abs(A.w - Z.w) < 1e-6 ? e : (A.w - w) / (A.w - Z.w);
    const cx = A.x + A.w / 2 + (Z.x + Z.w / 2 - (A.x + A.w / 2)) * k,
      cy = A.y + A.h / 2 + (Z.y + Z.h / 2 - (A.y + A.h / 2)) * k;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  function tween(ms, f, done) {
    cancelAnimationFrame(anim);
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      f(easeIO(p));
      if (p < 1) anim = requestAnimationFrame(step);
      else done && done();
    };
    anim = requestAnimationFrame(step);
  }
  function combo(bid, rOp, iOp) {
    const S2 = sectorSvg(bid),
      [cx, cy] = stationXY(bid),
      s = (bid === "F" ? 62 : 48) / S2.Rb,
      sc = (v) => ({
        x: cx + (v.x - cx) * s,
        y: cy + (v.y - cy) * s,
        w: v.w * s,
        h: v.h * s,
      });
    $("#msvg").innerHTML =
      `<g id="rl" style="opacity:${rOp}">${radarSvg()}</g><g id="il" style="opacity:${iOp}" transform="translate(${cx} ${cy}) scale(${s}) translate(${-cx} ${-cy})">${S2.h}</g>`;
    return { S2, sc };
  }
  function goMap(bid) {
    ensureShell();
    const prev = mapSec;
    if (prev === bid) {
      drawMap();
      return;
    }
    mapSec = bid;
    $("#mhead").innerHTML = mapHead();
    $(".zoom").style.display = bid ? "" : "none";
    const svg = $("#msvg");
    const after = () => {
      if (bid && sel && sel.t === "n" && byId[sel.id] && byId[sel.id].b === bid)
        setTimeout(() => focusNode(sel.id), 80);
    };
    const plain = (fade) => {
      drawMap();
      baseVb = bid ? sectorSvg(bid).box : { ...VB0 };
      setVb(baseVb);
      if (fade) {
        svg.classList.remove("fadein");
        void svg.getBBox();
        svg.classList.add("fadein");
      }
      after();
    };
    if (RM || innerWidth <= 900 || (prev === undefined && bid)) {
      plain(false);
      return;
    }
    if (bid && !prev) {
      const { S2, sc } = combo(bid, 1, 0),
        A = { ...vb },
        Z = sc(S2.box),
        rl = $("#rl"),
        il = $("#il");
      tween(
        820,
        (e) => {
          setVb(zpath(A, Z, e));
          rl.style.opacity = 1 - ss(0.5, 0.9, e);
          il.style.opacity = ss(0.3, 0.75, e);
        },
        () => {
          baseVb = S2.box;
          svg.innerHTML = S2.h;
          setVb(S2.box);
          after();
        },
      );
      return;
    }
    if (!bid && prev) {
      const { sc } = combo(prev, 0, 1),
        A = sc(vb),
        Z = { ...VB0 },
        rl = $("#rl"),
        il = $("#il");
      baseVb = { ...VB0 };
      setVb(A);
      tween(
        720,
        (e) => {
          setVb(zpath(A, Z, e));
          il.style.opacity = 1 - ss(0.1, 0.5, e);
          rl.style.opacity = ss(0.1, 0.55, e);
        },
        () => {
          drawMap();
          setVb(VB0);
        },
      );
      return;
    }
    plain(true);
  }

  function svgPt(cx, cy) {
    const svg = $("#msvg"),
      m = svg.getScreenCTM();
    if (!m) return [vb.x + vb.w / 2, vb.y + vb.h / 2];
    const p = svg.createSVGPoint();
    p.x = cx;
    p.y = cy;
    const q = p.matrixTransform(m.inverse());
    return [q.x, q.y];
  }
  function zoomAt(f, cx, cy, animate) {
    const svg = $("#msvg"),
      r = svg.getBoundingClientRect();
    if (cx == null) {
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
    }
    const [x, y] = svgPt(cx, cy),
      nw = Math.min(Math.max(vb.w * f, baseVb.w * 0.25), baseVb.w),
      k = nw / vb.w,
      t = clampVb({ x: x - (x - vb.x) * k, y: y - (y - vb.y) * k, w: nw, h: vb.h * k });
    animate ? animVb(t, 220) : setVb(t);
  }
  function clampVb(v) {
    const b = baseVb,
      w = Math.min(v.w, b.w),
      h = Math.min(v.h, b.h);
    return {
      w,
      h,
      x: Math.min(Math.max(v.x, b.x), b.x + b.w - w),
      y: Math.min(Math.max(v.y, b.y), b.y + b.h - h),
    };
  }
  function focusNode(id) {
    if (!mapSec || innerWidth <= 900) return;
    const Lo = sectorLayout(mapSec),
      P = Lo.pos,
      n = byId[id];
    if (!P[id]) return;
    const ids = [id, ...(n.pre || []), ...unlocks(id).map((u) => u.id)].filter((x) => P[x]);
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    ids.forEach((k) => {
      const p = P[k];
      x0 = Math.min(x0, p.x - 80);
      x1 = Math.max(x1, p.x + 80);
      y0 = Math.min(y0, p.y - 40);
      y1 = Math.max(y1, p.y + 80);
    });
    const m = Math.min(Math.max(x1 - x0, y1 - y0, baseVb.w * 0.62), baseVb.w),
      cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2;
    animVb(clampVb({ x: cx - m / 2, y: cy - m / 2, w: m, h: m }), 480);
  }
  function bindZoom() {
    const svg = $("#msvg");
    let down = null,
      moved = 0;
    svg.addEventListener("pointerdown", (e) => {
      if (!mapSec || e.pointerType !== "mouse" || e.button !== 0) return;
      cancelAnimationFrame(anim);
      down = [e.clientX, e.clientY];
      moved = 0;
      dragged = false;
    });
    addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - down[0],
        dy = e.clientY - down[1];
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) {
        dragged = true;
        svg.classList.add("drag");
        const m = svg.getScreenCTM();
        if (m) setVb(clampVb({ x: vb.x - dx / m.a, y: vb.y - dy / m.d, w: vb.w, h: vb.h }));
      }
      down = [e.clientX, e.clientY];
    });
    addEventListener("pointerup", () => {
      if (down) {
        down = null;
        svg.classList.remove("drag");
        setTimeout(() => (dragged = false), 0);
      }
    });
    $("#zi").onclick = () => zoomAt(1 / 1.35, null, null, true);
    $("#zo").onclick = () => zoomAt(1.35, null, null, true);
    $("#zr").onclick = () => animVb(baseVb, 300);
  }
  function flash(id) {
    const c = document.querySelector(`#msvg [data-card="${CSS.escape(id)}"]`);
    if (!c) return;
    c.classList.remove("flash");
    void c.getBBox();
    c.classList.add("flash");
  }

  /* ---------- 4. selection ---------- */
  function select(s, o = {}) {
    sel = s;
    const onMap = cur() === "map" || cur().startsWith("sec-");
    if (s.t === "n" && byId[s.id] && o.locate) {
      const n = byId[s.id];
      if (cur() !== "sec-" + n.b) {
        location.hash = "sec-" + n.b;
        setTimeout(() => flash(n.id), 800);
      } else {
        drawMap();
        flash(n.id);
      }
    } else if (onMap) {
      drawMap();
      if (mapSec && s.t === "n" && byId[s.id] && byId[s.id].b === mapSec) focusNode(s.id);
    }
    renderPanel();
    $("#panel").scrollTop = 0;
    if (cur() === "status") renderStatus();
    if (innerWidth <= 900) $("#panel").scrollIntoView({ behavior: RM ? "auto" : "smooth" });
  }
  const chip = (id) => {
    const n = byId[id];
    return n
      ? `<button class="chip c-${vis(n)}" data-sel="${esc(id)}" data-loc="1">${esc(n.t)}</button>`
      : "";
  };
  function setState(id, v) {
    if (v === "none") delete S.states[id];
    else S.states[id] = v;
    if (RK[v] >= 2) S.at[id] = today();
    save();
    renderAll(true);
  }
  function sibling(d) {
    const n = byId[sel.id],
      o = ORDER[n.b],
      i = o.indexOf(n.id);
    return byId[o[(i + d + o.length) % o.length]];
  }

  /* ---------- concept card ---------- */
  function keepScroll(f) {
    const P = $("#panel"),
      y = P.scrollTop;
    P.style.scrollBehavior = "auto";
    f();
    P.scrollTop = y;
    P.style.scrollBehavior = "";
  }
  function renderPanel() {
    $("#panel").innerHTML = `<div class="pin">${panelHtml()}</div>`;
  }
  function barHtml(ns) {
    const c = (k) => ns.filter((n) => st(n.id) === k).length,
      t = ns.length || 1;
    return `<div class="bar"><i class="b-mas" style="width:${(c("mas") / t) * 100}%"></i><i class="b-acq" style="width:${(c("acq") / t) * 100}%"></i><i class="b-prog" style="width:${(c("prog") / t) * 100}%"></i></div>`;
  }
  function panelHtml() {
    if (!sel) return welcome();
    if (sel.t === "tool") return toolPanel(sel.id);
    const n = byId[sel.id];
    if (!n) {
      sel = null;
      return welcome();
    }
    const s = st(n.id),
      b = BI[n.b],
      ob = S.obj[n.id] || [],
      oc = (n.o || []).filter((_, i) => ob[i]).length,
      un = unlocks(n.id),
      rd = S.res[n.id] || [],
      rs = n.r || [],
      rc = rs.filter((_, i) => rd[i]).length,
      proof = S.proof[n.id] || "";
    let idx = 0;
    const parcours = [1, 2, 3]
      .map((k) => {
        const items = rs.map((r, i) => [r, i]).filter(([r]) => r[0] == k);
        if (!items.length) return "";
        return `<div class="step k${k}">▸ ${k} / ${STEP[k]}</div><ul class="res">${items
          .map(([r, i]) => {
            idx++;
            const u = isUrl(r[2]);
            const inner = `<span class="ri">${String(idx).padStart(2, "0")}</span><span class="rt"><b>${esc(r[1])}</b><small>${u ? esc(host(r[2])) : "à faire de ton côté"}</small></span>${u ? '<span class="ro">OUVRIR ↗</span>' : ""}`;
            return `<li class="rr${u ? "" : " plain"}${rd[i] ? " ok" : ""}">${u ? `<a href="${esc(r[2])}" target="_blank" rel="noopener">${inner}</a>` : `<a>${inner}</a>`}<label class="rd" title="Marquer comme fait"><input type="checkbox" data-r="${i}" ${rd[i] ? "checked" : ""} aria-label="Fait"></label></li>`;
          })
          .join("")}</ul>`;
      })
      .join("");
    const prev = sibling(-1),
      next = sibling(1);
    return `<div class="crumb"><button data-goto="${b.id}">${b.code} ${esc(b.name.toUpperCase())}</button><span>›</span><span>${esc((n.g || "").toUpperCase())}</span></div>
 <h2>${esc(n.t)}</h2>
 <div class="tags"><span class="tag p${n.p}">${PR[n.p]}</span>${vis(n) === "av" ? '<span class="tag t-av">DISPONIBLE</span>' : ""}${due(n.id) ? '<span class="tag t-prog">À REVOIR</span>' : ""}${n.custom ? '<span class="tag t-none">PERSO</span>' : ""}</div>
 <div class="stb" role="group" aria-label="État">${ST.map(([k, l]) => `<button class="sb-${k}" data-st="${k}" aria-pressed="${s === k}">${l}</button>`).join("")}</div>
 ${due(n.id) ? `<div class="hint">Acquis il y a plus de ${REVIEW_DAYS} jours : relis tes notes, refais un exercice.<br><button data-rev>RÉVISÉ ✓</button></div>` : ""}
 <h3>POURQUOI</h3><p class="lead">${esc(n.w)}</p>
 ${rs.length ? `<h3>PARCOURS <small>${rc}/${rs.length} faits</small></h3>${parcours}` : ""}
 ${
   (n.o || []).length
     ? `<h3>OBJECTIFS <small>${oc}/${n.o.length}</small></h3><ul class="obj">${n.o.map((o, i) => `<li><label><input type="checkbox" data-o="${i}" ${ob[i] ? "checked" : ""}><span>${esc(o)}</span></label></li>`).join("")}</ul>
  ${oc === n.o.length && RK[s] < 2 ? `<div class="hint">Tous les objectifs sont atteints.<br><button data-st="acq">PASSER EN ACQUIS</button></div>` : ""}`
     : ""
 }
 ${(n.tl || []).length ? `<h3>OUTILS RÉELS</h3><table class="tools">${n.tl.map((t) => `<tr><td><button data-tool="${esc(t[0])}">${esc(t[0])}</button></td><td class="muted">${esc(t[1])}</td><td><span class="tg tg-${esc(t[2])}">${TAG[t[2]] || ""}</span></td></tr>`).join("")}</table>` : ""}
 <h3>CONNEXIONS</h3>
 <div class="kk">PRÉREQUIS</div>${(n.pre || []).length ? `<div class="chips">${n.pre.map(chip).join("")}</div>` : '<p class="muted" style="margin:0">Aucun : point d\'entrée.</p>'}
 ${un.length ? `<div class="kk">DÉBLOQUE</div><div class="chips">${un.map((u) => chip(u.id)).join("")}</div>` : ""}
 ${(n.rel || []).length ? `<div class="kk">LIÉ À</div><div class="chips">${n.rel.map(chip).join("")}</div>` : ""}
 <h3>ANGLE PRO</h3>
 ${n.j ? `<div class="kk">MÉTIERS</div><p style="margin:0">${esc(n.j)}</p>` : ""}
 ${(n.q || []).length ? `<div class="kk">QUESTIONS</div><ul class="q">${n.q.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>` : ""}
 ${n.k && n.k !== "—" ? `<div class="kk">MOTS-CLÉS CV</div><p style="margin:0;color:var(--org);font-family:var(--u)">${esc(n.k)}</p>` : ""}
 <h3>PREUVE <small>write-up, dépôt, CTF</small></h3>
 <input id="proof" type="url" placeholder="https://github.com/…" value="${esc(proof)}">
 ${/^https:\/\//.test(proof) ? `<ul class="res" style="margin-top:6px"><li class="rr"><a href="${esc(proof)}" target="_blank" rel="noopener"><span class="ri">✓</span><span class="rt"><b>Ma preuve</b><small>${esc(host(proof))}</small></span><span class="ro">OUVRIR ↗</span></a></li></ul>` : ""}
 ${s === "mas" && !proof ? `<div class="hint">MAÎTRISÉ = une preuve existe. Ajoute le lien de ton write-up ou dépôt.</div>` : ""}
 ${s !== "mas" && proof && RK[s] >= 2 ? `<div class="hint">Tu as une preuve : ce nœud mérite peut-être MAÎTRISÉ.<br><button data-st="mas">PASSER EN MAÎTRISÉ</button></div>` : ""}
 <h3>NOTES</h3><textarea id="notes" placeholder="Ce que j'ai compris, mes commandes, mes questions…">${esc(S.notes[n.id] || "")}</textarea>
 ${n.custom ? `<div class="row" style="margin-top:12px"><button data-del>SUPPRIMER CE CONCEPT</button></div><div id="delc"></div>` : ""}
 <div class="pfoot"><button data-sel="${esc(prev.id)}" data-loc="1"><small>◀ PRÉCÉDENT</small>${esc(prev.t)}</button><button data-sel="${esc(next.id)}" data-loc="1"><small>SUIVANT ▶</small>${esc(next.t)}</button></div>
 <p class="muted" style="font:12px var(--u);margin-top:14px">${esc(n.id)}${S.at[n.id] ? " · acquis le " + esc(S.at[n.id]) : ""}</p>`;
  }
  function welcome() {
    const q = quests().slice(0, 6);
    return `<div class="crumb">SYSTÈME PRÊT</div><h2>Sélectionne un concept</h2>
 <h3>PROCHAINES QUÊTES</h3><div class="chips">${q.map((n) => chip(n.id)).join("")}</div>`;
  }
  function quests() {
    return N.filter((n) => st(n.id) === "prog")
      .sort((a, z) => a.p - z.p)
      .concat(N.filter(avail).sort((a, z) => a.p - z.p));
  }
  function toolMap() {
    const m = new Map();
    N.forEach((n) =>
      (n.tl || []).forEach((t) => {
        if (!m.has(t[0])) m.set(t[0], { name: t[0], use: t[1], tag: t[2], nodes: [] });
        m.get(t[0]).nodes.push(n.id);
      }),
    );
    return m;
  }
  const got = (t) => t.nodes.some((id) => RK[st(id)] >= 2);
  function toolPanel(name) {
    const t = toolMap().get(name);
    if (!t) return welcome();
    return `<div class="crumb">INVENTAIRE › OUTIL</div><h2>${esc(t.name)}</h2><div class="tags"><span class="tag tg-${esc(t.tag)}">${TAG[t.tag] || ""}</span><span class="tag ${got(t) ? "t-acq" : "t-none"}">${got(t) ? "COLLECTÉ" : "VERROUILLÉ"}</span></div>
 <p style="color:var(--red);font-family:var(--u);font-size:16px">${esc(t.use)}</p><p class="muted">${got(t) ? "Débloqué par un concept acquis." : "Se débloque quand un des concepts ci-dessous passe en ACQUIS."}</p>
 <h3>UTILISÉ DANS</h3><div class="chips">${t.nodes.map(chip).join("")}</div>`;
  }

  /* ---------- 5. STATUS view ---------- */
  const RANKS = [
    [0, "INITIATE"],
    [8, "APPRENTICE"],
    [20, "OPERATOR"],
    [38, "SPECIALIST"],
    [60, "EXPERT"],
  ];
  function rankOf() {
    const a = done(N);
    let r = RANKS[0][1];
    RANKS.forEach(([k, l]) => {
      if (a >= k) r = l;
    });
    return r;
  }
  function radar() {
    const n = B.length,
      Rr = 140,
      pt = (i, v) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return [Math.cos(a) * Rr * v, Math.sin(a) * Rr * v];
      };
    const val = (b, k) => {
      const ns = N.filter((x) => x.b === b.id);
      return ns.length ? ns.filter((x) => RK[st(x.id)] >= k).length / ns.length : 0;
    };
    const poly = (k) =>
      B.map((b, i) =>
        pt(i, Math.max(0.03, val(b, k)))
          .map((v) => v.toFixed(1))
          .join(","),
      ).join(" ");
    let h = [0.25, 0.5, 0.75, 1]
      .map(
        (v) =>
          `<circle r="${Rr * v}" fill="none" stroke="${v === 1 ? "#efe6d0" : "#3a332c"}" ${v < 1 ? 'stroke-dasharray="2 5"' : ""}/>`,
      )
      .join("");
    h += B.map((b, i) => {
      const [x, y] = pt(i, 1),
        [lx, ly] = pt(i, 1.22);
      return `<line x1="0" y1="0" x2="${x}" y2="${y}" stroke="#3a332c"/><text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" fill="#efe6d0" style="font:13px 'Share Tech Mono',monospace">${b.code}</text>`;
    }).join("");
    h += `<polygon points="${poly(1)}" fill="#ff8a2a22" stroke="#ff8a2a" stroke-dasharray="4 4"/><polygon points="${poly(2)}" fill="#43e0b033" stroke="#43e0b0" stroke-width="2"/>`;
    return `<div class="radar"><svg viewBox="-190 -190 380 380" role="img" aria-label="Radar de progression">${h}</svg></div>`;
  }
  function renderStatus() {
    const c = (k) => N.filter((n) => st(n.id) === k).length,
      core = N.filter((n) => n.p === 1),
      cd = done(core);
    const all = [...toolMap().values()],
      gc = all.filter(got).length,
      tm = all.filter((t) => got(t) || t.tag === "std").sort((a, z) => got(z) - got(a)),
      rest = all.length - tm.length;
    $("#v-status").innerHTML =
      `<div class="mhead"><h2>STATUS REPORT</h2><span class="muted">RANK ${rankOf()}</span></div>
 <div class="sgrid"><div>
  <div class="counts">${ST.map(([k, l]) => `<div><b class="t-${k}" style="background:none">${c(k)}</b><span>${l}</span></div>`).join("")}</div>
  <div class="stat"><div class="lab"><span style="color:var(--red)">CORE</span><span>${cd}/${core.length}</span></div>${barHtml(core)}</div>
  ${B.map((b) => {
    const ns = N.filter((n) => n.b === b.id);
    return `<div class="stat"><div class="lab"><a href="#sec-${b.id}" style="text-decoration:none">${b.code} ${esc(b.name.toUpperCase())}</a><span class="muted">${done(ns)}/${ns.length}</span></div>${barHtml(ns)}</div>`;
  }).join("")}
 </div><div>${radar()}<p class="muted" style="text-align:center;font:13px var(--u)"><span style="color:var(--teal)">■</span> ACQUIS &nbsp; <span style="color:var(--org)">■</span> COMMENCÉ</p>
  <h3>À REVOIR</h3><div class="chips">${
    N.filter((n) => due(n.id))
      .map((n) => chip(n.id))
      .join("") || '<span class="muted">Rien à réviser pour l\'instant.</span>'
  }</div></div></div>
 <h3>INVENTAIRE <small>${gc}/${all.length} OUTILS</small></h3>
 <div class="inv">${tm.map((t) => `<button class="slot ${got(t) ? "got" : "lock"}${sel && sel.t === "tool" && sel.id === t.name ? " sel" : ""}" data-tool="${esc(t.name)}" title="${esc(t.name)}">${got(t) ? esc(t.name.split(/[ /(]/)[0]) : "?"}</button>`).join("")}</div>
`;
  }

  /* ---------- QUEST view (interview drill) ---------- */
  let showAllAv = false,
    drillQ = null;
  const card = (n) => {
    const ob = S.obj[n.id] || [],
      oc = (n.o || []).filter((_, i) => ob[i]).length;
    return `<button class="card" data-sel="${esc(n.id)}" data-loc="1"><span class="m">${BI[n.b].code} ${esc(BI[n.b].name.toUpperCase())} · <span class="p${n.p}">${PR[n.p]}</span></span><span class="t">${esc(n.t)}</span><span class="m">${oc}/${(n.o || []).length} objectifs · ${(n.r || []).length} ressources</span></button>`;
  };
  function renderQuest() {
    const prog = N.filter((n) => st(n.id) === "prog").sort((a, z) => a.p - z.p),
      av = N.filter(avail).sort((a, z) => a.p - z.p || a.b.localeCompare(z.b)),
      coreLeft = N.filter((n) => n.p === 1 && RK[st(n.id)] < 2).length;
    $("#v-quest").innerHTML =
      `<div class="mhead"><h2>NEXT QUEST</h2><span class="muted">${coreLeft} CORE RESTANTS · 3 EN COURS MAX</span></div>
 <h3>EN COURS <small>${prog.length}</small></h3><div class="cards">${prog.map(card).join("") || '<span class="muted">Aucun.</span>'}</div>
 <h3>DISPONIBLES <small>prérequis acquis · ${av.length}</small></h3><div class="cards">${(showAllAv ? av : av.slice(0, 9)).map(card).join("")}</div>
 ${av.length > 9 ? `<div class="row" style="margin-top:8px"><button id="moreAv">${showAllAv ? "MOINS" : "VOIR LES " + av.length}</button></div>` : ""}
 <h3>À REVOIR</h3><div class="cards">${
   N.filter((n) => due(n.id))
     .map(card)
     .join("") || '<span class="muted">Rien pour l\'instant.</span>'
 }</div>
 <h3>INTERVIEW DRILL</h3>
 <div class="row"><button id="drill">${drillQ ? "AUTRE QUESTION" : "TIRER UNE QUESTION"}</button></div>
 ${drillQ ? `<div class="drill"><div class="crumb">${esc(byId[drillQ[0]]?.t || "")}</div><p>${esc(drillQ[1])}</p><button data-sel="${esc(drillQ[0])}" data-loc="1">VOIR LA FICHE</button></div>` : ""}`;
  }
  function drill() {
    let pool = N.filter((n) => RK[st(n.id)] >= 1 && (n.q || []).length);
    if (!pool.length) pool = N.filter((n) => n.p === 1 && (n.q || []).length);
    const qs = pool.flatMap((n) => n.q.map((q) => [n.id, q]));
    drillQ = qs[Math.floor(Math.random() * qs.length)] || null;
    renderQuest();
  }

  /* ---------- SYSTEM view (export, import, add a concept) ---------- */
  let pending = null;
  function renderSystem() {
    const opts = N.slice()
      .sort((a, z) => a.b.localeCompare(z.b) || a.t.localeCompare(z.t))
      .map((n) => `<option value="${esc(n.id)}">${BI[n.b].code} · ${esc(n.t)}</option>`)
      .join("");
    $("#v-system").innerHTML =
      `<div class="mhead"><h2>SYSTEM</h2><span class="muted">SAUVEGARDE · AJOUTS</span></div>
 <h3>SAUVEGARDE</h3>
 <p>Ta progression est enregistrée dans ce navigateur uniquement. Exporte-la régulièrement pour la garder ou la transférer sur un autre appareil.</p>
 <div class="row"><button id="exp">EXPORTER (COPIER LE JSON)</button><span id="expMsg" class="muted"></span></div>
 <textarea id="expTxt" readonly style="margin-top:8px;display:none"></textarea>
 <h3>IMPORTER</h3><textarea id="impTxt" placeholder="Colle ici un export JSON"></textarea>
 <div class="row" style="margin-top:6px"><button id="imp">IMPORTER</button><button id="rst">RÉINITIALISER</button></div><div id="cf"></div>
 <h3>AJOUTER UN CONCEPT</h3>
 <p class="muted" style="margin-top:0">Les concepts ajoutés ici sont sauvegardés avec ta progression (marqués PERSO). Pour les intégrer définitivement, ajoute-les dans <a href="${REPO}/blob/main/data.js" target="_blank" rel="noopener"><code>data.js</code></a> (chaque champ est expliqué en tête du fichier).</p>
 <form id="add">
  <div class="two"><div class="f"><label class="k" for="a-t">TITRE</label><input id="a-t" required maxlength="80"></div>
  <div class="f"><label class="k" for="a-b">SECTEUR</label><select id="a-b">${B.map((b) => `<option value="${b.id}">${b.code} ${esc(b.name)}</option>`).join("")}</select></div></div>
  <div class="two"><div class="f"><label class="k" for="a-g">GROUPE</label><input id="a-g" maxlength="40" placeholder="Web, Réseau…"></div>
  <div class="f"><label class="k" for="a-p">PRIORITÉ</label><select id="a-p"><option value="1">CORE</option><option value="2" selected>IMPORTANT</option><option value="3">BONUS</option></select></div></div>
  <div class="f"><label class="k" for="a-w">POURQUOI C'EST IMPORTANT</label><textarea id="a-w"></textarea></div>
  <div class="f"><label class="k" for="a-o">OBJECTIFS (un par ligne)</label><textarea id="a-o"></textarea></div>
  <div class="f"><label class="k" for="a-r">RESSOURCES (étape 1/2/3 | libellé | url)</label><textarea id="a-r" placeholder="2 | PortSwigger — SSRF | https://portswigger.net/web-security/ssrf"></textarea></div>
  <div class="f"><label class="k" for="a-tl">OUTILS (nom | usage | std/use/niche)</label><textarea id="a-tl"></textarea></div>
  <div class="f"><label class="k" for="a-pre">PRÉREQUIS (Ctrl/Cmd pour plusieurs)</label><select id="a-pre" multiple size="6">${opts}</select></div>
  <button type="submit">AJOUTER</button> <span id="addMsg" class="muted"></span>
 </form>
 <h3>FONCTIONNEMENT</h3>
 <p>Le contenu (${L.nodes.length} concepts, v${esc(L.version)}) vit dans un fichier séparé, <code>data.js</code> : ajouter ou corriger un concept ne touche pas à l'interface. Code source : <a href="${REPO}" target="_blank" rel="noopener">dépôt GitHub</a>.</p>
 <p class="muted">États : À EXPLORER → EN COURS → ACQUIS (objectifs vérifiables atteints) → MAÎTRISÉ (une preuve publique existe). Un concept acquis depuis plus de ${REVIEW_DAYS} jours passe « à revoir ».</p>`;
  }
  function confirmBox(msg, fn) {
    pending = fn;
    $("#cf").innerHTML =
      `<div class="confirm">${esc(msg)}<div class="row" style="margin-top:6px"><button id="cfy">CONFIRMER</button><button id="cfn">ANNULER</button></div></div>`;
  }
  const lines = (v) =>
    v
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

  /* ---------- 6. search ---------- */
  let rItems = [],
    ri = 0;
  const qI = $("#q"),
    rL = $("#res");
  function search(q) {
    const w = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!w.length) {
      rL.classList.remove("on");
      return;
    }
    const nodes = N.map((n) => ({
      k: "n",
      id: n.id,
      t: n.t,
      sub: BI[n.b].code + " " + n.g,
      hay: (n.t + " " + n.g + " " + BI[n.b].name + " " + (n.k || "")).toLowerCase(),
    }));
    const tools = [...toolMap().values()].map((t) => ({
      k: "tool",
      id: t.name,
      t: t.name,
      sub: "OUTIL",
      hay: (t.name + " " + t.use).toLowerCase(),
    }));
    rItems = nodes
      .concat(tools)
      .filter((x) => w.every((s) => x.hay.includes(s)))
      .slice(0, 30);
    ri = 0;
    drawRes();
  }
  function drawRes() {
    rL.innerHTML =
      rItems
        .map(
          (x, i) =>
            `<li data-i="${i}" class="${i === ri ? "on" : ""}">${esc(x.t)}<small>${esc(x.sub)}</small></li>`,
        )
        .join("") || '<li class="muted">Aucun résultat.</li>';
    rL.classList.add("on");
  }
  function goRes(i) {
    const x = rItems[i];
    if (!x) return;
    rL.classList.remove("on");
    qI.value = "";
    qI.blur();
    if (x.k === "n") select({ t: "n", id: x.id }, { locate: true });
    else select({ t: "tool", id: x.id });
  }
  qI.oninput = (e) => search(e.target.value);
  qI.onkeydown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      ri = Math.min(ri + 1, rItems.length - 1);
      drawRes();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      ri = Math.max(ri - 1, 0);
      drawRes();
    } else if (e.key === "Enter") {
      e.preventDefault();
      goRes(ri);
    } else if (e.key === "Escape") {
      rL.classList.remove("on");
      qI.blur();
    }
  };
  rL.onmousedown = (e) => {
    const li = e.target.closest("[data-i]");
    if (li) {
      e.preventDefault();
      goRes(+li.dataset.i);
    }
  };
  qI.onblur = () => setTimeout(() => rL.classList.remove("on"), 150);
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (typing) return;
    if (e.key === "/") {
      e.preventDefault();
      qI.focus();
      return;
    }
    if (e.key === "Escape") {
      if (sel) {
        sel = null;
        renderPanel();
        if (cur() === "map" || cur().startsWith("sec-")) drawMap();
      }
      if (mapSec) animVb(baseVb, 420);
    }
    if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && sel && sel.t === "n") {
      e.preventDefault();
      select({ t: "n", id: sibling(e.key === "ArrowRight" ? 1 : -1).id }, { locate: true });
    }
  });

  /* ---------- events: listeners on document, delegated with e.target.closest() ---------- */
  document.addEventListener("click", async (e) => {
    if (dragged && e.target.closest && e.target.closest("#msvg")) {
      dragged = false;
      return;
    }
    if (
      mapSec &&
      e.target.closest &&
      e.target.closest("#msvg") &&
      !e.target.closest("[data-card],[data-back]")
    ) {
      if (sel) {
        sel = null;
        renderPanel();
        drawMap();
      }
      animVb(baseVb, 420);
      return;
    }
    const sat = e.target.closest("[data-sat]");
    if (sat) {
      select({ t: "n", id: sat.dataset.sat });
      return;
    }
    const cd = e.target.closest("[data-card]");
    if (cd) {
      select({ t: "n", id: cd.dataset.card });
      return;
    }
    const bk = e.target.closest("[data-back]");
    if (bk) {
      location.hash = "map";
      return;
    }
    const stn = e.target.closest(".stn[data-go]");
    if (stn) {
      location.hash = "sec-" + stn.dataset.go;
      return;
    }
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.sel) {
      select({ t: "n", id: t.dataset.sel }, { locate: !!t.dataset.loc || !!t.dataset.x });
      return;
    }
    if (t.dataset.goto) {
      location.hash = "sec-" + t.dataset.goto;
      return;
    }
    if (t.dataset.tool) {
      select({ t: "tool", id: t.dataset.tool });
      return;
    }
    if (t.dataset.st && sel && sel.t === "n") {
      setState(sel.id, t.dataset.st);
      return;
    }
    if (t.hasAttribute("data-rev") && sel) {
      S.at[sel.id] = today();
      save();
      renderAll(true);
      return;
    }
    if (t.hasAttribute("data-del") && sel) {
      const id = sel.id;
      $("#delc").innerHTML =
        `<div class="confirm">Supprimer ce concept et ses notes ?<div class="row" style="margin-top:6px"><button id="dy">SUPPRIMER</button><button id="dn">ANNULER</button></div></div>`;
      $("#dy").onclick = () => {
        S.custom = S.custom.filter((n) => n.id !== id);
        ["states", "obj", "res", "notes", "proof", "at"].forEach((k) => delete S[k][id]);
        sel = null;
        save();
        rebuild();
        renderAll();
      };
      $("#dn").onclick = () => ($("#delc").innerHTML = "");
      return;
    }
    switch (t.id) {
      case "drill":
        drill();
        break;
      case "moreAv":
        showAllAv = !showAllAv;
        renderQuest();
        break;
      case "exp": {
        const j = JSON.stringify(S, null, 1),
          ta = $("#expTxt");
        ta.style.display = "block";
        ta.value = j;
        try {
          await navigator.clipboard.writeText(j);
          $("#expMsg").textContent = "Copié.";
        } catch (err) {
          ta.select();
          $("#expMsg").textContent = "Sélectionné : Ctrl/Cmd+C.";
        }
        break;
      }
      case "imp": {
        let j;
        try {
          j = JSON.parse($("#impTxt").value);
          if (!j || !j.states) throw 0;
        } catch (err) {
          $("#cf").innerHTML = '<div class="confirm">JSON invalide.</div>';
          break;
        }
        confirmBox("Remplacer toute ta progression actuelle par cet import ?", () => {
          S = cleanState(j); // never trust imported data
          save();
          rebuild();
          renderAll();
        });
        break;
      }
      case "rst":
        confirmBox("Tout remettre à zéro (états, notes, concepts ajoutés) ?", () => {
          S = blank();
          save();
          rebuild();
          renderAll();
        });
        break;
      case "cfy":
        if (pending) pending();
        pending = null;
        $("#cf").innerHTML = "";
        break;
      case "cfn":
        pending = null;
        $("#cf").innerHTML = "";
        break;
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.closest) return;
    const s = e.target.closest(".stn[data-go]"),
      c = e.target.closest("[data-card]"),
      t = e.target.closest("[data-sat]");
    if (s) location.hash = "sec-" + s.dataset.go;
    else if (c) select({ t: "n", id: c.dataset.card });
    else if (t) select({ t: "n", id: t.dataset.sat });
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!sel || sel.t !== "n") return;
    if (t.dataset.o != null) {
      const a = (S.obj[sel.id] || []).slice();
      a[+t.dataset.o] = t.checked;
      S.obj[sel.id] = a;
      save();
      keepScroll(renderPanel);
      if (cur() === "quest") renderQuest();
    }
    if (t.dataset.r != null) {
      const a = (S.res[sel.id] || []).slice();
      a[+t.dataset.r] = t.checked;
      S.res[sel.id] = a;
      save();
      keepScroll(renderPanel);
    }
  });
  let noteT;
  document.addEventListener("input", (e) => {
    if (!sel || sel.t !== "n") return;
    if (e.target.id === "notes") {
      S.notes[sel.id] = e.target.value;
      clearTimeout(noteT);
      noteT = setTimeout(save, 500);
    }
    if (e.target.id === "proof") {
      S.proof[sel.id] = e.target.value.trim();
      clearTimeout(noteT);
      noteT = setTimeout(save, 500);
    }
  });
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "add") return;
    e.preventDefault();
    const v = (id) => $(id).value.trim(),
      t = v("#a-t");
    if (!t) return;
    const n = {
      id: "c-" + Date.now().toString(36),
      custom: true,
      b: $("#a-b").value,
      g: v("#a-g") || "Ajouts",
      t,
      s: t.slice(0, 10).toUpperCase(),
      p: +$("#a-p").value,
      w: v("#a-w") || "—",
      o: lines($("#a-o").value),
      r: lines($("#a-r").value).map((l) => {
        const p = l.split("|").map((s) => s.trim());
        return [+p[0] || 1, p[1] || p[0], isUrl(p[2]) ? p[2] : ""];
      }),
      tl: lines($("#a-tl").value).map((l) => {
        const p = l.split("|").map((s) => s.trim());
        return [p[0], p[1] || "", ["std", "use", "niche"].includes(p[2]) ? p[2] : "use"];
      }),
      j: "",
      q: [],
      k: "",
      pre: [...$("#a-pre").selectedOptions].map((o) => o.value),
      rel: [],
    };
    S.custom = (S.custom || []).concat(n);
    save();
    rebuild();
    e.target.reset();
    $("#addMsg").textContent = "Ajouté ✓";
    select({ t: "n", id: n.id }, { locate: true });
  });

  /* ---------- 7. routing: the #hash in the URL decides the view ---------- */
  // Current view, read from the hash. Only known values are accepted (whitelist):
  // "#status", "#quest", "#system", "#sec-X" (X = an existing sector), otherwise "map".
  const cur = () => {
    const h = location.hash.slice(1);
    return ["status", "quest", "system"].includes(h) || (/^sec-[A-Z]$/.test(h) && BI[h.slice(4)])
      ? h
      : "map";
  };
  function renderHud() {
    const core = N.filter((n) => n.p === 1);
    $("#hudCore").textContent = Math.round((done(core) / core.length) * 100) + "%";
    $("#hudRank").textContent = rankOf();
  }
  function renderView() {
    const v = cur();
    if (v === "map") goMap(null);
    else if (v.startsWith("sec-")) goMap(v.slice(4));
    else if (v === "status") renderStatus();
    else if (v === "quest") renderQuest();
    else renderSystem();
  }
  function renderAll(keep) {
    keep ? keepScroll(renderPanel) : renderPanel();
    renderHud();
    const v = cur();
    if (v === "map" || v.startsWith("sec-")) drawMap();
    else renderView();
  }
  function route() {
    const v = cur(),
      k = v.startsWith("sec-") ? "map" : v;
    ["map", "status", "quest", "system"].forEach((x) =>
      $("#v-" + x).classList.toggle("on", x === k),
    );
    document.querySelectorAll("nav a").forEach((a) => {
      if (a.getAttribute("href") === "#" + k) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    $("#view").scrollTop = 0;
    renderView();
  }
  // Clicking a nav link changes the hash -> "hashchange" fires -> route() shows the view.
  addEventListener("hashchange", route);
  rebuild();
  renderPanel();
  renderHud();
  route();
}
