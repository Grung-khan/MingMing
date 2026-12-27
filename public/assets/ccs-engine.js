/*
 * CCS exam engine — deterministic, DOM-free state machine and scoring.
 *
 * State mutation contract:
 *   The engine functions mutate the plain state object passed to them in place
 *   (matching the reference simulator) and return the action result. The state
 *   contains only JSON-serialisable data so callers may persist it directly.
 *   Timed helpers (`remainingSeconds`, `enterFinalPhase`, `expireFinalPhase`)
 *   are pure over `(state, now)`; `enterFinalPhase` / `expireFinalPhase` mutate
 *   the phase like other actions.
 *
 * No DOM, React or localStorage access lives here.
 */

export const LOCATIONS = {
  office: "Office · Outpatient clinic",
  ed: "Emergency Dept",
  ward: "Hospital · Inpatient Ward",
  icu: "Hospital · ICU",
  home: "Home"
};

export const LOCS = LOCATIONS;

export const MOVES = {
  office: ["ed", "ward", "icu", "home"],
  ed: ["office", "ward", "icu", "home"],
  ward: ["office", "ed", "icu", "home"],
  icu: ["office", "ed", "ward", "home"],
  home: ["office", "ed", "ward", "icu"]
};

export const MOVE_COST = { office: 30, ed: 30, ward: 30, icu: 20, home: 60 };

export const PE_SYSTEMS = [
  ["gen", "General appearance", 1, "Well-appearing, no distress."],
  ["skin", "Skin", 1, "Warm and dry. No rash, pallor or jaundice."],
  ["heent", "HEENT", 2, "Normocephalic. PERRL. Oropharynx clear. Moist mucous membranes."],
  ["neck", "Neck", 1, "Supple. No JVD, thyromegaly or lymphadenopathy."],
  ["lymph", "Lymph nodes", 1, "No lymphadenopathy."],
  ["chest", "Chest / lungs", 2, "Clear to auscultation bilaterally. No wheezes, crackles or rubs."],
  ["cv", "Cardiovascular", 2, "Regular rate and rhythm. Normal S1, S2. No murmurs, rubs or gallops. Pulses 2+ and symmetric."],
  ["breast", "Breasts", 3, "No masses, skin changes or discharge."],
  ["abd", "Abdomen", 3, "Soft, non-tender, non-distended. Normal bowel sounds. No organomegaly."],
  ["gu", "Genitalia / pelvic", 5, "Normal external genitalia. No lesions, discharge or tenderness."],
  ["rectal", "Rectal", 3, "Normal tone. No masses. Brown stool, guaiac negative."],
  ["ext", "Extremities", 1, "No edema, cyanosis or calf tenderness."],
  ["msk", "Musculoskeletal / back", 2, "Full range of motion. No joint swelling or spinal tenderness."],
  ["neuro", "Neurologic", 5, "Alert and oriented x3. Cranial nerves intact. Strength 5/5, sensation intact, reflexes 2+ symmetric. Normal gait."],
  ["psych", "Mental status", 3, "Normal mood and affect. Linear thought process. No suicidal or homicidal ideation."]
];

export const CATEGORY_LABELS = {
  L: "Lab",
  I: "Diagnostic",
  P: "Procedure",
  M: "Therapy",
  C: "Consult",
  N: "Nursing",
  X: "Counseling",
  F: "Disposition"
};

export const ROUTES = {
  EP: "Epidural",
  IA: "Intra-articular",
  IM: "Intramuscular",
  IN: "Inhalation",
  IV: "Intravenous",
  OP: "Ophthalmic",
  OT: "Otic",
  PO: "Oral",
  RE: "Rectal",
  SL: "Sublingual",
  SQ: "Subcutaneous",
  TP: "Topical",
  VA: "Vaginal"
};

/* Last-orders final phase window, in seconds (2 minutes). Name fixed by plan. */
export const FINAL_PHASE_MINUTES = 120;

const ROUTE_LIST = Object.keys(ROUTES);
const VITAL_KEYS = ["T", "HR", "BP", "RR", "SpO2"];
const STATE_CTX = Symbol("ccsEngineContext");

const NOT_MODELED_RESULT = "This result is not modeled for this case. Do not interpret it as normal or use it to exclude disease.";
const FOCUSED_DISCLAIMER = "No case-specific finding modeled for this system; do not use this to exclude disease.";
const DEFAULT_INTERVAL_HX = "The patient reports no change since the last evaluation.";
const ENDING_MSG = "The case is ending. You may add or cancel final orders, then enter your diagnosis.";

function isObj(x) {
  return x !== null && typeof x === "object";
}

function asList(x) {
  return Array.isArray(x) ? x : [];
}

function groupTokens(x) {
  if (Array.isArray(x)) {
    const out = [];
    x.forEach((v) => groupTokens(v).forEach((t) => out.push(t)));
    return out;
  }
  if (typeof x !== "string") return [];
  return x.split(" ").filter(Boolean);
}

function locLabel(loc, locs) {
  return (locs && locs[loc]) || (LOCATIONS[loc] != null ? LOCATIONS[loc] : String(loc));
}

function vitObj(arr) {
  const o = {};
  if (Array.isArray(arr)) {
    arr.forEach((x, i) => {
      if (VITAL_KEYS[i] != null && x != null) o[VITAL_KEYS[i]] = x;
    });
  } else if (isObj(arr)) {
    VITAL_KEYS.forEach((k) => {
      if (arr[k] != null) o[k] = arr[k];
    });
  }
  return o;
}

function normalizeOrders(orders) {
  if (Array.isArray(orders)) {
    const out = {};
    orders.forEach((o) => {
      if (o && o.id != null) out[o.id] = o;
    });
    return out;
  }
  return isObj(orders) ? orders : {};
}

function normalizePeDefs(peDefs) {
  let list = PE_SYSTEMS;
  if (Array.isArray(peDefs) && peDefs.length) list = peDefs;
  else if (isObj(peDefs)) {
    list = Object.keys(peDefs).map((id) => {
      const d = peDefs[id];
      if (Array.isArray(d)) return d;
      return [id, d.label || id, d.minutes || 0, d.defaultText || d.text || ""];
    });
  }
  const map = {};
  const normalized = [];
  list.forEach((p) => {
    if (!Array.isArray(p) || p.length < 2) return;
    const entry = [String(p[0]), String(p[1]), Number(p[2]) || 0, p[3] != null ? String(p[3]) : ""];
    if (!map[entry[0]]) normalized.push(entry);
    map[entry[0]] = entry;
  });
  return { list: normalized, map };
}

