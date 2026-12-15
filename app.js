"use strict";
/* =========================================================
   学習アプリ本体（試験の中身は data/ のファイルにある）
   ========================================================= */
const X = window.EXAM;
const QB = window.QBANK || { mc: [], qa: [] };
const LESSONS = window.LESSONS || [];
document.title = X.appName;

/* ============ 分野・中分類 ============ */
const TOP = {};            // 中分類ID → {name, f(分野ID), cat(大分類名)}
const TOPIC_IDS = [];
const FIELD = {};
for (const f of X.fields) {
  FIELD[f.id] = f;
  for (const c of f.cats) for (const [id, name] of c.subs) { TOP[id] = { id, name, f: f.id, cat: c.name }; TOPIC_IDS.push(id); }
}
const fieldTopics = fid => TOPIC_IDS.filter(t => TOP[t].f === fid);
const MOCK_N = X.fields.reduce((s, f) => s + f.mock, 0);

/* ============ 問題 ============ */
// 4択: [中分類, 問題文, [正解, 誤り, 誤り, 誤り], 解説, タグ]
// 一問一答: [中分類, 答え, 説明文, 補足, タグ]
// ID は中分類ごとの出現順で決まる（途中に挿入・削除しないこと）
const QS = [], QBY = {};
(function () {
  const cnt = {};
  const tagsOf = s => (s || "").split(/[\s,]+/).filter(Boolean);
  for (const r of QB.mc) {
    if (!TOP[r[0]]) { console.warn("未知の中分類", r); continue; }
    const k = r[0] + "m"; cnt[k] = (cnt[k] || 0) + 1;
    const q = { id: r[0] + "-m" + cnt[k], topic: r[0], type: "mc", q: r[1], c: r[2], exp: r[3], tags: tagsOf(r[4]) };
    QS.push(q); QBY[q.id] = q;
  }
  for (const r of QB.qa) {
    if (!TOP[r[0]]) { console.warn("未知の中分類", r); continue; }
    const k = r[0] + "a"; cnt[k] = (cnt[k] || 0) + 1;
    const q = { id: r[0] + "-a" + cnt[k], topic: r[0], type: "qa", term: r[1], q: r[2], exp: r[3] || "", tags: tagsOf(r[4]) };
    QS.push(q); QBY[q.id] = q;
  }
})();
const TYPE_NAME = { mc: "4択", qa: "一問一答" };

/* ============ ユーティリティ ============ */
const $ = s => document.querySelector(s);
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = v => v == null ? "—" : Math.round(v * 100) + "%";
function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function today() { return ymd(new Date()); }
function addDays(s, n) { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); }
function diffDays(a, b) { const p = a.split("-").map(Number), q = b.split("-").map(Number); return Math.round((Date.UTC(q[0], q[1] - 1, q[2]) - Date.UTC(p[0], p[1] - 1, p[2])) / 864e5); }
function jdate(s) { const [, m, d] = s.split("-").map(Number); return m + "/" + d; }
const KANA = ["ア", "イ", "ウ", "エ", "オ", "カ"];

/* ============ 状態と保存 ============ */
const LSKEY = X.id + "-v1";
function fresh() { const t = today(); return { v: 1, start: t, plan: X.planDefault, exam: addDays(t, X.planDefault), qs: {}, days: {}, read: {}, mocks: [], log: {}, tb: {}, sess: [], del: [], timer: null, goal: 90, epoch: Math.random().toString(36).slice(2, 10), epochTs: Date.now(), updatedAt: 0 }; }
function load() { try { const t = localStorage.getItem(LSKEY); if (t) return Object.assign(fresh(), JSON.parse(t)); } catch (e) { } return fresh(); }
const DEVKEY = X.id + "-dev"; let DEV = "local"; try { DEV = localStorage.getItem(DEVKEY); if (!DEV) { DEV = Math.random().toString(36).slice(2, 10); localStorage.setItem(DEVKEY, DEV); } } catch (e) { DEV = "local"; }
let S = load();
function save() { S.updatedAt = Date.now(); try { localStorage.setItem(LSKEY, JSON.stringify(S)); } catch (e) { } if (SY.gist) { clearTimeout(pushTimer); pushTimer = setTimeout(syncNow, 4000); } }
function touchPref() { S.prefTs = Date.now(); }
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function migrate(x) {
  if (!x.epoch) { x.epoch = Math.random().toString(36).slice(2, 10); x.epochTs = 0; }
  x.tb = x.tb || {}; x.sess = x.sess || []; x.del = x.del || []; x.mocks = x.mocks || []; x.qs = x.qs || {}; x.log = x.log || {}; x.read = x.read || {}; x.days = x.days || {};
  if (!x.plan) x.plan = X.planDefault;
  for (const e of x.sess) if (!e.id) e.id = newId();
  return x;
}
S = migrate(S);