function makeCtx(orders, peDefs, constants) {
  const c = isObj(constants) ? constants : {};
  const O = normalizeOrders(orders);
  const pe = normalizePeDefs(peDefs || c.PE_SYSTEMS);
  const locs = isObj(c.LOCATIONS) ? Object.assign({}, LOCATIONS, c.LOCATIONS) : LOCATIONS;
  const moves = isObj(c.MOVES) ? c.MOVES : MOVES;
  const moveCost = isObj(c.MOVE_COST) ? Object.assign({}, MOVE_COST, c.MOVE_COST) : MOVE_COST;
  const routes = isObj(c.ROUTES) ? c.ROUTES : ROUTES;
  const routeList = Object.keys(routes);
  const cats = isObj(c.CATEGORY_LABELS) ? Object.assign({}, CATEGORY_LABELS, c.CATEGORY_LABELS) : CATEGORY_LABELS;
  return { O, pe, locs, moves, moveCost, routes, routeList, cats, finalPhase: Number(c.FINAL_PHASE_MINUTES) || FINAL_PHASE_MINUTES };
}

function ctxOf(s, fallbackCtx) {
  return s && s[STATE_CTX] ? s[STATE_CTX] : fallbackCtx;
}

function attachCtx(s, ctx) {
  try {
    Object.defineProperty(s, STATE_CTX, { value: ctx, enumerable: false, configurable: true, writable: true });
  } catch (_) {
    /* frozen state object: engine methods still have their closure context */
  }
  return s;
}

function orderOf(ctx, id) {
  const o = ctx && ctx.O ? ctx.O[id] : null;
  return o || { id: id, c: "", n: String(id), al: "", d: 0, iv: false, inv: false, def: "" };
}

function hasOrder(ctx, id) {
  return !!(ctx && ctx.O && Object.prototype.hasOwnProperty.call(ctx.O, id));
}

function altsWith(ctx, input) {
  const out = [];
  const add = (x) => {
    if (x == null || x === "") return;
    if (Array.isArray(x)) {
      x.forEach(add);
      return;
    }
    String(x)
      .split("|")
      .forEach((tok) => {
        if (tok !== "" && out.indexOf(tok) < 0) out.push(tok);
      });
  };
  add(input);
  const pending = out.slice();
  const seen = {};
  while (pending.length) {
    const id = pending.shift();
    if (seen[id]) continue;
    seen[id] = 1;
    const o = ctx.O ? ctx.O[id] : null;
    const eqs = o && Array.isArray(o.equivalents) ? o.equivalents : [];
    eqs.forEach((other) => {
      if (other != null && out.indexOf(other) < 0) {
        out.push(other);
        pending.push(other);
      }
    });
  }
  return out;
}

export function alts(idOrPipe, orders) {
  return altsWith({ O: normalizeOrders(orders) }, idOrPipe);
}

function vitStr(s) {
  const v = isObj(s && s.v) ? s.v : {};
  return (
    "T " + v.T + " °C · HR " + v.HR + " · BP " + v.BP + " · RR " + v.RR + " · SpO2 " + v.SpO2 +
    (s && s.extraV ? " · " + s.extraV : "")
  );
}

export function vitalsString(state) {
  return vitStr(state);
}

export function clock(state, at) {
  const c = isObj(state && state.c) ? state.c : {};
  const base = c.st || 480;
  const t = at == null ? (isObj(state) ? state.t || 0 : 0) : at;
  const m = base + t;
  const day = Math.floor(m / 1440) + 1;
  const hm = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(hm / 60);
  const mi = hm % 60;
  return "Day " + day + " " + (h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi;
}

export function dxMatch(dx, c) {
  if (!dx) return false;
  const cc = isObj(c) ? c : {};
  const t = String(dx).toLowerCase();
  const terms = String(cc.dxk || cc.dx || "").toLowerCase().split("|");
  return terms.some((w) => {
    if (!w.trim()) return false;
    const words = w.split(" ").filter((x) => x.length > 2);
    if (!words.length) return (" " + t.replace(/[^a-z0-9]+/g, " ") + " ").indexOf(" " + w.trim() + " ") >= 0;
    return words.every((x) => t.indexOf(x) >= 0);
  });
}

function placedAt(ctx, s, ids) {
  const a = altsWith(ctx, ids);
  let best = null;
  asList(s.orders).forEach((o) => {
    if (!o.x && !o.preexisting && o.effective !== false && a.indexOf(o.id) >= 0 && (best === null || o.at < best)) best = o.at;
  });
  asList(s.completedActions).forEach((x) => {
    if (a.indexOf(x.id) >= 0 && (best === null || x.at < best)) best = x.at;
  });
  return best;
}

function completedAt(ctx, s, ids) {
  const a = altsWith(ctx, ids);
  const times = [];
  asList(s.orders).forEach((o) => {
    if (!o.x && o.effective !== false && (o.stoppedAt == null || o.administration === "once") && a.indexOf(o.id) >= 0) {
      times.push(o.ready);
    }
  });
  asList(s.completedActions).forEach((x) => {
    if (a.indexOf(x.id) >= 0) times.push(x.at);
  });
  return times.length ? Math.min.apply(null, times) : null;
}

function groupTime(ctx, s, groups) {
  if (groups == null) return null;
  const arr = Array.isArray(groups) ? groups : [groups];
  if (!arr.length) return null;
  const times = arr.map((g) => completedAt(ctx, s, g));
  if (times.some((t) => t === null)) return null;
  return Math.max.apply(null, times);
}

function repeatTime(ctx, s, r) {
  if (!isObj(r)) return null;
  const anchor = r.afterEvent != null ? s.fired[r.afterEvent] : null;
  if (r.afterEvent != null && anchor == null) return null;
  const a = altsWith(ctx, r.id);
  const times = asList(s.orders)
    .filter((o) => (anchor == null || o.at >= anchor) && a.indexOf(o.id) >= 0 && !o.x && !o.preexisting && o.effective !== false)
    .map((o) => o.ready)
    .sort((x, y) => x - y);
  const gap = r.gap || 0;
  const chosen = [];
  times.forEach((t) => {
    if (!chosen.length || t - chosen[chosen.length - 1] >= gap) chosen.push(t);
  });
  const count = Number(r.count) || 0;
  return count > 0 && chosen.length >= count ? chosen[count - 1] : null;
}

function sequenceTime(ctx, s, r) {
  if (!isObj(r)) return null;
  const first = completedAt(ctx, s, r.first);
  if (first === null) return null;
  const a = altsWith(ctx, r.second);
  const times = asList(s.orders)
    .filter((o) => !o.x && !o.preexisting && o.effective !== false && a.indexOf(o.id) >= 0 && o.ready >= first + (r.gap || 0))
    .map((o) => o.ready);
  return times.length ? Math.min.apply(null, times) : null;
}

function reviewedSequenceTime(ctx, s, r) {
  if (!isObj(r)) return null;
  const anchor = r.afterEvent == null ? 0 : s.fired[r.afterEvent];
  if (anchor == null) return null;
  const testA = altsWith(ctx, r.test);
  const reviews = asList(s.orders)
    .filter((o) => !o.x && testA.indexOf(o.id) >= 0 && o.at >= anchor && o.seenAt != null)
    .map((o) => o.seenAt);
  if (!reviews.length) return null;
  const reviewed = Math.min.apply(null, reviews);
  const treatmentA = altsWith(ctx, r.treatment);
  const times = asList(s.orders)
    .filter((o) => !o.x && !o.preexisting && o.effective !== false && treatmentA.indexOf(o.id) >= 0 && o.at >= reviewed)
    .map((o) => o.ready);
  return times.length ? Math.min.apply(null, times) : null;
}

function treatmentWindow(ctx, s, rule) {
  if (!isObj(rule)) return true;
  if (rule.startedBy && isObj(rule.startedBy)) {
    const a = placedAt(ctx, s, rule.startedBy.id);
    if (a === null || a > rule.startedBy.time) return false;
  }
  if (rule.unlessStartedBy && isObj(rule.unlessStartedBy)) {
    const b = placedAt(ctx, s, rule.unlessStartedBy.id);
    if (b !== null && b <= rule.unlessStartedBy.time) return false;
  }
  return true;
}

function condition(ctx, s, rule, at) {
  if (!isObj(rule)) return true;
  if (!treatmentWindow(ctx, s, rule)) return false;
  if (rule.beforeElapsed && isObj(rule.beforeElapsed)) {
    const anchor = placedAt(ctx, s, rule.beforeElapsed.id);
    if (anchor === null || at >= anchor + (rule.beforeElapsed.minutes || 0)) return false;
  }
  if (rule.requiresReviewedSequence) {
    const rs = reviewedSequenceTime(ctx, s, rule.requiresReviewedSequence);
    if (rs === null || at < rs + (rule.dt || 0)) return false;
  }
  if (rule.requiresSequence) {
    const sq = sequenceTime(ctx, s, rule.requiresSequence);
    if (sq === null || at < sq + (rule.dt || 0)) return false;
  }
  if (rule.unlessEvent != null && s.fired[rule.unlessEvent] != null && s.fired[rule.unlessEvent] <= at) return false;
  if (rule.repeat) {
    const rt = repeatTime(ctx, s, rule.repeat);
    if (rt === null || at < rt + (rule.dt || 0)) return false;
  }
  if (rule.unlessRepeat) {
    const ut = repeatTime(ctx, s, rule.unlessRepeat);
    if (ut !== null && ut <= at) return false;
  }
  if (rule.ifActive) {
    const active = [].concat(rule.ifActive);
    const ok = asList(s.orders).some((o) => active.indexOf(o.id) >= 0 && !o.x && o.effective !== false && o.stoppedAt == null);
    if (!ok) return false;
  }
  if (rule.afterEvent != null) {
    const fired = s.fired[rule.afterEvent];
    if (fired == null || at < fired + (rule.dt || 0)) return false;
  }
  if (rule.all) {
    const t = groupTime(ctx, s, rule.all);
    if (t === null || at < t + (rule.dt || 0)) return false;
  }
  return true;
}

function namesFor(ctx, ids) {
  return altsWith(ctx, ids)
    .map((id) => (hasOrder(ctx, id) ? orderOf(ctx, id).n : id))
    .join(" or ");
}

function resultTextFor(ctx, s, id, at) {
  const c = isObj(s.c) ? s.c : {};
  const when = at == null ? s.t : at;
  let r = c.r && isObj(c.r) ? c.r[id] : undefined;
  let txt = null;
  if (r == null && c.r && isObj(c.r)) {
    const equivalent = altsWith(ctx, id).find((k) => c.r[k] != null);
    if (equivalent) r = c.r[equivalent];
  }
  if (Array.isArray(r)) {
    r.forEach((v) => {
      if (typeof v === "string") {
        txt = v;
        return;
      }
      if (!isObj(v)) return;
      let ok = condition(ctx, s, v, when);
      if (v.t != null && when < v.t) ok = false;
      if (v.af) {
        const p = placedAt(ctx, s, v.af);
        if (p === null || when < p + (v.dt || 0)) ok = false;
      }
      if (v.un) {
        const q = placedAt(ctx, s, v.un);
        if (q !== null && q <= when) ok = false;
      }
      if (ok && v.x != null) txt = v.x;
    });
  } else if (typeof r === "string") {
    txt = r;
  }
  if (txt === null) {
    if (id === "vs") return vitStr(s);
    if (id === "pef" && c.pef) return c.pef;
    const o = orderOf(ctx, id);
    txt = /[LI]/.test(o.c || "") ? NOT_MODELED_RESULT : o.def != null ? o.def : "";
  }
  return txt;
}

function revealRec(ctx, s, rec) {
  if (!rec || rec.text) return;
  if (rec.effective === false) {
    rec.text = "Order recorded. Assess the patient response.";
  } else {
    rec.text = resultTextFor(ctx, s, rec.id, rec.at);
  }
  const o = orderOf(ctx, rec.id);
  const hasCaseResult = !!(s.c && s.c.r && isObj(s.c.r) &&
    altsWith(ctx, rec.id).some((k) => s.c.r[k] != null));
  if (o.c === "L" || o.c === "I" || o.c === "P" || o.c === "C" || hasCaseResult) {
    s.log.push({ t: rec.ready, k: "result", id: rec.id, m: o.n + ": " + rec.text });
  }
}

function advance(ctx, s, mins, force) {
  if (s.phase !== "run") return;
  const end = Number.isFinite(s.c && s.c.end) ? s.c.end : Infinity;
  const step = Math.max(0, Number(mins) || 0);
  const target = Math.min(end, s.t + step);
  s.interrupt = null;
  while (true) {
    const ne = nextEventTime(ctx, s, s.t, target);
    const stopAt = ne ? ne[0] : target;
    asList(s.orders)
      .slice()
      .sort((a, b) => a.ready - b.ready)
      .forEach((o) => {
        if (!o.x && !o.text && o.ready <= stopAt) {
          const keep = s.t;
          s.t = o.ready;
          revealRec(ctx, s, o);
          s.t = keep;
        }
      });
    s.t = stopAt;
    if (ne) {
      fireEvent(ctx, s, ne[1]);
      if (s.interrupt && !force) break;
      continue;
    }
    break;
  }
  if (end !== Infinity && s.t >= end && s.phase === "run") {
    s.phase = "final";
    s.log.push({ t: s.t, k: "sys", m: ENDING_MSG });
  }
}

function evTime(ctx, s, e) {
  if (!isObj(e)) return null;
  if (!treatmentWindow(ctx, s, e)) return null;
  let seqAt = e.requiresSequence ? sequenceTime(ctx, s, e.requiresSequence) : 0;
  if (seqAt === null) return null;
  if (e.requiresReviewedSequence) {
    const rseq = reviewedSequenceTime(ctx, s, e.requiresReviewedSequence);
    if (rseq === null) return null;
    seqAt = Math.max(seqAt, rseq);
  }
  if (e.unlessEvent != null && s.fired[e.unlessEvent] != null) return null;
  if (e.unlessRepeat && repeatTime(ctx, s, e.unlessRepeat) !== null) return null;
  if (e.repeat) {
    const rt = repeatTime(ctx, s, e.repeat);
    const gt = e.all ? groupTime(ctx, s, e.all) : 0;
    if (rt === null || gt === null) return null;
    return Math.max(rt, gt) + (e.dt || 0);
  }
  if (e.afterEvent != null) {
    const fired = s.fired[e.afterEvent];
    if (fired == null) return null;
    const when = fired + (e.dt || 0);
    return condition(ctx, s, e, when) ? when : null;
  }
  if (e.all) {
    const allAt = groupTime(ctx, s, e.all);
    return allAt === null ? null : Math.max(allAt, seqAt) + (e.dt || 0);
  }
  if (e.unlessAll) {
    const complete = groupTime(ctx, s, e.unlessAll);
    if (complete !== null && complete <= e.at) return null;
  }
  if (e.af) {
    let p = completedAt(ctx, s, e.af);
    if (p === null) return null;
    if (e.un2) {
      const q2 = completedAt(ctx, s, e.un2);
      if (q2 === null) return null;
      p = Math.max(p, q2);
    }
    return p + (e.dt || 0);
  }
  if (e.at != null) {
    if (e.un) {
      const q = placedAt(ctx, s, e.un);
      if (q !== null && q < e.at) return null;
    }
    if (e.ifn) {
      if (placedAt(ctx, s, e.ifn) === null) return null;
    }
    return e.at;
  }
  return null;
}

function nextEventTime(ctx, s, from, to) {
  let best = null;
  asList(s.c && s.c.ev).forEach((e, i) => {
    if (s.fired[i] != null) return;
    const at = evTime(ctx, s, e);
    if (at !== null && at >= from && at <= to && (best === null || at < best[0])) best = [at, i];
  });
  return best;
}

function fireEvent(ctx, s, i) {
  const e = asList(s.c && s.c.ev)[i];
  if (!isObj(e)) return;
  s.fired[i] = s.t;
  const prevV = isObj(s.v) ? { ...s.v } : {};
  const prevExtraV = s.extraV || null;
  if (e.v) {
    const nv = vitObj(e.v);
    for (const k in nv) if (nv[k]) s.v[k] = nv[k];
  }
  if (e.vx) s.extraV = e.vx;
  const currV = isObj(s.v) ? s.v : {};
  const vitalsChanged =
    (s.extraV || null) !== prevExtraV ||
    Object.keys(prevV).some((k) => prevV[k] !== currV[k]) ||
    Object.keys(currV).some((k) => currV[k] !== prevV[k]);
  if (vitalsChanged) {
    if (!Array.isArray(s.vitalsHistory)) s.vitalsHistory = [];
    s.vitalsHistory.push({ t: s.t, v: { ...currV }, extraV: s.extraV || null });
  }
  if (e.m) {
    s.status = e.m;
    s.log.push({ t: s.t, k: e.crit ? "crit" : "update", m: e.m });
  }
  if (e.m && !e.quiet) s.interrupt = { t: s.t, m: e.m, crit: !!e.crit };
}

function cancelRec(ctx, s, recOrIndex) {
  if (s.phase === "done") return;
  let rec = recOrIndex;
  if (typeof recOrIndex === "number") rec = asList(s.orders)[recOrIndex];
  if (!isObj(rec) || rec.x || rec.stoppedAt != null) return;
  const o = orderOf(ctx, rec.id);
  if (rec.ready > s.t || !rec.text) {
    rec.x = true;
    s.log.push({ t: s.t, k: "cancel", m: "Cancelled: " + o.n });
  } else if (/[MN]/.test(o.c) && rec.administration !== "once") {
    rec.stoppedAt = s.t;
    s.log.push({ t: s.t, k: "cancel", m: "Discontinued: " + o.n });
    const map = s.c && isObj(s.c.stopOrderMap) ? s.c.stopOrderMap : {};
    Object.keys(map).forEach((key) => {
      const ids = [].concat(map[key]);
      const allInactive = ids.every((id) => !asList(s.orders).some((x) => x.id === id && !x.x && x.stoppedAt == null));
      if (allInactive) s.completedActions.push({ id: key, at: s.t });
    });
  }
}

function scoreFor(ctx, s) {
  const c = isObj(s.c) ? s.c : {};
  const items = [];
  const pen = [];
  let possible = 0;
  let earned = 0;

  asList(c.k).forEach((k) => {
    if (!Array.isArray(k)) return;
    const at = placedAt(ctx, s, k[0]);
    const w = k[2] != null ? k[2] : 0;
    let got = 0;
    let st;
    possible += w;
    if (at === null) st = "missed";
    else if (at <= k[1]) {
      got = w;
      st = "on time";
    } else {
      got = w / 2;
      st = "late";
    }
    earned += got;
    items.push({ grp: "Management", label: k[3] || namesFor(ctx, k[0]), st: st, at: at, by: k[1], w: w, got: got });
  });

  asList(c.combinationRules).forEach((r) => {
    if (!isObj(r)) return;
    const groups = asList(r.groups);
    const count = groups.filter((g) => placedAt(ctx, s, g) !== null).length;
    const done = count >= r.minimum || (!!r.alternative && placedAt(ctx, s, r.alternative) !== null);
    const w = r.w || 4;
    possible += w;
    earned += done ? w : 0;
    items.push({ grp: "Management", label: r.label, st: done ? "done" : "missed", w: w, got: done ? w : 0 });
  });

  groupTokens(c.pe).forEach((sys) => {
    possible += 2;
    const at = s.pe ? s.pe[sys] : undefined;
    const got = at != null ? 2 : 0;
    earned += got;
    const def = ctx.pe.map[sys];
    items.push({
      grp: "Physical exam",
      label: def ? def[1] : sys,
      st: at != null ? "done" : "missed",
      at: at,
      w: 2,
      got: got
    });
  });

  groupTokens(c.x).forEach((id) => {
    possible += 2;
    const at = placedAt(ctx, s, id);
    const got = at !== null ? 2 : 0;
    earned += got;
    const label = orderOf(ctx, id).n.replace("Counsel: ", "");
    items.push({ grp: "Counseling", label: label, st: at !== null ? "done" : "missed", at: at, w: 2, got: got });
  });

  if (c.dest) {
    const d = c.dest;
    const w2 = d[2] || 6;
    let arr = null;
    let got2 = 0;
    let st2;
    possible += w2;
    asList(s.moves).forEach((m) => {
      if (m.to === d[0] && arr === null) arr = m.t;
    });
    if (arr === null) st2 = "not done";
    else if (arr <= d[1]) {
      got2 = w2;
      st2 = "on time";
    } else {
      got2 = w2 / 2;
      st2 = "late";
    }
    if (arr !== null && d[3] != null && !(s.fired[d[3]] != null && s.fired[d[3]] <= arr)) {
      got2 = 0;
      st2 = "too early (not yet stable)";
      pen.push(["Moved to " + locLabel(d[0], ctx.locs) + " before the patient was stable enough", 5]);
    }
    earned += got2;
    items.push({
      grp: "Location",
      label: "Move patient to " + locLabel(d[0], ctx.locs),
      st: st2,
      at: arr,
      by: d[1],
      w: w2,
      got: got2
    });
  }

  const unsafe = groupTokens(c.unsafe);
  asList(s.moves)
    .slice(1)
    .forEach((m) => {
      if (unsafe.indexOf(m.to) >= 0) {
        pen.push(["Unsafe disposition: " + locLabel(m.to, ctx.locs), 8]);
      } else if (m.to === "home" && c.dischargeAfter != null && !(s.fired[c.dischargeAfter] != null && s.fired[c.dischargeAfter] <= m.t)) {
        pen.push(["Discharged before the authored stability milestone", 8]);
      }
    });

  asList(c.seq).forEach((q) => {
    if (!Array.isArray(q)) return;
    const a = placedAt(ctx, s, q[0]);
    const b = placedAt(ctx, s, q[1]);
    if (b !== null && (a === null || a + (q[4] || 0) > b)) pen.push([q[2], q[3] || 3]);
  });

  asList(c.resultBefore).forEach((r) => {
    if (!isObj(r)) return;
    const at = placedAt(ctx, s, r.treatment);
    if (at === null) return;
    const testA = altsWith(ctx, r.test);
    const reviewed = asList(s.orders).some(
      (o) =>
        !o.x &&
        testA.indexOf(o.id) >= 0 &&
        o.seenAt != null &&
        o.seenAt <= at &&
        (r.afterEvent == null || (s.fired[r.afterEvent] != null && o.at >= s.fired[r.afterEvent]))
    );
    if (!reviewed) pen.push([r.message, r.penalty || 4]);
  });

  const badIds = {};
  asList(c.bad).forEach((b) => {
    if (!Array.isArray(b)) return;
    const a = altsWith(ctx, b[0]);
    a.forEach((id) => {
      badIds[id] = 1;
    });
    const offending = asList(s.orders).some(
      (o) => !o.x && a.indexOf(o.id) >= 0 && (!b[3] || condition(ctx, s, b[3], o.at))
    );
    if (offending) pen.push([b[2], b[1] != null ? b[1] : 0]);
  });

  const keyIds = {};
  asList(c.k).forEach((k) => {
    if (!Array.isArray(k)) return;
    altsWith(ctx, k[0]).forEach((id) => {
      keyIds[id] = 1;
    });
  });
  groupTokens(c.ok).forEach((id) => {
    keyIds[id] = 1;
  });
  let inv = 0;
  asList(s.orders).forEach((o) => {
    const oo = orderOf(ctx, o.id);
    if (!o.x && oo.inv && !keyIds[o.id] && !badIds[o.id] && inv < 3) {
      inv++;
      pen.push(["Not indicated (invasive/risky): " + oo.n, 2]);
    }
  });

  if (c.reassessment) {
    const followAt = c.responseEvent != null ? s.fired[c.responseEvent] : null;
    let checks = [
      ["Review the diagnostic result", asList(s.orders).some((o) => !o.x && o.id === c.reassessment.test && o.seen)],
      [
        "Repeat the focused examination after the patient update",
        followAt != null && asList(s.examHistory).some((e) => e.t >= followAt && e.system === c.reassessment.system)
      ],
      ["Take interval history after treatment response", followAt != null && asList(s.historyReviews).some((t) => t >= followAt)]
    ];
    if (followAt == null) checks = checks.slice(0, 1);
    if (c.reassessment.reviewOptional) checks.shift();
    checks.forEach((v) => {
      possible += 4;
      const g = v[1] ? 4 : 0;
      earned += g;
      items.push({ grp: "Reassessment", label: v[0], st: g ? "done" : "missed", w: 4, got: g });
    });
  }

  asList(c.monitoringRules).forEach((r) => {
    if (!isObj(r)) return;
    const anchor = groupTime(ctx, s, r.after);
    const earliest = anchor === null ? null : anchor + (r.delay || 0);
    const ids = altsWith(ctx, r.ids);
    const done =
      earliest !== null &&
      asList(s.orders).some((o) => !o.x && ids.indexOf(o.id) >= 0 && o.at >= earliest && o.seen);
    const w = r.w || 3;
    possible += w;
    earned += done ? w : 0;
    items.push({ grp: "Serial monitoring", label: r.label, st: done ? "done" : "missed", w: w, got: done ? w : 0 });
  });

  asList(c.repeatRules).forEach((r) => {
    if (!isObj(r)) return;
    if (r.afterEvent != null && s.fired[r.afterEvent] == null) return;
    const at = repeatTime(ctx, s, r);
    const w = r.w || 4;
    const got = at !== null ? w : 0;
    possible += w;
    earned += got;
    items.push({ grp: "Repeat treatment", label: r.label, st: got ? "done" : "missed", at: at, w: w, got: got });
  });

  asList(c.repeatPenalties).forEach((r) => {
    if (!isObj(r)) return;
    if (repeatTime(ctx, s, r) !== null) pen.push([r.label, r.w || 4]);
  });

  asList(c.serialTests).forEach((id) => {
    // Reference anchor quirk preserved: event index 2's `all` groups (not
    // responseEvent), with the last result variant's `dt` as the delay.
    const variants = c.r && isObj(c.r) ? c.r[id] : undefined;
    let delay = 0;
    if (Array.isArray(variants) && variants.length) {
      const last = variants[variants.length - 1];
      if (isObj(last)) delay = last.dt || 0;
    }
    const ev2 = asList(c.ev)[2];
    const anchor = ev2 && ev2.all != null ? groupTime(ctx, s, ev2.all) : null;
    const done =
      anchor !== null &&
      asList(s.orders).some((o) => !o.x && o.id === id && o.at >= anchor + delay && o.seen);
    possible += 3;
    earned += done ? 3 : 0;
    items.push({
      grp: "Serial monitoring",
      label: "Repeat and review " + orderOf(ctx, id).n + " after the modeled treatment interval",
      st: done ? "done" : "missed",
      w: 3,
      got: done ? 3 : 0
    });
  });

  asList(s.orders).forEach((o) => {
    if (!o.x && o.routeIssue) {
      pen.push([orderOf(ctx, o.id).n + ": " + o.routeIssue + " Selected " + o.route + ".", 4]);
    }
  });

  asList(c.stopRules).forEach((r) => {
    if (!isObj(r)) return;
    const stopped = asList(s.orders).some((o) => o.preexisting && o.id === r.id && o.stoppedAt != null);
    possible += 4;
    earned += stopped ? 4 : 0;
    items.push({
      grp: "Medication reconciliation",
      label: "Discontinue " + orderOf(ctx, r.id).n + ": " + r.why,
      st: stopped ? "done" : "missed",
      w: 4,
      got: stopped ? 4 : 0
    });
  });

  const pts = possible ? Math.round((100 * earned) / possible) : 0;
  const pl = pen.reduce((a, p) => a + (Number(p[1]) || 0), 0);
  const total = Math.max(0, Math.min(100, pts - pl));
  const dxOk = dxMatch(s.dx, c);
  return { total: total, base: pts, penalty: pl, items: items, pen: pen, dxOk: dxOk };
}

function reviewFor(ctx, s) {
  if (s.phase !== "done") return null;
  const sc = scoreFor(ctx, s);
  const c = isObj(s.c) ? s.c : {};
  const priorities = sc.items
    .filter((i) => i.got < i.w)
    .slice()
    .sort(
      (a, b) =>
        (b.w - b.got) - (a.w - a.got) ||
        (a.by == null ? Infinity : a.by) - (b.by == null ? Infinity : b.by)
    )
    .slice(0, 5);

  const results = asList(s.orders).filter((o) => {
    const cat = orderOf(ctx, o.id).c;
    return !o.x && /^(L|I)$/.test(cat || "");
  });

  const event = c.responseEvent != null ? asList(c.ev)[c.responseEvent] : null;
  const core = c.responseCore || (event && event.all) || [];
  const requirements = (Array.isArray(core) ? core : []).map((ids) => {
    const a = altsWith(ctx, ids);
    const selected = asList(s.orders).filter((o) => a.indexOf(o.id) >= 0 && !o.preexisting);
    const effective = selected.filter(
      (o) => !o.x && o.effective !== false && (o.stoppedAt == null || o.administration === "once")
    );
    const completed = completedAt(ctx, s, ids);
    let status = "not ordered";
    if (completed !== null && completed <= s.t) status = "completed";
    else if (effective.length) status = "pending";
    else if (selected.some((o) => !o.x && o.effective === false)) status = "route mismatch";
    else if (selected.some((o) => o.stoppedAt != null)) status = "discontinued";
    else if (selected.length) status = "cancelled";
    return { label: namesFor(ctx, ids), status: status, ready: completed };
  });

  const reached = c.responseEvent != null && s.fired[c.responseEvent] != null;
  const explanation = reached
    ? "The authored response milestone occurred. This does not establish that the patient is ready for discharge."
    : requirements.some((r) => r.status !== "completed")
      ? "The response pathway has unmet or unfinished actions listed below. Review them alongside the case explanation."
      : "The response milestone was not reached. Additional observation time or case-specific sequencing, monitoring or other conditions may still be required.";

  return {
    priorities: priorities,
    updates: asList(s.log).filter((l) => l.k === "update" || l.k === "crit"),
    unread: results.filter((o) => !!o.text && !o.seen),
    pending: results.filter((o) => !o.text),
    unavailable: results.filter((o) => o.text && String(o.text).indexOf("not modeled") >= 0),
    active: asList(s.orders).filter((o) => !o.x && o.administration === "continuous" && o.stoppedAt == null),
    response: { reached: reached, requirements: requirements, explanation: explanation }
  };
}

export function remainingSeconds(state, now) {
  if (!isObj(state) || !state.durationMinutes) return 0;
  const deadline = state.phase === "final" ? state.finalDeadline || state.realDeadline : state.realDeadline;
  if (!deadline) return 0;
  const t = now == null ? Date.now() : now;
  return Math.max(0, Math.ceil((deadline - t) / 1000));
}

export function enterFinalPhase(state, now) {
  if (!isObj(state) || state.phase !== "run" || !state.durationMinutes) return false;
  const t = now == null ? Date.now() : now;
  if (remainingSeconds(state, t) > FINAL_PHASE_MINUTES) return false;
  state.phase = "final";
  if (!state.finalDeadline) {
    const windowMs = FINAL_PHASE_MINUTES * 1000;
    state.finalDeadline = state.realDeadline ? Math.min(state.realDeadline, t + windowMs) : t + windowMs;
  }
  state.log.push({ t: state.t, k: "sys", m: ENDING_MSG });
  return true;
}

function finishPlain(state, dx, ctx) {
  if (isObj(state) && state.phase === "done") return scoreFor(ctx, state);
  state.dx = dx || "";
  state.phase = "done";
  state.log.push({ t: state.t, k: "sys", m: "Case ended. Your diagnosis: " + (dx || "(none)") });
  return scoreFor(ctx, state);
}

export function expireFinalPhase(state, now, fallbackCtx) {
  if (!isObj(state) || !state.durationMinutes || state.phase === "done") return null;
  if (state.phase !== "final") return null;
  const t = now == null ? Date.now() : now;
  if (remainingSeconds(state, t) > 0) return null;
  const ctx = ctxOf(state, fallbackCtx) || makeCtx(fallbackCtx && fallbackCtx.O, null, null);
  return finishPlain(state, state.dx || "", ctx);
}

export function ensureFinalDeadline(state, now) {
  if (!isObj(state)) return 0;
  if (state.phase !== "final" || !state.durationMinutes) return state.finalDeadline || 0;
  if (!state.finalDeadline) {
    const t = now == null ? Date.now() : now;
    const windowMs = FINAL_PHASE_MINUTES * 1000;
    state.finalDeadline = Math.min(state.realDeadline || t + windowMs, t + windowMs);
  }
  return state.finalDeadline || 0;
}

function advanceToNextResultWith(ctx, s) {
  let t = null;
  asList(s.orders).forEach((o) => {
    if (!o.x && !o.text && (t === null || o.ready < t)) t = o.ready;
  });
  if (t === null) {
    const hasFiniteEnd = Number.isFinite(s.c && s.c.end);
    const ne = nextEventTime(ctx, s, s.t, hasFiniteEnd ? s.c.end : Infinity);
    if (ne) t = ne[0];
    else if (hasFiniteEnd) t = s.c.end;
    else return false; // open-ended, nothing pending, no event: true no-op
  }
  advance(ctx, s, Math.max(1, t - s.t), false);
  return true;
}

function advanceAsNeededWith(ctx, s) {
  if (!isObj(s)) return { advancedTo: 0, moved: false };
  const before = s.t;
  if (s.phase !== "run") return { advancedTo: s.t, moved: false };
  const end = s.c && Number.isFinite(s.c.end) ? s.c.end : null;
  if (end !== null) {
    if (end >= s.t) advance(ctx, s, end - s.t, false);
  } else {
    advanceToNextResultWith(ctx, s);
  }
  return { advancedTo: s.t, moved: s.t > before };
}

export function advanceAsNeeded(state) {
  if (!isObj(state)) return { advancedTo: 0, moved: false };
  const ctx = ctxOf(state) || makeCtx();
  return advanceAsNeededWith(ctx, state);
}

export function createCCSEngine(options = {}) {
  const ctx = makeCtx(options.orders, options.peDefs, options.constants);
  const cases = Array.isArray(options.cases) ? options.cases : [];

  function start(c, opts = {}) {
    const cc = isObj(c) ? c : {};
    const o = isObj(opts) ? opts : {};
    const durationInput = Number(o.durationMinutes) || 0;
    const duration = durationInput === 10 || durationInput === 20 ? durationInput : 0;
    const started =
      o.now != null
        ? o.now
        : o.startedAt != null
          ? o.startedAt
          : duration
            ? Date.now()
            : null;
    const s = {
      c: cc,
      t: 0,
      loc: cc.loc,
      orders: [],
      pe: {},
      log: [],
      v: vitObj(cc.v),
      extraV: cc.vx || null,
      vitalsHistory: [{ t: 0, v: { ...vitObj(cc.v) }, extraV: cc.vx || null }],
      examHistory: [],
      historyReviews: [],
      fired: {},
      moves: [{ t: 0, to: cc.loc }],
      status: "",
      phase: "run",
      dx: "",
      interrupt: null,
      completedActions: [],
      learningMode: o.learningMode === "exam" ? "exam" : "practice",
      hints: 0,
      hintOpen: false,
      startedAt: started,
      durationMinutes: duration,
      realDeadline: 0,
      finalDeadline: 0
    };
    attachCtx(s, ctx);
    s.log.push({ t: 0, k: "intro", m: cc.vig });
    asList(cc.initialMeds).forEach((m) => {
      if (!isObj(m)) return;
      s.orders.push({
        id: m.id,
        at: 0,
        ready: 0,
        x: false,
        seen: true,
        text: "Medication active at case opening.",
        route: m.route,
        administration: m.administration,
        preexisting: true,
        effective: true
      });
    });
    if (started != null && duration) s.realDeadline = started + duration * 60000;
    return s;
  }

  function searchOrders(q, locations) {
    const query = String(q == null ? "" : q).toLowerCase().trim();
    if (query.length < 3) return [];
    const words = query.split(/\s+/);
    const out = [];
    Object.keys(ctx.O).forEach((id) => {
      const o = ctx.O[id];
      if (!o) return;
      const al = String(o.al == null ? "" : o.al).toLowerCase();
      let score = 0;
      let ok = true;
      for (let i = 0; i < words.length; i++) {
        const p = al.indexOf(words[i]);
        if (p < 0) {
          ok = false;
          break;
        }
        score += p === 0 ? 3 : al.charAt(p - 1) === " " ? 2 : 1;
      }
      if (ok) out.push([score, o]);
    });
    out.sort((a, b) => b[0] - a[0] || String(a[1].n || "").localeCompare(String(b[1].n || "")));
    return out.slice(0, 12).map((x) => x[1]);
  }

  function alts(idOrPipe) {
    return altsWith(ctx, idOrPipe);
  }

  function canOrder(s, id) {
    if (!hasOrder(ctx, id)) return "Unknown order.";
    const o = orderOf(ctx, id);
    if (o.iv && (s.loc === "office" || s.loc === "home")) {
      return "This order is not available in the " + locLabel(s.loc, ctx.locs).toLowerCase() + ". Move the patient to a hospital setting first.";
    }
    if (o.c === "C" && s.loc === "home") return "Consults can't be requested while the patient is at home.";
    return "";
  }

  function administrationProfile(id) {
    const o = ctx.O[id];
    return (o && o.administration) || null;
  }

  function resultText(s, id, at) {
    return resultTextFor(ctx, s, id, at);
  }

  function reveal(s, rec) {
    revealRec(ctx, s, rec);
  }

  function order(s, id, opts) {
    if (s.phase === "done") return { err: "The case is over." };
    const why = canOrder(s, id);
    if (why) return { err: why };
    const o = orderOf(ctx, id);
    const profile = administrationProfile(id);
    const config = opts || {};
    if (profile) {
      if (opts && (!config.route || !config.administration)) return { err: "Select a route and administration type." };
      config.route = config.route || (Array.isArray(profile.routes) ? profile.routes[0] : undefined);
      config.administration = config.administration || profile.defaultType;
      if (ctx.routeList.indexOf(config.route) < 0) return { err: "Select a listed route." };
      if (["once", "continuous"].indexOf(config.administration) < 0) {
        return { err: "Select one-time or continuous administration." };
      }
      if (profile.fluid && config.administration !== "continuous") {
        return { err: "IV fluids use continuous administration in this CCS-style workflow." };
      }
      if (config.route === "IV" && (s.loc === "home" || s.loc === "office")) {
        return { err: "Move the patient to a hospital setting for IV treatment." };
      }
    }
    const map = s.c && isObj(s.c.stopOrderMap) ? s.c.stopOrderMap : null;
    if (map && map[id]) {
      const ids = [].concat(map[id]);
      ids.forEach((mid) => {
        asList(s.orders)
          .filter((x) => x.id === mid && !x.x && x.stoppedAt == null)
          .forEach((x) => cancelRec(ctx, s, x));
      });
    }
    const dup = asList(s.orders).filter(
      (x) => x.id === id && !x.x && (x.ready > s.t || (x.administration === "continuous" && x.stoppedAt == null))
    )[0];
    if (dup) return { err: "Already ordered — result pending." };
    const rec = {
      id: id,
      at: s.t,
      ready: s.t + (o.d || 0),
      x: false,
      seen: false,
      route: config.route || null,
      administration: config.administration || null,
      effective: true
    };
    if (profile) {
      const expected = s.c && isObj(s.c.expectedRoutes) ? s.c.expectedRoutes : null;
      const required = (expected && expected[id]) || profile.routes || [];
      rec.effective = required.indexOf(rec.route) >= 0;
      rec.routeIssue = rec.effective ? "" : "Route does not match the modeled treatment in this scenario.";
    }
    s.orders.push(rec);
    s.log.push({
      t: s.t,
      k: "order",
      m: o.n + (rec.route ? " · " + rec.route + " · " + rec.administration : "")
    });
    if (rec.ready <= s.t && s.phase === "run") revealRec(ctx, s, rec);
    return { ok: true, rec: rec };
  }

  function cancel(s, recOrIndex) {
    cancelRec(ctx, s, recOrIndex);
  }

  function exam(s, systems) {
    if (s.phase !== "run") return [];
    const out = [];
    let cost = 0;
    (Array.isArray(systems) ? systems : []).forEach((k) => {
      const p = ctx.pe.map[k];
      if (!p) return;
      cost += p[2];
      let txt =
        (s.c.px && s.c.px[k]) ||
        (s.c.focused ? FOCUSED_DISCLAIMER : p[3]);
      const after = s.c.pxAfter && s.c.pxAfter[k];
      if (Array.isArray(after)) {
        after.forEach((v) => {
          if (typeof v === "string") {
            txt = v;
            return;
          }
          if (!isObj(v)) return;
          const q = v.af ? placedAt(ctx, s, v.af) : null;
          if (condition(ctx, s, v, s.t) && (!v.af || (q !== null && s.t >= q + (v.dt || 0))) && v.x != null) {
            txt = v.x;
          }
        });
      }
      s.pe[k] = s.pe[k] == null ? s.t : s.pe[k];
      s.examHistory.push({ system: k, t: s.t });
      out.push([p[1], txt]);
    });
    s.log.push({
      t: s.t,
      k: "exam",
      m: out.map((x) => x[0] + ": " + x[1]).join("\n")
    });
    advance(ctx, s, cost, true);
    return out;
  }

  function intervalHx(s) {
    if (s.phase !== "run") return "";
    s.historyReviews.push(s.t);
    const m = s.status || (s.c && s.c.hx2) || DEFAULT_INTERVAL_HX;
    s.log.push({ t: s.t, k: "hx", m: "Interval history: " + m });
    advance(ctx, s, 2, true);
    return m;
  }

  function advanceState(s, mins, force) {
    advance(ctx, s, mins, force);
  }

  function nextResultTime(s) {
    let best = null;
    asList(s.orders).forEach((o) => {
      if (!o.x && !o.text && (best === null || o.ready < best)) best = o.ready;
    });
    return best;
  }

  function advanceToNextResult(s) {
    return advanceToNextResultWith(ctx, s);
  }

  function advanceAsNeeded(s) {
    return advanceAsNeededWith(ctx, s);
  }

  function move(s, to) {
    if (s.phase !== "run") return { err: "The case is ending." };
    const allowed = ctx.moves[s.loc] || [];
    if (allowed.indexOf(to) < 0) {
      return { err: "Can't move from " + locLabel(s.loc, ctx.locs) + " to " + locLabel(to, ctx.locs) + "." };
    }
    const from = s.loc;
    s.loc = to;
    s.moves.push({ t: s.t, to: to });
    s.log.push({ t: s.t, k: "move", m: "Patient moved: " + locLabel(from, ctx.locs) + " → " + locLabel(to, ctx.locs) + "." });
    advance(ctx, s, ctx.moveCost[to], true);
    if (to === "home" && s.phase === "run") {
      s.log.push({ t: s.t, k: "sys", m: "Patient is at home. Advance the clock to a follow-up visit, or the case will end." });
    }
    return { ok: true };
  }

  function endNow(s, now) {
    if (!isObj(s) || s.phase !== "run") return;
    s.phase = "final";
    if (s.durationMinutes > 0) {
      const t = now == null ? Date.now() : now;
      const windowMs = ctx.finalPhase * 1000;
      s.finalDeadline = Math.min(s.realDeadline || t + windowMs, t + windowMs);
    }
    s.log.push({ t: s.t, k: "sys", m: "You ended the case. Add or cancel final orders, then enter your diagnosis." });
  }

  function score(s) {
    return scoreFor(ctx, s);
  }

  function finish(s, dx) {
    return finishPlain(s, dx, ctx);
  }

  function review(s) {
    return reviewFor(ctx, s);
  }

  function clockFn(s, at) {
    return clock(s, at);
  }

  function vitalsStringFn(s) {
    return vitStr(s);
  }

  function dxMatchFn(dx, c) {
    return dxMatch(dx, c);
  }

  function remainingSecondsFn(s, now) {
    return remainingSeconds(s, now);
  }

  function ensureFinalDeadlineFn(s, now) {
    if (!isObj(s)) return 0;
    if (s.phase !== "final" || !s.durationMinutes) return s.finalDeadline || 0;
    if (!s.finalDeadline) {
      const t = now == null ? Date.now() : now;
      const windowMs = ctx.finalPhase * 1000;
      s.finalDeadline = Math.min(s.realDeadline || t + windowMs, t + windowMs);
    }
    return s.finalDeadline || 0;
  }

  function enterFinalPhaseFn(s, now) {
    if (!isObj(s) || s.phase !== "run" || !s.durationMinutes) return false;
    const t = now == null ? Date.now() : now;
    if (remainingSecondsFn(s, t) > ctx.finalPhase) return false;
    s.phase = "final";
    if (!s.finalDeadline) {
      const windowMs = ctx.finalPhase * 1000;
      s.finalDeadline = s.realDeadline ? Math.min(s.realDeadline, t + windowMs) : t + windowMs;
    }
    s.log.push({ t: s.t, k: "sys", m: ENDING_MSG });
    return true;
  }

  function expireFinalPhaseFn(s, now) {
    if (!isObj(s) || !s.durationMinutes || s.phase === "done") return null;
    if (s.phase !== "final") return null;
    const t = now == null ? Date.now() : now;
    if (remainingSecondsFn(s, t) > 0) return null;
    return finishPlain(s, s.dx || "", ctx);
  }

  return {
    LOCATIONS: ctx.locs,
    MOVES: ctx.moves,
    MOVE_COST: ctx.moveCost,
    PE_SYSTEMS: ctx.pe.list,
    CATEGORY_LABELS: ctx.cats,
    ROUTES: ctx.routes,
    FINAL_PHASE_MINUTES: ctx.finalPhase,
    O: ctx.O,
    cases: cases,
    caseById(id) {
      for (let i = 0; i < cases.length; i++) if (cases[i] && cases[i].id === id) return cases[i];
      return null;
    },
    start: start,
    searchOrders: searchOrders,
    search: searchOrders,
    alts: alts,
    canOrder: canOrder,
    administrationProfile: administrationProfile,
    order: order,
    cancel: cancel,
    reveal: reveal,
    resultText: resultText,
    exam: exam,
    intervalHx: intervalHx,
    advance: advanceState,
    advanceToNextResult: advanceToNextResult,
    advanceAsNeeded: advanceAsNeeded,
    nextResultTime: nextResultTime,
    move: move,
    endNow: endNow,
    finish: finish,
    score: score,
    review: review,
    clock: clockFn,
    vitalsString: vitalsStringFn,
    dxMatch: dxMatchFn,
    remainingSeconds: remainingSecondsFn,
    enterFinalPhase: enterFinalPhaseFn,
    expireFinalPhase: expireFinalPhaseFn,
    ensureFinalDeadline: ensureFinalDeadlineFn,
    names(ids) {
      return namesFor(ctx, ids);
    },
    placedAt(s, ids) {
      return placedAt(ctx, s, ids);
    },
    completedAt(s, ids) {
      return completedAt(ctx, s, ids);
    },
    groupTime(s, groups) {
      return groupTime(ctx, s, groups);
    },
    condition(s, rule, at) {
      return condition(ctx, s, rule, at);
    },
    historyHx: intervalHx
  };
}

export default createCCSEngine;