/* ============ 同期（GitHub Gist） ============ */
const SYNCKEY = X.id + "-sync", FN = X.id + "-progress.json";
let SY = {}; try { SY = JSON.parse(localStorage.getItem(SYNCKEY) || "{}") || {}; } catch (e) { SY = {}; }
function saveSync() { try { localStorage.setItem(SYNCKEY, JSON.stringify(SY)); } catch (e) { } }
let syncState = SY.gist ? "ok" : "local", syncing = false, syncAgain = false, pushTimer = null, lastPull = 0;
function hhmm(ts) { const d = new Date(ts); return d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0"); }
function syncLabel() { if (!SY.gist) return "この端末に保存"; if (syncState === "sync") return "☁ 同期中…"; if (syncState === "err") return "☁ 同期できませんでした"; return "☁ 同期済み" + (SY.last ? " " + hhmm(SY.last) : ""); }
function setSync(st) { syncState = st; const el = document.getElementById("sync"); if (el) el.textContent = syncLabel(); const m = document.getElementById("sy-status"); if (m) m.textContent = syncDetail(); }
function syncDetail() { return SY.err ? SY.err : (SY.last ? "最終同期 " + jdate(ymd(new Date(SY.last))) + " " + hhmm(SY.last) : ""); }
async function gh(path, opt = {}) {
  const r = await fetch(path.startsWith("http") ? path : "https://api.github.com" + path, Object.assign({}, opt, { cache: "no-store", headers: { Authorization: "Bearer " + SY.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" } }));
  if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; } return r.status === 204 ? null : r.json();
}
function maxMap(a, b) { const m = Object.assign({}, b || {}); for (const k in (a || {})) m[k] = Math.max(m[k] || 0, a[k]); return m; }
function minMap(a, b) { const m = Object.assign({}, b || {}); for (const k in (a || {})) m[k] = m[k] == null ? a[k] : (a[k] < m[k] ? a[k] : m[k]); return m; }
/* 2台の記録を合体する（どちらで解いた分も消えないように） */
function mergeState(a, b) {
  a = migrate(JSON.parse(JSON.stringify(a))); b = migrate(JSON.parse(JSON.stringify(b)));
  if (a.linked && a.epoch !== b.epoch) { return (a.epochTs || 0) > (b.epochTs || 0) ? a : Object.assign(b, { linked: true }); }
  const m = Object.assign({}, b, a);
  const pref = (a.prefTs || 0) >= (b.prefTs || 0) ? a : b;
  for (const k of ["start", "plan", "exam", "booked", "goal", "result", "check", "prefTs"]) m[k] = pref[k];
  m.epoch = b.epoch; m.epochTs = b.epochTs; m.linked = true;
  m.qs = Object.assign({}, b.qs); for (const id in a.qs) { const x = a.qs[id], y = b.qs[id]; m.qs[id] = !y ? x : (qAt(x) >= qAt(y) ? x : y); }
  m.days = {}; if ((a.plan || 0) === (b.plan || 0)) { for (const src of [b.days, a.days]) for (const d in (src || {})) m.days[d] = Object.assign(m.days[d] || {}, src[d]); } else m.days = pref.days || {};
  m.read = Object.assign({}, b.read, a.read);
  m.doneAt = minMap(a.doneAt, b.doneAt); m.doneTs = minMap(a.doneTs, b.doneTs);
  if ((a.plan || 0) !== (b.plan || 0)) { m.doneAt = pref.doneAt || {}; m.doneTs = pref.doneTs || {}; }
  const mk = x => (x.ts || x.date) + "/" + x.total; const ms = new Map(); for (const x of [...(b.mocks || []), ...(a.mocks || [])]) ms.set(mk(x), x); m.mocks = [...ms.values()].sort((x, y) => (x.ts || 0) - (y.ts || 0));
  m.log = maxMap(a.log, b.log);
  m.tb = {}; for (const src of [b.tb, a.tb]) for (const dv in (src || {})) { m.tb[dv] = m.tb[dv] || {}; for (const d in src[dv]) { const cur = m.tb[dv][d]; m.tb[dv][d] = { app: Math.max(cur ? cur.app : 0, src[dv][d].app || 0) }; } }
  m.del = [...new Set([...(a.del || []), ...(b.del || [])])].slice(-500);
  const ss = new Map(); for (const e of [...(b.sess || []), ...(a.sess || [])]) if (!m.del.includes(e.id)) ss.set(e.id, e); m.sess = [...ss.values()].sort((x, y) => (y.d > x.d ? 1 : y.d < x.d ? -1 : 0));
  m.timer = (a.timerTs || 0) >= (b.timerTs || 0) ? a.timer : b.timer; m.timerTs = Math.max(a.timerTs || 0, b.timerTs || 0);
  m.updatedAt = Math.max(a.updatedAt || 0, b.updatedAt || 0);
  return m;
}
function isTyping() { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT"); }
async function syncNow() {
  if (!SY.gist || !SY.token) return; if (syncing) { syncAgain = true; return; }
  syncing = true; clearTimeout(pushTimer); setSync("sync"); lastPull = Date.now();
  try {
    flushApp();
    const g = await gh("/gists/" + SY.gist); const f = g.files && g.files[FN]; let remote = null;
    if (f) { let txt = f.content; if (f.truncated) txt = await (await fetch(f.raw_url, { cache: "no-store" })).text(); try { remote = JSON.parse(txt); } catch (e) { } }
    const before = JSON.stringify(S);
    const merged = remote ? mergeState(S, remote) : Object.assign(S, { linked: true });
    const out = JSON.stringify(merged);
    S = merged; try { localStorage.setItem(LSKEY, out); } catch (e) { }
    if (!remote || out !== JSON.stringify(remote)) await gh("/gists/" + SY.gist, { method: "PATCH", body: JSON.stringify({ files: { [FN]: { content: out } } }) });
    SY.last = Date.now(); SY.err = ""; saveSync(); setSync("ok");
    if (out !== before && !MOCK && !SESSION && !isTyping()) { PLANC = null; render(); }
  } catch (e) {
    SY.err = e.status === 401 ? "トークンが無効か期限切れです。設定から接続し直してください。" : e.status === 404 ? "保存先が見つかりません。接続を解除して、もう一度接続してください。" : "通信できませんでした。電波のよいところで開き直すと同期します。";
    saveSync(); setSync("err");
  }
  syncing = false; if (syncAgain) { syncAgain = false; syncNow(); }
}
async function connectSync(token) {
  SY = { token };
  try {
    const list = await gh("/gists?per_page=100");
    let g = list.find(x => x.files && x.files[FN]);
    if (!g) g = await gh("/gists", { method: "POST", body: JSON.stringify({ description: X.appName + " 学習記録（自動同期用）", public: false, files: { [FN]: { content: JSON.stringify(S) } } }) });
    SY.gist = g.id; saveSync(); await syncNow(); return true;
  } catch (e) { SY = {}; saveSync(); throw e; }
}
document.addEventListener("visibilitychange", () => { if (!SY.gist) return; if (document.visibilityState === "visible") { if (Date.now() - lastPull > 15000) syncNow(); } else if (pushTimer) { syncNow(); } });
setInterval(() => { if (SY.gist && document.visibilityState === "visible" && !syncing) syncNow(); }, 120000);

/* ============ 間隔をあけた復習 ============ */
// 間違い・×は翌日、正解・○は 1→2→4→7→15日後。5回続けて正解で卒業
const IV = [0, 1, 2, 4, 7, 15];
function recordQ(id, ok) { const r = S.qs[id] || { b: 0, c: 0, w: 0, due: today() }; if (ok) { r.c++; r.b = Math.min(5, r.b + 1); } else { r.w++; r.b = 0; } r.due = addDays(today(), ok ? (IV[r.b] || 1) : 1); r.at = Date.now(); r.last = today(); S.qs[id] = r; logOne(); }
function logOne() { const t = today(); S.log[t] = (S.log[t] || 0) + 1; }
function dueList() { const t = today(); return QS.filter(q => S.qs[q.id] && S.qs[q.id].due <= t && S.qs[q.id].b < 5); }
// 弱点＝間違えた・×を付けたことがあり、その後まだ3回続けて正解していない問題
function weakList(mode) { return QS.filter(q => { const r = S.qs[q.id]; return r && r.w > 0 && r.b < 3 && (!mode || q.type === mode); }).sort((a, b) => { const ra = S.qs[a.id], rb = S.qs[b.id]; return (ra.c / (ra.c + ra.w)) - (rb.c / (rb.c + rb.w)) || rb.w - ra.w; }); }
function poolOf(topics, mode) { return QS.filter(q => topics.includes(q.topic) && (!mode || q.type === mode)); }
function pickQs(topics, n, mode) { const pool = poolOf(topics, mode); const un = shuffle(pool.filter(q => !S.qs[q.id])); const seen = shuffle(pool.filter(q => S.qs[q.id])).sort((a, b) => S.qs[a.id].b - S.qs[b.id].b); return un.concat(seen).slice(0, n); }
function accOf(list) { let c = 0, w = 0, seen = 0; for (const q of list) { const r = S.qs[q.id]; if (r) { c += r.c; w += r.w; seen++; } } return { c, w, seen, total: list.length, acc: c + w ? c / (c + w) : null }; }
function topicAcc(t, mode) { return accOf(poolOf([t], mode)); }
function overallAcc() { let c = 0, w = 0; for (const k in S.qs) { c += S.qs[k].c; w += S.qs[k].w; } return c + w ? c / (c + w) : null; }

/* ---- 勉強時間 ---- */
function tday(d) { S.tb = S.tb || {}; const b = S.tb[DEV] = S.tb[DEV] || {}; return b[d] || (b[d] = { app: 0 }); }
function appOf(d) { let t = 0; for (const k in (S.tb || {})) { const x = S.tb[k][d]; if (x) t += x.app || 0; } return t; }
function extOf(d) { return (S.sess || []).filter(e => e.d === d).reduce((a, e) => a + e.sec, 0); }
function secOf(d) { return appOf(d) + extOf(d); }
function runSec() { return S.timer ? Math.max(0, Math.floor((Date.now() - S.timer.at) / 1000)) : 0; }
function todaySec() { return secOf(today()) + runSec() + appAcc; }
function hm(sec) { const m = Math.floor(sec / 60); return m >= 60 ? Math.floor(m / 60) + "時間" + (m % 60 ? m % 60 + "分" : "") : m + "分"; }
function clock(sec) { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60; return h + ":" + String(m).padStart(2, "0") + ":" + String(x).padStart(2, "0"); }
function totalSec() { let t = 0; for (const k in (S.tb || {})) for (const d in S.tb[k]) t += S.tb[k][d].app || 0; for (const e of (S.sess || [])) t += e.sec; return t + runSec(); }
function startTimer2() { if (S.timer) return; S.timer = { at: Date.now() }; S.timerTs = Date.now(); save(); render(); }
function stopTimer2() { if (!S.timer) return; const sec = runSec(); const d = ymd(new Date(S.timer.at)); S.timer = null; S.timerTs = Date.now(); if (sec >= 30) { S.sess.unshift({ id: newId(), d, sec, src: "タイマー" }); } save(); render(); }
function addManual(d, min, memo) { const sec = Math.round(min * 60); if (!(sec > 0)) return; S.sess.unshift({ id: newId(), d, sec, src: "手入力", memo: memo || "" }); save(); }
function delSess(i) { const e = S.sess[i]; if (!e) return; S.del = (S.del || []).concat(e.id); S.sess.splice(i, 1); save(); }
var lastAct = Date.now(), appAcc = 0;
["pointerdown", "keydown", "scroll", "input"].forEach(ev => document.addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true, capture: true }));
function flushApp() { if (appAcc > 0) { tday(today()).app += appAcc; appAcc = 0; try { localStorage.setItem(LSKEY, JSON.stringify(S)); } catch (e) { } } }
setInterval(() => {
  if (document.visibilityState === "visible" && !S.timer && Date.now() - lastAct < 120000) appAcc += 10;
  if (appAcc >= 60) flushApp();
  const el = document.getElementById("today-time"); if (el && !S.timer) el.textContent = hm(todaySec());
}, 10000);
setInterval(() => { if (!S.timer) return; const t = runSec(); document.querySelectorAll("[data-run]").forEach(e => e.textContent = clock(t)); const el = document.getElementById("today-time"); if (el) el.textContent = hm(todaySec()); }, 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushApp(); else lastAct = Date.now(); });
function weekChart() {
  const days = [...Array(7)].map((_, i) => addDays(today(), i - 6)); const W = 320, H = 150, P = 22, bw = 28;
  const vals = days.map(d => { const r = d === today() ? runSec() : 0; return { d, app: (appOf(d) + (d === today() ? appAcc : 0)) / 60, ext: (extOf(d) + r) / 60 }; });
  const goal = S.goal || 90; const mx = Math.max(goal * 1.2, ...vals.map(v => v.app + v.ext), 30);
  const y = v => H - P - (v / mx) * (H - P - 14); const step = (W - 2 * P) / 7;
  let g = `<svg class="spark" style="height:160px" viewBox="0 0 ${W} ${H}" role="img" aria-label="直近7日の勉強時間">`;
  g += `<line x1="${P}" x2="${W - P}" y1="${y(goal)}" y2="${y(goal)}" stroke="var(--stamp)" stroke-dasharray="4 4"/><text x="${W - P}" y="${y(goal) - 4}" text-anchor="end" font-size="10" fill="var(--stamp)">目標 ${goal}分</text>`;
  vals.forEach((v, i) => {
    const x = P + step * i + (step - bw) / 2; const ya = y(v.app), ye = y(v.app + v.ext);
    if (v.app > 0) g += `<rect x="${x}" y="${ya}" width="${bw}" height="${H - P - ya}" rx="3" fill="var(--accent)"/>`;
    if (v.ext > 0) g += `<rect x="${x}" y="${ye}" width="${bw}" height="${ya - ye}" rx="3" fill="var(--blue)"/>`;
    const tot = Math.round(v.app + v.ext); if (tot > 0) g += `<text x="${x + bw / 2}" y="${ye - 4}" text-anchor="middle" font-size="10" fill="var(--ink)" font-family="IBM Plex Mono,monospace">${tot}</text>`;
    g += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="10" fill="${v.d === today() ? "var(--ink)" : "var(--muted)"}" font-weight="${v.d === today() ? 700 : 400}">${v.d === today() ? "今日" : jdate(v.d)}</text>`;
  });
  g += `<line x1="${P}" x2="${W - P}" y1="${H - P}" y2="${H - P}" stroke="var(--rule)"/></svg>`; return g;
}
function streak() { const has = d => S.log[d] || secOf(d) >= 60 || (d === today() && !!S.timer); let n = 0, d = today(); if (!has(d)) d = addDays(d, -1); while (has(d)) { n++; d = addDays(d, -1); } return n; }

/* ============ 学習プラン（日数に合わせて自動で組む） ============ */
let PLANC = null;
function PLAN() { if (!PLANC || PLANC.n !== S.plan) PLANC = { n: S.plan, p: buildPlan(S.plan) }; return PLANC.p; }
function buildPlan(N) {
  const nL = LESSONS.length, out = [];
  let mockN = Math.max(2, Math.min(8, Math.round(N / 12)));
  let L = Math.max(Math.ceil(nL / 2), Math.min(nL + Math.ceil(nL / 3), Math.round(N * 0.5)));
  if (L + mockN * 2 > N) mockN = Math.max(1, Math.floor((N - L) / 2));
  const practice = N - L - mockN * 2;
  const topicsOf = ls => [...new Set(ls.flatMap(l => l.topics))];
  // ① 講義の期間
  if (L >= nL) {
    const R = L - nL; let group = [], done = 0;
    LESSONS.forEach((l, i) => {
      out.push({ t: l.title, k: [["lesson", l.id], ["drill", l.topics, 10]].concat(out.length ? [["review"]] : []) });
      group.push(l);
      const want = Math.floor((i + 1) * R / nL);
      while (done < want) { const tp = topicsOf(group); out.push({ t: "ここまでの復習", k: [["drill", tp, 20], ["review"], ["weak", 10]] }); done++; group = []; }
    });
  } else {
    for (let j = 0; j < L; j++) {
      const ls = LESSONS.slice(Math.floor(j * nL / L), Math.floor((j + 1) * nL / L));
      out.push({ t: ls.map(l => l.title).join("・"), k: ls.map(l => ["lesson", l.id]).concat([["drill", topicsOf(ls), 10 * ls.length]]).concat(j ? [["review"]] : []) });
    }
  }
  // ② 分野別の仕上げ
  for (let j = 0; j < practice; j++) {
    if (j % 4 === 3) { out.push({ t: "弱点つぶし", k: [["weak", 20], ["drill", TOPIC_IDS, 20, "mc"], ["review"]] }); continue; }
    const f = X.fields[(j - Math.floor(j / 4)) % X.fields.length]; const tp = fieldTopics(f.id);
    out.push({ t: f.name + "の仕上げ", k: [["drill", tp, 20, "mc"], ["drill", tp, 20, "qa"], ["review"]] });
  }
  // ③ 模試の期間
  for (let m = 0; m < mockN; m++) {
    const last = m === mockN - 1;
    out.push({ t: last ? "最終模試" : "模試" + (m + 1), k: [["mock"], ["review"]] });
    out.push(last ? { t: "総復習", k: [["review"], ["weak", 20], ["drill", TOPIC_IDS, 30, "qa"]] } : { t: "模試の見直し", k: [["weak", 20], ["review"]] });
  }
  return out.slice(0, N);
}

/* ============ 画面の状態 ============ */
let TAB = "home", VIEW = { name: "home" }, SESSION = null, MOCK = null, RESULT = null, SELDAY = null, CONFIRM = false;
function planLen() { return PLAN().length; }
function calDay() { return Math.min(planLen(), Math.max(1, diffDays(S.start, today()) + 1)); }
function curDay() { const n = planLen(); for (let d = 1; d <= n; d++) { const pr = dayProgress(d); if (pr.n < pr.of) return d; } return n; }
function allDone() { return PLAN().every((_, i) => { const pr = dayProgress(i + 1); return pr.n === pr.of; }); }
function remainDays() { return PLAN().reduce((n, _, i) => { const p = dayProgress(i + 1); return n + (p.n < p.of ? 1 : 0); }, 0); }
function doneToday() { return Object.values(S.doneAt || {}).filter(x => x === today()).length; }
function paceChip() { const diff = (allDone() ? planLen() + 1 : curDay()) - calDay(); if (diff > 0) return `<span class="chip ok">予定より${diff}日先行</span>`; if (diff < 0) return `<span class="chip ng">予定より${-diff}日遅れ</span>`; return `<span class="chip plain">予定どおり</span>`; }
function topicLabel(tp) { if (tp.length === TOPIC_IDS.length) return "総合"; for (const f of X.fields) { const ft = fieldTopics(f.id); if (tp.length === ft.length && ft.every(t => tp.includes(t))) return f.name; } return tp.map(t => TOP[t].name).join("・"); }
function prog(k) { const d = curDay(); if (!PLAN()[d - 1].k.includes(k)) return ""; const [n, need] = taskCount(k, d); return n > 0 && n < need ? `（いま${n}/${need}問）` : ""; }
function taskInfo(k) {
  switch (k[0]) {
    case "lesson": { const l = LESSONS.find(x => x.id === k[1]); return { t: "講義：" + l.title, s: l.sub, btn: "読む" }; }
    case "drill": return { t: (k[3] ? TYPE_NAME[k[3]] : "ドリル") + "：" + topicLabel(k[1]), s: k[2] + "問" + (k[3] ? "" : "（4択・一問一答）") + prog(k), btn: "解く" };
    case "review": { const n = dueList().length; return { t: "今日の復習", s: n ? n + "問が復習のタイミング" : "復習待ちの問題はありません", btn: "復習" }; }
    case "weak": return { t: "弱点問題", s: "間違えた・×を付けた問題から" + k[1] + "問" + prog(k), btn: "解く" };
    case "rand": return { t: "肩ならし 4択" + k[1] + "問", s: "全範囲から・解けるものを確認するだけ", btn: "解く" };
    case "mock": return { t: `模擬試験（${X.mock.minutes}分）`, s: `${MOCK_N}問・${X.mock.max}点満点`, btn: "開始" };
  }
}
function dayProgress(d) { const p = PLAN()[d - 1]; const done = S.days[d] || {}; const n = p.k.filter((k, i) => done[i]).length; return { n, of: p.k.length }; }
/* ---- 進捗の自動判定（どこから解いても、その日のメニューに数える） ---- */
function dayStart(ds) { const [y, m, d] = ds.split("-").map(Number); return new Date(y, m - 1, d).getTime(); }
function sinceTs(d) { if (d <= 1) return 0; if (S.doneTs && S.doneTs[d - 1]) return S.doneTs[d - 1]; if (S.doneAt && S.doneAt[d - 1]) return dayStart(S.doneAt[d - 1]); return 0; }
function qAt(r) { return r.at || (r.last ? dayStart(r.last) + 1 : 0); }
function taskCount(k, d) {
  const t0 = sinceTs(d);
  switch (k[0]) {
    case "drill": { const pool = poolOf(k[1], k[3]); const need = Math.min(k[2], pool.length); const n = pool.filter(q => { const r = S.qs[q.id]; return r && qAt(r) >= t0; }).length; return [n, need]; }
    case "rand": { const pool = poolOf(TOPIC_IDS, "mc"); const n = pool.filter(q => { const r = S.qs[q.id]; return r && qAt(r) >= t0; }).length; return [n, k[1]]; }
    case "weak": { const any = weakList().length > 0; const n = QS.filter(q => { const r = S.qs[q.id]; return r && qAt(r) >= t0 && (!any || r.w > 0); }).length; return [n, k[1]]; }
    case "mock": return [S.mocks.filter(m => (m.ts || dayStart(m.date) + 1) >= t0).length, 1];
    case "lesson": return [S.read[k[1]] ? 1 : 0, 1];
    case "review": return [dueList().length ? 0 : 1, 1];
  }
  return [0, 1];
}
function autoComplete() {
  let changed = false;
  for (let guard = 0; guard < planLen(); guard++) {
    const d = curDay(); const p = PLAN()[d - 1]; const done = S.days[d] || {}; let any = false;
    p.k.forEach((k, i) => { if (done[i]) return; const [n, need] = taskCount(k, d); if (n >= need) { markTask({ d, i }); any = true; } });
    if (!any) break; changed = true; if (curDay() === d) break;
  }
  if (changed) save();
}
function markTask(t) { const d = t.d, i = t.i; S.days[d] = S.days[d] || {}; S.days[d][i] = true; S.doneAt = S.doneAt || {}; if (typeof d !== "number") return; const pr = dayProgress(d); if (pr.n === pr.of && !S.doneAt[d]) { (S.doneTs = S.doneTs || {})[d] = Date.now(); S.doneAt[d] = today(); } }

/* ============ 模試の判定 ============ */
function mockPass(m) { return m.total >= X.mock.passTotal && X.fields.every(f => (m.f[f.id] || 0) >= X.mock.passField); }
function passStreak() { let n = 0; for (let i = S.mocks.length - 1; i >= 0 && mockPass(S.mocks[i]); i--) n++; return n; }
function last3Avg() { const l = S.mocks.slice(-3); if (!l.length) return null; const av = k => Math.round(l.reduce((s, m) => s + (k ? m.f[k] || 0 : m.total), 0) / l.length); const f = {}; for (const x of X.fields) f[x.id] = av(x.id); return { n: l.length, total: av(null), f }; }
// 「3回続けて合格基準を超えたら予約しよう」の声かけ
function bookMsg() {
  if (S.booked || !S.mocks.length) return "";
  const n = passStreak(), need = X.mock.streak;
  if (n >= need) return `模試で${need}回続けて合格基準を超えました。会場が埋まる前に、試験を予約しましょう。`;
  if (n >= 1) return `模試で合格基準を超えました（${n}回連続）。あと${need - n}回続けて超えたら、予約しましょう。`;
  return "";
}
function readiness() {
  const ms = S.mocks, l3 = ms.slice(-3), need = X.mock.streak;
  const mockOk = passStreak() >= need;
  const tps = TOPIC_IDS.map(t => [t, topicAcc(t)]); const weakT = tps.filter(([t, a]) => a.acc == null || a.acc < X.readyAcc || a.seen < Math.min(5, a.total));
  const av = last3Avg();
  const items = [
    { ok: allDone(), t: `${planLen()}日プランを一周`, s: allDone() ? "完了" : "あと" + remainDays() + "日分", fix: null },
    { ok: mockOk, t: `模試で${need}回続けて合格基準を超える`, s: l3.length ? "直近 " + l3.map(m => m.total + (mockPass(m) ? "○" : "×")).join("・") : "まだ受けていません", fix: "mock" },
    { ok: !weakT.length, t: `すべての中分類で正答率${Math.round(X.readyAcc * 100)}%以上`, s: weakT.length ? "足りない中分類：" + weakT.slice(0, 3).map(([t]) => TOP[t].name).join("・") + (weakT.length > 3 ? " ほか" + (weakT.length - 3) : "") : "達成", fix: weakT.length ? "topic:" + weakT[0][0] : null },
    { ok: !!av && av.n >= 3 && av.total >= X.mock.safe, t: `直近3回の模試平均 ${X.mock.safe}点以上（余裕をもって合格）`, s: av ? `直近${av.n}回の平均 ${av.total}点` : "まだ受けていません", fix: "mock" }];
  return { items, n: items.filter(x => x.ok).length, ready: items.every(x => x.ok), mockStarted: ms.length > 0 };
}

/* ============ 本番・前日 ============ */
const PRE_TASKS = [["review"], ["weak", 20]];
const DAY_TASKS = [["rand", 10]];
function readyCard() {
  const r = readiness(); if (curDay() < planLen() * 0.6 && !r.mockStarted && !allDone()) return "";
  const fixBtn = f => { if (!f) return ""; if (f === "mock") return `<button class="go" data-act="mockstart">模試</button>`; const t = f.split(":")[1]; return `<button class="go" data-act="start" data-kind="topic" data-t="${t}">解く</button>`; };
  const bm = bookMsg();
  let head;
  if (r.ready) head = `<div class="row" style="gap:14px;align-items:center;flex-wrap:nowrap"><div class="okstamp">受験<br>OK</div><div style="flex:1;min-width:0"><h2>受験して大丈夫です</h2><p class="small">${S.booked ? "試験日まで、復習と模試で実力をキープしましょう。" : "いちばん近い空いている日を予約しましょう。予約したら、設定で試験日を入れてください。"}</p></div></div>${S.booked ? "" : `<button class="btn block" data-act="settings">予約した試験日を入れる</button>`}`;
  else head = `<div><div class="eyebrow">受験判定</div><h2>あと${r.items.length - r.n}つで受験OK</h2>${bm ? `<p class="note" style="margin-top:6px">${bm}</p>` : ""}</div>`;
  return `<div class="sheet stack">${head}<div>${r.items.map(x => `<div class="task${x.ok ? " done" : ""}"><div class="box">${x.ok ? "✓" : ""}</div><div class="tt"><b>${x.t}</b><span>${x.s}</span></div>${x.ok ? "" : fixBtn(x.fix)}</div>`).join("")}</div></div>`;
}
function examCard() {
  if (!S.booked) return ""; const left = diffDays(today(), S.exam);
  if (left < 0 || left > 7) {
    if (left < 0 && !S.result) return `<div class="sheet stack"><div class="eyebrow">試験おつかれさまでした</div><h2>結果はどうでしたか？</h2><div class="row"><button class="btn" data-act="res" data-r="pass">合格した</button><button class="btn line" data-act="res" data-r="fail">不合格だった</button></div></div>`;
    if (S.result === "pass") return `<div class="sheet result" style="min-height:130px"><div class="eyebrow">${X.name}</div><h2 style="margin-top:6px">合格おめでとうございます</h2><p class="small muted" style="margin-top:4px;max-width:60%">累計 ${hm(totalSec())} の勉強でした。</p><div class="hanko">合格</div></div>`;
    if (S.result === "fail") return `<div class="sheet stack"><h2>次で取り返しましょう</h2><p class="small">${X.failTip}</p><div class="row"><button class="btn" data-act="start" data-kind="weak">弱点問題</button><button class="btn line" data-act="settings">次の試験日を入れる</button></div></div>`;
    if (left > 7) return `<div class="sheet row between"><div><div class="eyebrow">予約済み</div><b>本番まであと${left}日（${jdate(S.exam)}）</b></div></div>`;
    return "";
  }
  const ck = S.check && S.check[S.exam] || {};
  const tasks = (list, key) => list.map((k, i) => { const ti = taskInfo(k); const ok = !!(S.days[key] || {})[i]; return `<div class="task${ok ? " done" : ""}"><div class="box">${ok ? "✓" : ""}</div><div class="tt"><b>${ti.t}</b><span>${ti.s}</span></div><button class="go" data-act="xtask" data-key="${key}" data-set="${list === PRE_TASKS ? "pre" : "day"}" data-i="${i}">${ok ? "もう一度" : ti.btn}</button></div>`; }).join("");
  const bring = `<h3 style="margin-top:6px">持ち物チェック</h3>${X.bring.map((b, i) => `<button class="task${ck[i] ? " done" : ""}" style="width:100%;text-align:left" data-act="bring" data-i="${i}"><span class="box">${ck[i] ? "✓" : ""}</span><span class="tt"><b>${b}</b></span></button>`).join("")}`;
  if (left === 0) return `<div class="sheet stack" style="border:2px solid var(--stamp)"><div class="eyebrow" style="color:var(--stamp)">今日は本番</div><h2>落ち着いていけば大丈夫</h2><p class="small">${X.dayTip}</p><div>${tasks(DAY_TASKS, "day-" + S.exam)}</div>${bring}</div>`;
  if (left === 1) return `<div class="sheet stack" style="border:2px solid var(--accent)"><div class="eyebrow">明日は本番（${jdate(S.exam)}）</div><h2>前日のメニュー</h2><p class="small">${X.preTip}</p><div>${tasks(PRE_TASKS, "pre-" + S.exam)}</div>${bring}</div>`;
  const remain = remainDays();
  return `<div class="sheet stack"><div class="eyebrow">本番まであと${left}日（${jdate(S.exam)}）</div>${remain > left - 1 ? `<p class="small">プランが残り${remain}日分あります。前日までに終えるには1日${Math.ceil(remain / Math.max(1, left - 1))}日分のペースです。終わらなくても、模試と弱点問題を優先すれば大丈夫です。</p>` : `<p class="small">プランは前日までに終わるペースです。空いた日は模試と「弱点問題」で仕上げましょう。</p>`}<div class="row"><button class="btn sub" data-act="mockstart">模試を受ける</button><button class="btn line" data-act="start" data-kind="weak">弱点問題</button></div></div>`;
}
function timeCard() {
  const sec = todaySec(), goal = (S.goal || 90) * 60; const pc = Math.min(1, sec / goal);
  return `<div class="sheet tcard"><div class="row between"><div><div class="eyebrow">今日の勉強時間</div><div class="tbig"><span id="today-time">${hm(sec)}</span><small> / 目標${hm(goal)}</small></div></div>${S.timer ? `<button class="btn timer" data-act="tstop">停止 <span class="num" data-run>${clock(runSec())}</span></button>` : `<button class="btn timer" data-act="tstart">▶ タイマー</button>`}</div>
  <div class="meter"><i style="width:${pc * 100}%"></i></div>
  <p class="small muted">アプリを使っている時間は自動で記録されます。参考書や動画で勉強するときはタイマーを使うか、成績タブから手で追加してください。</p></div>`;
}

/* ============ 描画 ============ */
function render() {
  autoComplete();
  document.body.classList.toggle("mocking", !!MOCK && VIEW.name === "mock-run");
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === TAB));
  $("#tabs").hidden = VIEW.name === "session" || VIEW.name === "mock-run";
  const fn = { home: vHome, learn: vLearn, lesson: vLesson, drill: vDrill, session: vSession, mock: vMock, "mock-run": vMockRun, result: vResult, stats: vStats, settings: vSettings }[VIEW.name] || vHome;
  $("#view").innerHTML = (S.timer && VIEW.name !== "home" && VIEW.name !== "mock-run" ? `<div class="runbar"><span>⏱ 勉強中</span><span class="num" data-run>${clock(runSec())}</span><button data-act="tstop">停止</button></div>` : "") + fn();
  if (VIEW.name === "mock-run") { tick(); const c = document.querySelector(".qnav .cur"); if (c) c.scrollIntoView({ block: "nearest", inline: "center" }); }
}
function go(name, params = {}) { VIEW = Object.assign({ name }, params); render(); window.scrollTo(0, 0); }

function vHome() {
  const P = PLAN(), N = P.length, d = curDay(), sd = SELDAY || d, p = P[sd - 1], done = S.days[sd] || {};
  const left = diffDays(today(), S.exam); const acc = overallAcc(); const last = S.mocks[S.mocks.length - 1];
  const tot = P.reduce((s, _, i) => s + dayProgress(i + 1).n, 0), of = P.reduce((s, x) => s + x.k.length, 0);
  return `<div class="stack" style="gap:16px">
  <div class="topbar"><div><div class="eyebrow">合格まで${N}日プラン</div><div class="daybig">${allDone() ? "完走" : "Day " + d}<small>/${N}</small></div></div>
  <div style="text-align:right"><div class="eyebrow">${S.booked ? "予約済み" : "目標"} ${jdate(S.exam)}</div><div class="num" style="font-size:20px;font-weight:600">${left >= 0 ? "あと" + left + "日" : "終了"}</div><div class="sync" id="sync">${syncLabel()}</div></div></div>
  <div class="row">${paceChip()}${doneToday() ? `<span class="chip">今日 ${doneToday()}日分クリア</span>` : ""}</div>
  <div class="meter" title="全体の進み具合"><i style="width:${Math.round(tot / of * 100)}%"></i></div>
  <div class="stats3"><div class="stat"><b>${pct(acc)}</b><span>正答率</span></div><div class="stat"><b>${dueList().length}</b><span>今日の復習</span></div><div class="stat"><b>${last ? last.total : "—"}</b><span>直近の模試</span></div></div>
  ${examCard()}
  ${timeCard()}
  ${readyCard()}
  <div class="sheet"><div class="row between"><div><div class="eyebrow">${sd === d ? "今日やること" : "Day " + sd + " のメニュー"}</div><h2>Day ${sd}　${esc(p.t)}</h2></div>${sd !== d ? `<button class="ghost small" data-act="selday" data-d="${d}">次のメニューへ</button>` : ""}</div>
  ${sd === d && d > 1 && S.doneAt && S.doneAt[d - 1] === today() && dayProgress(d).n === 0 ? `<p class="note" style="margin-top:6px">Day ${d - 1} を完了しました。余裕があればこのまま Day ${d} へ進めます。今日はここまででも大丈夫です。</p>` : ""}<div style="margin-top:6px">${p.k.map((k, i) => { const ti = taskInfo(k); const ok = !!done[i]; return `<div class="task${ok ? " done" : ""}"><div class="box">${ok ? "✓" : ""}</div><div class="tt"><b>${esc(ti.t)}</b><span>${ti.s}</span></div><button class="go" data-act="task" data-d="${sd}" data-i="${i}">${ok ? "もう一度" : ti.btn}</button></div>`; }).join("")}</div></div>
  <div class="sheet"><div class="row between" style="margin-bottom:10px"><h3>${N}日カレンダー</h3><span class="small muted">日付は目安・赤丸＝模試</span></div><div class="cal">${P.map((x, i) => { const n = i + 1, pr = dayProgress(n); const cls = [pr.n === pr.of ? "full" : pr.n ? "part" : "", n === d && !allDone() ? "today" : "", n === sd ? "sel" : "", x.k.some(k => k[0] === "mock") ? "mock" : ""].join(" "); return `<button class="${cls}" data-act="selday" data-d="${n}" aria-label="Day ${n} ${esc(x.t)}">${n}<small>${jdate(addDays(S.start, i))}</small></button>`; }).join("")}</div></div>
  <div class="row"><span class="chip plain">連続学習 ${streak()}日</span><span class="chip plain">今日 ${S.log[today()] || 0}問</span><button class="ghost small" data-act="settings" style="margin-left:auto">設定</button></div>
  </div>`;
}

/* ---- 講義 ---- */
function vLearn() {
  let h = `<div class="stack" style="gap:14px"><div><div class="eyebrow">講義</div><h1>${LESSONS.length}の単元で全範囲</h1><p class="muted small" style="margin-top:4px">シラバスの中分類ごとに1単元。1単元は数分で読めます。読み終えたら、その単元の確認問題へ進めます。</p></div>`;
  for (const f of X.fields) {
    h += `<div class="sheet" style="padding:4px 16px 8px"><div class="ghead">${f.name}</div>`;
    for (const c of f.cats) {
      h += `<div class="small muted" style="padding:6px 0 0">${c.name}</div>`;
      for (const [tid] of c.subs) for (const l of LESSONS.filter(x => x.topics[0] === tid)) {
        const i = LESSONS.indexOf(l); const nq = poolOf(l.topics).length;
        h += `<button class="unit${S.read[l.id] ? " read" : ""}" data-act="lesson" data-id="${l.id}"><span class="n">${i + 1}</span><span class="tt"><b>${esc(l.title)}</b><span>${esc(l.sub)}${nq ? "・問題 " + nq + "問" : ""}</span></span></button>`;
      }
    }
    h += `</div>`;
  }
  return h + `</div>`;
}
function vLesson() {
  const l = LESSONS.find(x => x.id === VIEW.id), i = LESSONS.indexOf(l);
  const nm = poolOf(l.topics, "mc").length, na = poolOf(l.topics, "qa").length; const t = TOP[l.topics[0]];
  return `<div class="stack" style="gap:14px"><button class="ghost small" data-act="tab" data-tab="learn" style="align-self:flex-start">← 講義一覧</button>
  <div><div class="eyebrow">単元 ${i + 1} / ${LESSONS.length}・${FIELD[t.f].name}・${t.cat}</div><h1>${esc(l.title)}</h1><p class="muted">${esc(l.sub)}</p></div>
  <div class="sheet lesson">${l.body}</div>
  <div class="stack">${S.read[l.id] ? `<span class="chip ok" style="align-self:flex-start">読了済み</span>` : `<button class="btn block" data-act="read" data-id="${l.id}">読み終わった</button>`}
  ${nm ? `<button class="btn sub block" data-act="ldrill" data-id="${l.id}" data-mode="mc">確認問題：4択（${nm}問）</button>` : ""}
  ${na ? `<button class="btn sub block" data-act="ldrill" data-id="${l.id}" data-mode="qa">確認問題：一問一答（${na}問）</button>` : ""}
  ${LESSONS[i + 1] ? `<button class="btn line block" data-act="lesson" data-id="${LESSONS[i + 1].id}">次の単元：${esc(LESSONS[i + 1].title)}</button>` : ""}</div></div>`;
}

/* ---- ドリル ---- */
function vDrill() {
  const due = dueList().length, weak = weakList().length, wm = weakList("mc").length, wa = weakList("qa").length;
  const nm = QS.filter(q => q.type === "mc").length, na = QS.length - nm;
  let h = `<div class="stack" style="gap:14px"><div><div class="eyebrow">ドリル</div><h1>解いて覚える</h1><p class="muted small" style="margin-top:4px">4択 ${nm}問・一問一答 ${na}問。間違えた問題は翌日、正解した問題は間隔をあけて「今日の復習」に出ます。</p></div>
  <div class="sheet stack"><div class="row between"><div><h3>今日の復習</h3><p class="small muted">${due}問</p></div><button class="go" data-act="start" data-kind="review" ${due ? "" : "disabled"}>開始</button></div>
  <div style="border-top:1px solid var(--rule);padding-top:12px" class="stack"><div><h3>弱点問題</h3><p class="small muted">間違えた・×を付けた問題 ${weak}問（3回続けて正解すると外れます）</p></div>
  <div class="row"><button class="go" data-act="start" data-kind="weak" ${weak ? "" : "disabled"}>まとめて</button><button class="go" data-act="start" data-kind="weak" data-mode="mc" ${wm ? "" : "disabled"}>4択 ${wm}</button><button class="go" data-act="start" data-kind="weak" data-mode="qa" ${wa ? "" : "disabled"}>一問一答 ${wa}</button></div></div></div>
  <div class="sheet stack"><div class="row between"><div><h3>総合</h3><p class="small muted">全範囲からランダムに20問</p></div><div class="row"><button class="go sm" data-act="start" data-kind="all" data-mode="mc">4択</button><button class="go sm" data-act="start" data-kind="all" data-mode="qa">一問一答</button></div></div></div>`;
  for (const f of X.fields) {
    const fa = accOf(poolOf(fieldTopics(f.id)));
    h += `<details class="sheet fld"${VIEW.open === f.id ? " open" : ""} data-f="${f.id}"><summary><div><h3>${f.name}</h3><p class="small muted">${fa.seen}/${fa.total}問挑戦・正答率 ${pct(fa.acc)}</p></div></summary>
    <div class="row" style="margin-top:10px"><span class="small muted" style="flex:1">${f.name}から20問</span><button class="go sm" data-act="start" data-kind="field" data-f="${f.id}" data-mode="mc">4択</button><button class="go sm" data-act="start" data-kind="field" data-f="${f.id}" data-mode="qa">一問一答</button></div>`;
    for (const c of f.cats) {
      h += `<div class="ghead">${c.name}</div>`;
      for (const [tid, name] of c.subs) {
        const a = topicAcc(tid), m = poolOf([tid], "mc").length, q = poolOf([tid], "qa").length;
        h += `<div class="topic"><div class="tt"><b>${name}</b><span>${a.seen}/${a.total}問・正答率 ${pct(a.acc)}</span></div><button class="go sm" data-act="start" data-kind="topic" data-t="${tid}" data-mode="mc" ${m ? "" : "disabled"}>4択</button><button class="go sm" data-act="start" data-kind="topic" data-t="${tid}" data-mode="qa" ${q ? "" : "disabled"}>一問一答</button></div>`;
      }
    }
    h += `</details>`;
  }
  return h + `</div>`;
}

/* ---- 1問ずつ解くセッション ---- */
function startSession(kind, opt = {}) {
  let items = [], title = "", mode = opt.mode;
  if (kind === "drill" || kind === "topic") { const tp = opt.topics || [opt.t]; items = pickQs(tp, opt.n || 10, mode); title = (mode ? TYPE_NAME[mode] : "ドリル") + "：" + topicLabel(tp); }
  else if (kind === "field") { items = pickQs(fieldTopics(opt.f), 20, mode); title = TYPE_NAME[mode] + "：" + FIELD[opt.f].name; }
  else if (kind === "all") { items = pickQs(TOPIC_IDS, opt.n || 20, mode); title = TYPE_NAME[mode] + "：総合"; }
  else if (kind === "review") { items = shuffle(dueList()).slice(0, opt.n || 40); title = "今日の復習"; }
  else if (kind === "weak") { items = shuffle(weakList(mode).slice(0, opt.n || 20)); title = "弱点問題" + (mode ? "（" + TYPE_NAME[mode] + "）" : ""); }
  else if (kind === "rand") { items = pickQs(TOPIC_IDS, opt.n || 10, "mc"); title = "肩ならし"; }
  if (!items.length) { SESSION = null; return false; }
  items = items.map(q => ({ q, perm: q.type === "mc" ? shuffle([0, 1, 2, 3].slice(0, q.c.length)) : null }));
  SESSION = { title, items, i: 0, ok: 0, task: opt.task || null, graded: false, shown: false }; go("session"); return true;
}
function tagChips(q) { return q.tags.map(t => `<span class="chip warn">${X.tags[t] || t}</span>`).join(""); }
function choicesHTML(q, perm, sel, graded, act) {
  return `<div class="choices">${perm.map((ci, k) => { let cl = "choice"; if (graded) { if (ci === 0) cl += " right"; else if (k === sel) cl += " wrong"; } else if (k === sel) cl += " on"; return `<button class="${cl}" data-act="${act}" data-k="${k}" ${graded ? "disabled" : ""}><span class="k">${KANA[k]}</span><span>${esc(q.c[ci])}</span></button>`; }).join("")}</div>`;
}
function rightKana(perm) { return KANA[perm.indexOf(0)]; }
function vSession() {
  const s = SESSION; const it = s.items[s.i]; if (!it) return vSessionDone();
  const q = it.q, r = S.qs[q.id];
  let h = `<div class="stack" style="gap:14px"><div class="progress"><button class="ghost small" data-act="quit">✕ 中断</button><div class="meter"><i style="width:${s.i / s.items.length * 100}%"></i></div><span class="num small">${s.i + 1}/${s.items.length}</span></div><div class="eyebrow">${esc(s.title)}</div>`;
  h += `<div class="row"><span class="chip">${TOP[q.topic].name}</span><span class="chip plain">${TYPE_NAME[q.type]}</span>${tagChips(q)}${r ? `<span class="chip plain">${r.c}○ / ${r.w}×</span>` : `<span class="chip plain">初めて</span>`}</div>`;
  if (q.type === "mc") {
    h += `<div class="sheet stack"><p class="qtext">${esc(q.q)}</p></div>${choicesHTML(q, it.perm, it.sel, s.graded, "choose")}`;
    if (!s.graded) h += `<button class="ghost small" data-act="giveup" style="align-self:center">わからない（解説を見る）</button>`;
    else h += `<div class="fb ${it.ok ? "ok" : "ng"}"><div class="verdict">${it.ok ? "正解" : "不正解"}　<span class="small" style="font-weight:700">正解は ${rightKana(it.perm)}</span></div><p class="exp">${esc(q.exp)}</p></div><button class="btn block" data-act="next">${s.i + 1 < s.items.length ? "次の問題" : "結果を見る"}</button>`;
  } else {
    h += `<div class="sheet stack"><p class="small muted">この説明に当てはまる用語は？</p><p class="qtext">${esc(q.q)}</p></div>`;
    if (!s.shown) h += `<p class="small muted" style="text-align:center">答えを思い浮かべてから、タップしてください</p><button class="btn block" data-act="reveal">答えを見る</button>`;
    else {
      h += `<div class="sheet stack qa-card"><p class="small muted">答え</p><p class="term">${esc(q.term)}</p>${q.exp ? `<p class="exp" style="text-align:left">${esc(q.exp)}</p>` : ""}</div>`;
      if (!s.graded) h += `<p class="small muted" style="text-align:center">思い浮かべた答えは合っていましたか？</p><div class="row" style="flex-wrap:nowrap"><button class="btn okb" style="flex:1" data-act="self" data-ok="1">○ 合っていた</button><button class="btn ngb" style="flex:1" data-act="self" data-ok="0">× 違った</button></div>`;
      else h += `<div class="fb ${it.ok ? "ok" : "ng"}"><div class="verdict">${it.ok ? "○ 覚えていた" : "× 復習に回します"}</div></div><button class="btn block" data-act="next">${s.i + 1 < s.items.length ? "次の問題" : "結果を見る"}</button>`;
    }
  }
  return h + "</div>";
}
function vSessionDone() {
  const s = SESSION; const n = s.items.length;
  let h = `<div class="stack" style="gap:14px"><div class="eyebrow">${esc(s.title)}</div><h1>おつかれさまでした</h1>`;
  h += `<div class="sheet result"><div class="score">${s.ok}<small> / ${n}問 ○</small></div><div class="meter" style="margin-top:12px"><i style="width:${s.ok / n * 100}%"></i></div></div>`;
  const wrong = s.items.filter(x => !x.ok);
  if (wrong.length) h += `<div class="sheet"><h3>間違えた・×の問題</h3>${wrong.map(x => reviewItem(x.q, x.perm, x.sel, false)).join("")}<p class="small muted" style="margin-top:8px">これらは明日の「今日の復習」と「弱点問題」に出ます。</p></div>`;
  h += `<button class="btn block" data-act="finish">ホームへ戻る</button></div>`; return h;
}
function reviewItem(q, perm, sel, ok, no) {
  const head = q.type === "mc" ? esc(q.q) : esc(q.q);
  let body;
  if (q.type === "mc") body = `<div style="margin-top:8px">${choicesHTML(q, perm, sel, true, "none")}</div>${sel == null ? `<p class="small" style="margin-top:6px">未解答</p>` : ""}`;
  else body = `<p style="margin-top:6px"><b>答え：${esc(q.term)}</b></p>`;
  return `<details class="rv"><summary><span class="chip ${ok ? "ok" : "ng"}">${ok ? "○" : "✗"}</span><span class="small">${no != null ? `<b class="num">(${no})</b> ` : ""}${head}</span></summary>${body}<p class="exp small" style="margin-top:8px">${esc(q.exp)}</p></details>`;
}

/* ---- 模試 ---- */
function spread(pool, n) {
  const by = {}; for (const q of shuffle(pool)) (by[q.topic] = by[q.topic] || []).push(q);
  const keys = shuffle(Object.keys(by)); const out = [];
  while (out.length < n && keys.some(k => by[k].length)) for (const k of keys) { if (out.length >= n) break; if (by[k].length) out.push(by[k].pop()); }
  return out;
}
function mockQs() {
  const mc = QS.filter(q => q.type === "mc"); const out = [];
  for (const f of X.fields) out.push(...shuffle(spread(mc.filter(q => TOP[q.topic].f === f.id), f.mock)));
  if (out.length < MOCK_N) { const rest = shuffle(mc.filter(q => !out.includes(q))).slice(0, MOCK_N - out.length); out.push(...rest); }
  // 本試験と同じく分野の順に並べる
  const order = X.fields.map(f => f.id); return out.sort((a, b) => order.indexOf(TOP[a.topic].f) - order.indexOf(TOP[b.topic].f));
}
function vMock() {
  const ms = S.mocks; const best = ms.length ? Math.max(...ms.map(m => m.total)) : null; const saved = loadMock(); const bm = bookMsg();
  let h = `<div class="stack" style="gap:14px"><div><div class="eyebrow">模擬試験</div><h1>本番と同じ${MOCK_N}問・${X.mock.minutes}分</h1><p class="muted small" style="margin-top:4px">${X.fields.map(f => f.name + f.mock + "問").join("、")}。${X.mock.max}点満点で、総合${X.mock.passTotal}点以上かつ各分野${X.mock.passField}点以上で合格。毎回問題が変わります。</p></div>`;
  if (bm) h += `<p class="note">${bm}</p>`;
  if (saved) h += `<div class="sheet stack"><h3>受験中の模試があります</h3><p class="small muted">残り時間 ${fmtTime(Math.max(0, saved.end - Date.now()))}・解答済み ${Object.keys(saved.ans || {}).length}/${saved.ids.length}問</p><button class="btn block" data-act="resume">続きから再開</button></div>`;
  h += saved ? `<button class="btn line block" data-act="mockstart" data-force="1">新しく始める（受験中の模試は破棄）</button>` : `<button class="btn block" data-act="mockstart">模試を始める</button>`;
  h += `<div class="sheet"><div class="row between"><h3>受験履歴</h3><span class="small muted">${ms.length}回・最高${best ?? "—"}点</span></div>${ms.length ? trend(ms) + ms.slice().reverse().map(m => `<div class="task"><div class="tt"><b>${m.total}点 ${mockPass(m) ? '<span class="chip ok">合格</span>' : '<span class="chip ng">不合格</span>'}</b><span>${jdate(m.date)}・${X.fields.map(f => f.name.replace("系", "") + " " + m.f[f.id]).join("・")}・${Math.round(m.secs / 60)}分</span></div></div>`).join("") : `<div class="empty">まだ受験していません。プランの後半で、何回か受ける計画です。</div>`}</div></div>`;
  return h;
}
function trend(ms) {
  const W = 320, H = 130, P = 26, MX = X.mock.max; const pts = ms.slice(-10); const x = i => P + (pts.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (pts.length - 1)); const y = v => H - P / 1.5 - (v / MX) * (H - P * 1.4);
  let s = `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="模試の得点推移"><line x1="${P}" x2="${W - P}" y1="${y(X.mock.passTotal)}" y2="${y(X.mock.passTotal)}" stroke="var(--stamp)" stroke-dasharray="4 4" stroke-width="1"/><text x="${W - P}" y="${y(X.mock.passTotal) - 4}" text-anchor="end" font-size="10" fill="var(--stamp)">合格 ${X.mock.passTotal}</text>`;
  s += `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${pts.map((m, i) => x(i) + "," + y(m.total)).join(" ")}"/>`;
  s += pts.map((m, i) => `<circle cx="${x(i)}" cy="${y(m.total)}" r="${i === pts.length - 1 ? 5 : 3.5}" fill="${mockPass(m) ? "var(--accent)" : "var(--card)"}" stroke="var(--accent)" stroke-width="2"/><text x="${x(i)}" y="${y(m.total) - 9}" text-anchor="middle" font-size="10" fill="var(--ink)" font-family="IBM Plex Mono,monospace">${m.total}</text>`).join("");
  return s + "</svg>";
}
const MKEY = X.id + "-mock-v1";
function saveMock() { if (!MOCK) return; try { localStorage.setItem(MKEY, JSON.stringify(MOCK)); } catch (e) { } }
function loadMock() { try { const t = localStorage.getItem(MKEY); if (!t) return null; const m = JSON.parse(t); if (!m.ids || m.ids.some(id => !QBY[id])) return null; return m; } catch (e) { return null; } }
function clearMock() { try { localStorage.removeItem(MKEY); } catch (e) { } }
function resumeMock() { const m = loadMock(); if (!m) { clearMock(); render(); return; } MOCK = m; startTimer(); go("mock-run"); }
function startMock(task) {
  const qs = mockQs();
  MOCK = { ids: qs.map(q => q.id), perm: qs.map(q => shuffle([0, 1, 2, 3].slice(0, q.c.length))), ans: {}, flag: {}, start: Date.now(), end: Date.now() + X.mock.minutes * 60 * 1000, cur: 0, task: task || null };
  CONFIRM = false; saveMock(); startTimer(); go("mock-run");
}
let TIMER = null;
function startTimer() { clearInterval(TIMER); TIMER = setInterval(tick, 1000); }
function fmtTime(ms) { const s = Math.ceil(ms / 1000); const h = Math.floor(s / 3600); return (h ? h + ":" + String(Math.floor(s % 3600 / 60)).padStart(2, "0") : Math.floor(s / 60)) + ":" + String(s % 60).padStart(2, "0"); }
function tick() { if (!MOCK) return; const left = MOCK.end - Date.now(); const el = $("#timer"); if (el) { el.textContent = fmtTime(Math.max(0, left)); el.classList.toggle("low", left < 10 * 60 * 1000); } if (left <= 0) { clearInterval(TIMER); gradeMock(); } }
function vMockRun() {
  const m = MOCK, n = m.ids.length, i = m.cur, q = QBY[m.ids[i]];
  const unans = m.ids.filter((_, k) => m.ans[k] == null).length, flags = Object.keys(m.flag).filter(k => m.flag[k]);
  const navs = m.ids.map((_, k) => `<button class="${k === i ? "cur" : m.ans[k] != null ? "filled" : ""}${m.flag[k] ? " flag" : ""}" data-act="mnav" data-i="${k}">${k + 1}</button>`).join("");
  let h = `<div class="mockbar"><div class="row between"><span class="eyebrow">模擬試験</span><span class="timer num" id="timer">${fmtTime(Math.max(0, m.end - Date.now()))}</span><button class="go" data-act="msubmit">採点</button></div><div class="qnav">${navs}</div></div><div class="stack" style="gap:14px;margin-top:14px">`;
  if (CONFIRM) h += `<div class="confirm"><b>採点しますか？</b><p class="small">未解答 ${unans}問・見直しの印 ${flags.length}問。採点後は答えを変えられません。</p>${flags.length ? `<div class="row">${flags.slice(0, 12).map(k => `<button class="go sm" data-act="mnav" data-i="${k}">問${+k + 1}</button>`).join("")}</div>` : ""}<div class="row"><button class="btn danger" data-act="mgrade">採点する</button><button class="btn line" data-act="mcancel">戻る</button></div></div>`;
  h += `<div class="row between"><b>問${i + 1} <span class="small muted">/ ${n}</span></b><button class="flagbtn${m.flag[i] ? " on" : ""}" data-act="mflag">${m.flag[i] ? "★ 見直す" : "☆ 見直す"}</button></div>`;
  h += `<div class="sheet"><p class="qtext">${esc(q.q)}</p></div>${choicesHTML(q, m.perm[i], m.ans[i], false, "mpick")}`;
  h += `<div class="row between">${i > 0 ? `<button class="btn line" data-act="mnav" data-i="${i - 1}">← 前へ</button>` : "<span></span>"}${i + 1 < n ? `<button class="btn sub" data-act="mnav" data-i="${i + 1}">次へ →</button>` : `<button class="btn" data-act="msubmit">採点へ進む</button>`}</div>`;
  return h + "</div>";
}
function gradeMock() {
  const m = MOCK; if (!m) return; clearInterval(TIMER);
  const cnt = {}; for (const f of X.fields) cnt[f.id] = [0, 0];
  const qr = m.ids.map((id, k) => { const q = QBY[id]; const sel = m.ans[k]; const ok = sel != null && m.perm[k][sel] === 0; recordQ(id, ok); const c = cnt[TOP[q.topic].f]; c[1]++; if (ok) c[0]++; return { id, ok, sel, perm: m.perm[k] }; });
  const right = qr.filter(x => x.ok).length;
  const f = {}; for (const k in cnt) f[k] = cnt[k][1] ? Math.round(cnt[k][0] / cnt[k][1] * X.mock.max) : 0;
  const rec = { date: today(), ts: Date.now(), n: qr.length, c: right, total: Math.round(right / qr.length * X.mock.max), f, fc: cnt, secs: Math.round((Math.min(Date.now(), m.end) - m.start) / 1000) };
  S.mocks.push(rec); if (m.task) markTask(m.task); save();
  RESULT = { qr, rec, all: false }; MOCK = null; SELDAY = null; CONFIRM = false; clearMock(); TAB = "mock"; go("result");
}
function vResult() {
  const r = RESULT; if (!r) return vMock(); const { qr, rec } = r; const pass = mockPass(rec); const MX = X.mock.max;
  const bar = (lab, v, line) => { const pc = v / MX; return `<div class="bar"><span>${lab}</span><div class="meter"><i class="${v < line ? "lo" : v < line + 100 ? "mid" : ""}" style="width:${pc * 100}%"></i><u style="left:${line / MX * 100}%"></u></div><span class="num" style="text-align:right">${v}</span></div>`; };
  let why = ""; if (!pass) { const bad = X.fields.filter(f => rec.f[f.id] < X.mock.passField); why = rec.total < X.mock.passTotal ? `総合が${X.mock.passTotal}点に${X.mock.passTotal - rec.total}点足りません。` : ""; if (bad.length) why += bad.map(f => f.name).join("・") + `が${X.mock.passField}点に届いていません。`; }
  const bm = bookMsg();
  const list = r.all ? qr : qr.filter(x => !x.ok);
  return `<div class="stack" style="gap:14px"><div class="sheet result"><div class="eyebrow">模擬試験の結果</div><div class="score" style="margin-top:8px">${rec.total}<small> / ${MX}</small></div><p class="small muted" style="margin-top:6px">${rec.n}問中${rec.c}問正解・${Math.round(rec.secs / 60)}分で解答</p><div class="hanko${pass ? "" : " fail"}">${pass ? "合格" : "不合格"}</div>
  <div class="stack" style="gap:6px;margin-top:16px">${bar("総合", rec.total, X.mock.passTotal)}${X.fields.map(f => bar(f.name, rec.f[f.id], X.mock.passField)).join("")}</div>
  <p class="small muted" style="margin-top:8px">縦線は合格基準（総合${X.mock.passTotal}点・各分野${X.mock.passField}点）</p>${why ? `<p class="small" style="margin-top:6px">${why}</p>` : ""}</div>
  ${bm ? `<p class="note">${bm}</p>` : ""}
  <div class="sheet"><div class="row between"><h3>見直し（${r.all ? "全問" : "間違えた問題 " + list.length + "問"}）</h3><button class="ghost small" data-act="rall">${r.all ? "間違いだけ" : "全問を表示"}</button></div>${list.map(x => reviewItem(QBY[x.id], x.perm, x.sel, x.ok, qr.indexOf(x) + 1)).join("") || `<p class="empty">全問正解です</p>`}<p class="small muted" style="margin-top:8px">間違えた問題は「今日の復習」と「弱点問題」に入りました。</p></div>
  <button class="btn block" data-act="tab" data-tab="home">ホームへ</button></div>`;
}

/* ---- 成績 ---- */
function vStats() {
  const ms = S.mocks; const av = last3Avg();
  const seen = Object.keys(S.qs).filter(k => QBY[k]).length; const mastered = Object.entries(S.qs).filter(([k, r]) => QBY[k] && r.b >= 3).length;
  const predOk = av && av.total >= X.mock.passTotal && X.fields.every(f => av.f[f.id] >= X.mock.passField);
  const tags = Object.keys(X.tags);
  let h = `<div class="stack" style="gap:14px"><div><div class="eyebrow">成績</div><h1>合格への距離</h1></div>
  <div class="sheet stack"><div class="row between"><div><div class="eyebrow">合格予測（直近${av ? av.n : 3}回の模試平均）</div><div class="score" style="font-size:44px">${av ? av.total : "—"}<small> / ${X.mock.max}</small></div></div>${av ? `<span class="chip ${predOk ? "ok" : "ng"}">${predOk ? (av.total >= X.mock.safe ? "安全圏" : "合格圏") : av.total < X.mock.passTotal ? "あと" + (X.mock.passTotal - av.total) + "点" : "分野の点が不足"}</span>` : ""}</div>
  ${av ? `<div class="stats3">${X.fields.map(f => `<div class="stat"><b style="color:${av.f[f.id] < X.mock.passField ? "var(--ng)" : "inherit"}">${av.f[f.id]}</b><span>${f.name.replace(/系$/, "")}</span></div>`).join("")}</div>` : ""}
  ${ms.length ? trend(ms) : `<p class="small muted">模試を受けると、ここに予測と得点の推移が出ます。</p>`}${bookMsg() ? `<p class="note">${bookMsg()}</p>` : ""}</div>
  <div class="sheet stack"><div class="row between"><div><div class="eyebrow">勉強時間（累計）</div><div class="tbig">${hm(totalSec())}</div></div><div style="text-align:right"><div class="eyebrow">今日</div><div class="num" style="font-size:18px;font-weight:600">${hm(todaySec())}</div></div></div>
  ${weekChart()}<div class="legend"><span><i style="background:var(--accent)"></i>アプリ</span><span><i style="background:var(--blue)"></i>タイマー・手入力</span><span>単位：分</span></div>
  <div class="row">${S.timer ? `<button class="btn timer" data-act="tstop">停止して記録</button><span class="num" data-run>${clock(runSec())}</span>` : `<button class="btn timer" data-act="tstart">▶ タイマーを始める</button>`}</div></div>
  <div class="sheet stack"><h3>勉強時間を手で追加</h3><p class="small muted">タイマーを付け忘れたときや、紙の参考書で勉強した分を追加できます。</p>
  <label class="fld">日付<input type="date" id="mt-date" value="${today()}" max="${today()}"></label>
  <div class="mins">${[15, 30, 45, 60, 90, 120].map(m => `<button class="opt" data-act="mtpick" data-m="${m}">${m}分</button>`).join("")}</div>
  <label class="fld">時間（分）<input type="number" id="mt-min" inputmode="numeric" min="1" max="720" placeholder="例：40"></label>
  <label class="fld">メモ（任意）<input type="text" id="mt-memo" maxlength="40" placeholder="例：参考書 第3章"></label>
  <button class="btn" data-act="mtadd">追加する</button><p class="small muted" id="mt-msg"></p></div>
  ${S.sess.length ? `<div class="sheet"><h3>タイマー・手入力の履歴</h3>${S.sess.slice(0, 20).map((e, i) => `<div class="task"><div class="tt"><b>${hm(e.sec)}</b><span>${jdate(e.d)}・${e.src}${e.memo ? "・" + esc(e.memo) : ""}</span></div><button class="ghost small" data-act="delsess" data-i="${i}">削除</button></div>`).join("")}</div>` : ""}
  <div class="stats3"><div class="stat"><b>${seen}<span style="font-size:12px">/${QS.length}</span></b><span>挑戦した問題</span></div><div class="stat"><b>${mastered}</b><span>定着した問題</span></div><div class="stat"><b>${Object.values(S.log).reduce((a, b) => a + b, 0)}</b><span>総解答数</span></div></div>
  <div class="sheet stack"><h3>中分類別の正答率</h3>${X.fields.map(f => `<div class="ghead">${f.name}</div>` + fieldTopics(f.id).map(t => { const a = topicAcc(t); const pc = a.acc == null ? 0 : a.acc; return `<div class="bar" style="grid-template-columns:128px 1fr 44px"><span class="small" style="line-height:1.3">${TOP[t].name}</span><div class="meter"><i class="${a.acc == null ? "" : pc < .6 ? "lo" : pc < X.readyAcc ? "mid" : ""}" style="width:${pc * 100}%"></i></div><span class="num small" style="text-align:right">${pct(a.acc)}</span></div>`; }).join("")).join("")}<p class="small muted">${Math.round(X.readyAcc * 100)}%未満の中分類は、講義を読み直してから分野別ドリルで仕上げましょう。</p></div>
  ${tags.length ? `<div class="sheet stack"><h3>テーマ別の正答率</h3>${tags.map(t => { const a = accOf(QS.filter(q => q.tags.includes(t))); const pc = a.acc || 0; return `<div class="bar" style="grid-template-columns:128px 1fr 44px"><span class="small">${X.tags[t]}（${a.total}問）</span><div class="meter"><i class="${a.acc == null ? "" : pc < .6 ? "lo" : pc < X.readyAcc ? "mid" : ""}" style="width:${pc * 100}%"></i></div><span class="num small" style="text-align:right">${pct(a.acc)}</span></div>`; }).join("")}</div>` : ""}
  <button class="btn line block" data-act="settings">設定・データ</button></div>`;
  return h;
}
function vSettings() {
  return `<div class="stack" style="gap:14px"><button class="ghost small" data-act="tab" data-tab="home" style="align-self:flex-start">← 戻る</button><h1>設定</h1>
  <div class="sheet stack"><label class="fld">学習開始日（Day 1）<input type="date" id="set-start" value="${S.start}"></label>
  <label class="fld">学習期間（日）${X.planMin}〜${X.planMax}<input type="number" id="set-plan" inputmode="numeric" min="${X.planMin}" max="${X.planMax}" value="${S.plan}"></label>
  <label class="fld">1日の目標勉強時間（分）<input type="number" id="set-goal" inputmode="numeric" min="10" max="600" value="${S.goal || 90}"></label>
  <label class="fld">試験日<input type="date" id="set-exam" value="${S.exam}"></label>
  <label class="row" style="font-size:15px;gap:10px;flex-wrap:nowrap"><input type="checkbox" id="set-booked" ${S.booked ? "checked" : ""} style="width:22px;height:22px;flex:none;accent-color:var(--accent)">この日で予約済み（前日・当日のメニューが出ます）</label>
  <button class="btn" data-act="saveset">保存</button><p class="small muted" id="set-msg">学習期間を変えると、プランが組み直されます（解いた問題・読んだ講義・模試の記録はそのまま残ります）。</p>
  <p class="small muted">${X.bookHow}</p><p class="small muted">${X.examNote}</p></div>
  <div class="sheet stack"><h3>PCとスマホの自動同期</h3>${SY.gist ? `<p class="small">☁ 接続中（GitHubの非公開Gistに保存）。アプリを開いたときと、記録が変わったときに自動で同期します。</p><p class="small muted" id="sy-status">${syncDetail()}</p><div class="row"><button class="btn sub" data-act="synow">今すぐ同期</button>${CONFIRM === "unsync" ? `<button class="btn danger" data-act="unsync2">解除する</button><button class="btn line" data-act="mcancel">やめる</button>` : `<button class="btn line" data-act="unsync">接続を解除</button>`}</div>` : `<p class="small">PCとスマホの両方でこの手順をすると、進み具合が自動でそろいます。最初の1回だけです。</p>
  <ol class="small" style="margin:0;padding-left:1.3em;display:flex;flex-direction:column;gap:6px">
   <li>下のボタンでGitHubの「トークン作成」ページを開く（GitHubにログインした状態で）</li>
   <li>「Expiration」を試験日より後になるもの（例：90 days）にする。「gist」にチェックが入っていることを確認して、ほかは何もチェックしない</li>
   <li>一番下の「Generate token」を押し、表示された ghp_ で始まる文字列をコピー</li>
   <li>下の欄に貼り付けて「接続する」</li>
   <li>もう一方の端末でも、同じトークンを貼り付けて「接続する」（トークンは一度しか表示されないので、両方で接続し終わるまでメモに置いておくと楽です。終わったら消してください）</li></ol>
  <a class="btn line" href="https://github.com/settings/tokens/new?scopes=gist&amp;description=${encodeURIComponent(X.syncDesc)}" target="_blank" rel="noopener">トークン作成ページを開く</a>
  <label class="fld">トークン<input type="password" id="sy-token" autocomplete="off" placeholder="ghp_..."></label>
  <button class="btn" data-act="syconnect">接続する</button><p class="small muted" id="sy-msg"></p>
  <p class="small muted">簿記など、ほかの学習アプリと同じトークンを使っても、保存ファイル（${FN}）が別なので記録は混ざりません。トークンはこの端末のブラウザにだけ保存され、バックアップには含まれません。</p>`}</div>
  <div class="sheet stack"><h3>バックアップ</h3><p class="small">学習記録はこの端末のブラウザに保存されます。機種変更やブラウザのデータ削除に備えて、ときどきバックアップしてください。</p><div class="row"><button class="btn sub" data-act="export">バックアップを保存</button><button class="btn line" data-act="copyb">コードをコピー</button></div><textarea id="bk" rows="3" placeholder="復元するときはここにバックアップのコードを貼り付け"></textarea><button class="btn line" data-act="importb">貼り付けたコードから復元</button><label class="btn line" style="cursor:pointer">バックアップファイルから復元<input type="file" id="bkfile" accept="application/json,.json" hidden></label><p class="small muted" id="bkmsg"></p></div>
  <div class="sheet stack"><h3>リセット</h3>${CONFIRM === true ? `<div class="confirm"><b>すべての学習記録を消しますか？</b><p class="small">元に戻せません。</p><div class="row"><button class="btn danger" data-act="reset">消去する</button><button class="btn line" data-act="mcancel">やめる</button></div></div>` : `<button class="btn line" data-act="askreset">学習記録をリセット</button>`}</div>
  <p class="small muted" style="text-align:center">問題 ${QS.length}問・講義 ${LESSONS.length}単元</p></div>`;
}

/* ============ 操作 ============ */
function runTask(d, i) { runK(PLAN()[d - 1].k[i], { d, i }); }
function runK(k, task) {
  switch (k[0]) {
    case "lesson": TAB = "learn"; go("lesson", { id: k[1], task }); break;
    case "drill": startSession("drill", { topics: k[1], n: k[2], mode: k[3], task }); break;
    case "rand": startSession("rand", { n: k[1], task }); break;
    case "review": if (!dueList().length) { markTask(task); save(); render(); } else startSession("review", { task }); break;
    case "weak": if (!weakList().length) startSession("drill", { topics: TOPIC_IDS, n: k[1], task }); else startSession("weak", { n: k[1], task }); break;
    case "mock": TAB = "mock"; if (loadMock()) { go("mock"); break; } startMock(task); break;
  }
}
function curItem() { return SESSION.items[SESSION.i]; }
document.addEventListener("click", e => {
  const tb = e.target.closest("#tabs button"); if (tb) { TAB = tb.dataset.tab; CONFIRM = false; go(TAB); return; }
  const el = e.target.closest("[data-act]"); if (!el) return; const a = el.dataset.act;
  switch (a) {
    case "tab": TAB = el.dataset.tab; go(TAB); break;
    case "selday": SELDAY = +el.dataset.d; render(); break;
    case "task": runTask(+el.dataset.d, +el.dataset.i); break;
    case "lesson": TAB = "learn"; go("lesson", { id: el.dataset.id }); break;
    case "read": { const id = el.dataset.id; S.read[id] = true; if (VIEW.task) markTask(VIEW.task); else { PLAN().forEach((p, di) => p.k.forEach((k, ki) => { if (k[0] === "lesson" && k[1] === id && di + 1 <= curDay()) markTask({ d: di + 1, i: ki }); })); } save(); render(); break; }
    case "ldrill": { const l = LESSONS.find(x => x.id === el.dataset.id); startSession("drill", { topics: l.topics, n: 30, mode: el.dataset.mode }); break; }
    case "start": { const k = el.dataset.kind, mode = el.dataset.mode || undefined; if (k === "topic") startSession("topic", { t: el.dataset.t, n: 30, mode }); else if (k === "field") startSession("field", { f: el.dataset.f, mode }); else startSession(k, { mode }); break; }
    case "choose": { const s = SESSION, it = curItem(); if (s.graded) break; it.sel = +el.dataset.k; it.ok = it.perm[it.sel] === 0; recordQ(it.q.id, it.ok); if (it.ok) s.ok++; s.graded = true; save(); render(); break; }
    case "giveup": { const s = SESSION, it = curItem(); if (s.graded) break; it.ok = false; recordQ(it.q.id, false); s.graded = true; save(); render(); break; }
    case "reveal": SESSION.shown = true; render(); break;
    case "self": { const s = SESSION, it = curItem(); if (s.graded) break; it.ok = el.dataset.ok === "1"; recordQ(it.q.id, it.ok); if (it.ok) s.ok++; s.graded = true; save(); render(); break; }
    case "next": SESSION.i++; SESSION.graded = false; SESSION.shown = false; if (SESSION.i >= SESSION.items.length && SESSION.task) { markTask(SESSION.task); save(); } render(); window.scrollTo(0, 0); break;
    case "quit": SESSION = null; go(TAB); break;
    case "finish": SESSION = null; SELDAY = null; TAB = "home"; go("home"); break;
    case "mockstart": if (loadMock() && !el.dataset.force) { TAB = "mock"; go("mock"); break; } clearMock(); startMock(null); break;
    case "resume": resumeMock(); break;
    case "mpick": { MOCK.ans[MOCK.cur] = +el.dataset.k; saveMock(); render(); break; }
    case "mflag": { MOCK.flag[MOCK.cur] = !MOCK.flag[MOCK.cur]; saveMock(); render(); break; }
    case "mnav": MOCK.cur = Math.max(0, Math.min(MOCK.ids.length - 1, +el.dataset.i)); CONFIRM = false; saveMock(); render(); window.scrollTo(0, 0); break;
    case "msubmit": CONFIRM = true; render(); window.scrollTo(0, 0); break;
    case "mcancel": CONFIRM = false; render(); break;
    case "mgrade": gradeMock(); break;
    case "rall": RESULT.all = !RESULT.all; render(); break;
    case "settings": TAB = "home"; CONFIRM = false; go("settings"); break;
    case "saveset": {
      const s = $("#set-start").value, x = $("#set-exam").value, pl = Math.round(+$("#set-plan").value), msg = $("#set-msg");
      if (!(pl >= X.planMin && pl <= X.planMax)) { msg.textContent = `学習期間は${X.planMin}〜${X.planMax}日で入れてください。`; break; }
      if (s) S.start = s; if (x && x !== S.exam) { S.exam = x; S.result = null; }
      if (pl !== S.plan) { S.plan = pl; S.days = {}; S.doneAt = {}; S.doneTs = {}; PLANC = null; }
      S.booked = $("#set-booked").checked; touchPref(); const gl = +$("#set-goal").value; if (gl >= 10 && gl <= 600) S.goal = gl; SELDAY = null; save(); go("home"); break;
    }
    case "export": { try { const blob = new Blob([JSON.stringify(S)], { type: "application/json" }); const u = URL.createObjectURL(blob); const x = document.createElement("a"); x.href = u; x.download = X.id + "-backup-" + today() + ".json"; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); } catch (err) { } break; }
    case "copyb": { const t = JSON.stringify(S); const box = $("#bk"); box.value = t; const m = $("#bkmsg"); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { m.textContent = "コピーしました。メモアプリなどに貼って保管してください。"; }, () => { box.select(); m.textContent = "上の欄のコードを選択してコピーしてください。"; }); break; }
    case "importb": { const m = $("#bkmsg"); try { const r = JSON.parse($("#bk").value.trim()); if (!r || !r.qs || !r.start) throw 0; const lk = S.linked; S = migrate(Object.assign(fresh(), r)); S.linked = lk; S.epoch = Math.random().toString(36).slice(2, 10); S.epochTs = Date.now(); PLANC = null; save(); m.textContent = "復元しました。"; go("home"); } catch (err) { m.textContent = "コードを読み取れませんでした。全体をコピーできているか確認してください。"; } break; }
    case "tstart": startTimer2(); break;
    case "tstop": stopTimer2(); break;
    case "mtpick": { $("#mt-min").value = el.dataset.m; document.querySelectorAll('[data-act="mtpick"]').forEach(o => o.classList.toggle("on", o === el)); break; }
    case "mtadd": { const d = $("#mt-date").value || today(), m = +$("#mt-min").value, msg = $("#mt-msg"); if (!(m > 0 && m <= 720)) { msg.textContent = "1〜720分の範囲で入力してください。"; break; } if (d > today()) { msg.textContent = "未来の日付には追加できません。"; break; } addManual(d, m, $("#mt-memo").value.trim()); render(); break; }
    case "delsess": delSess(+el.dataset.i); render(); break;
    case "xtask": { const list = el.dataset.set === "pre" ? PRE_TASKS : DAY_TASKS; runK(list[+el.dataset.i], { d: el.dataset.key, i: +el.dataset.i }); break; }
    case "bring": { S.check = S.check || {}; const c = S.check[S.exam] = S.check[S.exam] || {}; const i = el.dataset.i; c[i] = !c[i]; touchPref(); save(); render(); break; }
    case "res": S.result = el.dataset.r; touchPref(); save(); render(); break;
    case "syconnect": {
      const t = $("#sy-token").value.trim(), m = $("#sy-msg"); if (!t) { m.textContent = "トークンを貼り付けてください。"; break; } m.textContent = "接続しています…"; el.disabled = true;
      connectSync(t).then(() => { CONFIRM = false; render(); }).catch(err => { el.disabled = false; m.textContent = err.status === 401 ? "トークンが正しくありません。コピーし直して貼り付けてください。" : err.status === 403 || err.status === 404 ? "このトークンではGistを使えません。「gist」にチェックを入れて作り直してください。" : "GitHubにつながりませんでした。電波を確認して、もう一度押してください。"; }); break;
    }
    case "synow": syncNow(); break;
    case "unsync": CONFIRM = "unsync"; render(); break;
    case "unsync2": SY = {}; saveSync(); syncState = "local"; CONFIRM = false; render(); break;
    case "askreset": CONFIRM = true; render(); break;
    case "reset": { const lk = S.linked; S = fresh(); S.linked = lk; PLANC = null; save(); } CONFIRM = false; SELDAY = null; go("home"); break;
  }
});
document.addEventListener("toggle", e => { const d = e.target; if (d.matches && d.matches("details.fld") && VIEW.name === "drill") VIEW.open = d.open ? d.dataset.f : (VIEW.open === d.dataset.f ? null : VIEW.open); }, true);
document.addEventListener("change", e => { if (e.target.id !== "bkfile" || !e.target.files[0]) return; const fr = new FileReader(); fr.onload = () => { $("#bk").value = fr.result; document.querySelector('[data-act="importb"]').click(); }; fr.readAsText(e.target.files[0]); });

/* ============ 起動 ============ */
if (!S.updatedAt) { try { localStorage.setItem(LSKEY, JSON.stringify(S)); } catch (e) { } }
if (loadMock()) { TAB = "mock"; }
if (SY.gist) setTimeout(syncNow, 300);
go(TAB === "mock" ? "mock" : "home");
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { }
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => { });
