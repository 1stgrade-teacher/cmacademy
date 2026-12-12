// api/exam.js — 선생님 전용: 시험 점수를 반 단위로 한 번에 입력 → 노션 '시험 기록' + 학생별 페이지
// Vercel 환경 변수
//   TEACHER_CODE         (필수) 선생님 전용 코드. 이걸 알아야만 점수 입력 가능
//   NOTION_TOKEN         (필수) 학습 인증과 같은 노션 키
//   NOTION_EXAM_DB_ID    (선택) '시험 기록' DB ID (기본값 내장)
//   NOTION_STUDENT_DB_ID (선택) '인강 학생별 기록' DB ID (기본값 내장)
const crypto = require("crypto");
const PASS = require("./_pass.js"); // ✅ 통과 기준 · 🔁 재시험 필요

const NOTION_VER = "2022-06-28";
const EXAM_DB = () => (process.env.NOTION_EXAM_DB_ID || "dbdd356f53544c94a45b451a8a4ee84a").replace(/-/g, "").trim();
const STUDENT_DB = () => (process.env.NOTION_STUDENT_DB_ID || "d6829ce41b134523945a1bdc2e87ce30").replace(/-/g, "").trim();
const KINDS = ["단어시험", "듣기시험", "주간평가", "월간평가", "분기평가"];
// 다른 선생님(저스틴쌤·로미쌤 등)의 코드: 노션 👩‍🏫 선생님 DB (TEST 관리 화면에서 만듦)
const TEACHER_DB = () => (process.env.NOTION_TEACHER_DB_ID || "63a6527837024ddaa3d256b0cb243304").replace(/-/g, "").trim();
const teacherHash = (code) => crypto.createHash("sha256").update("cm-teacher|" + String(code || "").trim() + "|" + (process.env.REPORT_SECRET || process.env.NOTION_TOKEN || "cm")).digest("hex");
async function otherTeacherOk(code) {
  code = String(code || "").trim(); if (!code) return false;
  const q = await notion("databases/" + TEACHER_DB() + "/query", "POST", { page_size: 100, filter: { property: "사용", checkbox: { equals: true } } }, 1);
  const h = teacherHash(code);
  return !!(q && (q.results || []).some((p) => ((p.properties["코드"] && p.properties["코드"].rich_text) || []).map((x) => x.plain_text).join("") === h));
}
const GRADES = ["우수", "양호", "보통", "노력 필요"];
// '특이사항'(선생님만 보는 메모) 칸: 시험 기록 DB에 없으면 한 번 만들어 둠
let noteOk = false;
async function ensureNoteProp() {
  if (noteOk) return true;
  const db = await notion("databases/" + EXAM_DB(), "GET");
  if (!db) return false;
  if (db.properties && db.properties["특이사항"]) return (noteOk = true);
  const up = await notion("databases/" + EXAM_DB(), "PATCH", { properties: { "특이사항": { rich_text: {} } } });
  return (noteOk = !!up);
}

// 🔁 재시험이 여러 번일 때: 「재시험 기록」 칸에 「33@2026-12-08, 40@2026-12-09」 (재시험 점수 칸은 마지막 회차)
let rtOk = false;
async function ensureRetestProp() {
  if (rtOk) return true;
  const db = await notion("databases/" + EXAM_DB(), "GET");
  if (!db) return false;
  if (db.properties && db.properties["재시험 기록"]) return (rtOk = true);
  const up = await notion("databases/" + EXAM_DB(), "PATCH", { properties: { "재시험 기록": { rich_text: {} } } });
  return (rtOk = !!up);
}
function parseRetests(t, single) {
  const out = String(t || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^(-?[\d.]+)\s*(?:@\s*(\d{4}-\d{2}-\d{2}))?/); return m ? { s: Number(m[1]), d: m[2] || "" } : null; }).filter((x) => x && isFinite(x.s));
  if (!out.length && typeof single === "number") out.push({ s: single, d: "" });
  return out;
}
const fails = new Map();
function failed(ip) {
  const now = Date.now(), e = fails.get(ip) || { n: 0, t: now };
  if (now - e.t > 10 * 60 * 1000) { e.n = 0; e.t = now; }
  e.n++; fails.set(ip, e);
  return e.n > 20;
}
function blocked(ip) { const e = fails.get(ip); return !!e && Date.now() - e.t <= 10 * 60 * 1000 && e.n > 20; }

function clip(s, n) {
  s = typeof s === "string" ? s : s == null ? "" : String(s);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  return s.length > n ? s.slice(0, n) : s;
}
function num(v, lo, hi) {
  if (v === "" || v == null) return null;
  v = Number(v);
  if (!isFinite(v)) return null;
  return Math.max(lo, Math.min(hi, v));
}
const rt = (s) => { s = clip(s, 1990); return s ? [{ type: "text", text: { content: s } }] : []; };
const sel = (n) => { n = clip(n, 90).replace(/,/g, " "); return n ? { select: { name: n } } : { select: null }; };
function normName(n) { n = clip(n, 30).replace(/\s+/g, " "); return /[가-힣]/.test(n) ? n.replace(/\s/g, "") : n; }

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { return {}; }
}
function sendTo(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

let lastErr = null;
async function notion(path, method, body, tries) {
  for (let a = 0; a < (tries || 3); a++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await fetch("https://api.notion.com/v1/" + path, {
        method, signal: ctl.signal, body: body ? JSON.stringify(body) : undefined,
        headers: { Authorization: "Bearer " + process.env.NOTION_TOKEN, "Notion-Version": NOTION_VER, "Content-Type": "application/json" },
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      lastErr = { status: r.status, code: j && j.code, msg: clip(j && j.message, 160) };
      if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 700 * (a + 1))); continue; }
      return null;
    } catch (e) {
      lastErr = { status: 0, code: "network", msg: clip(e && e.message, 100) };
    } finally { clearTimeout(t); }
  }
  return null;
}

let titleProp = null;
async function studentTitleProp() {
  if (titleProp) return titleProp;
  const db = await notion("databases/" + STUDENT_DB(), "GET");
  if (!db) return null;
  titleProp = Object.keys(db.properties || {}).find((k) => db.properties[k].type === "title") || "이름";
  return titleProp;
}

async function classList() {
  const db = await notion("databases/" + STUDENT_DB(), "GET");
  const opts = db && db.properties && db.properties["반"] && db.properties["반"].select && db.properties["반"].select.options;
  return (opts || []).map((o) => o.name);
}

async function roster(cls) {
  const tp = await studentTitleProp();
  if (!tp) return null;
  const out = [];
  let cursor;
  for (let i = 0; i < 6; i++) {
    const q = await notion("databases/" + STUDENT_DB() + "/query", "POST", {
      filter: { property: "반", select: { equals: cls } }, page_size: 100, start_cursor: cursor,
      sorts: [{ property: tp, direction: "ascending" }],
    });
    if (!q) return null;
    (q.results || []).forEach((p) => {
      const t = p.properties[tp] && p.properties[tp].title;
      const st = p.properties["상태"] && p.properties["상태"].select;
      out.push({ id: p.id, name: (t || []).map((x) => x.plain_text).join(""), status: (st && st.name) || "" });
    });
    if (!q.has_more) break;
    cursor = q.next_cursor;
  }
  return out;
}

async function addStudents(cls, names) {
  const tp = await studentTitleProp();
  if (!tp) return null;
  const have = await roster(cls);
  if (!have) return null;
  const seen = new Set(have.map((s) => normName(s.name)));
  let added = 0, skipped = 0;
  for (const raw of names.slice(0, 60)) {
    const name = normName(raw);
    if (!name) continue;
    if (seen.has(name)) { skipped++; continue; }
    const pg = await notion("pages", "POST", { parent: { database_id: STUDENT_DB() }, properties: { [tp]: { title: rt(name) }, "반": sel(cls) } });
    if (pg) { added++; seen.add(name); }
  }
  return { added, skipped };
}

// ---------- 저장한 시험 기록 읽기 (다시 불러와 고치기) ----------
const R = {
  title: (p, k) => ((p.properties[k] && p.properties[k].title) || []).map((x) => x.plain_text).join(""),
  text: (p, k) => ((p.properties[k] && p.properties[k].rich_text) || []).map((x) => x.plain_text).join(""),
  num: (p, k) => (p.properties[k] && typeof p.properties[k].number === "number" ? p.properties[k].number : null),
  sel: (p, k) => (p.properties[k] && p.properties[k].select ? p.properties[k].select.name : ""),
  chk: (p, k) => !!(p.properties[k] && p.properties[k].checkbox),
  date: (p, k) => (p.properties[k] && p.properties[k].date ? String(p.properties[k].date.start || "").slice(0, 10) : ""),
  rel: (p, k) => ((p.properties[k] && p.properties[k].relation) || []).map((x) => x.id),
};
const normId = (id) => String(id || "").replace(/-/g, "").toLowerCase();
async function queryAll(filter, sorts, max) {
  const out = []; let cursor;
  for (let i = 0; i < (max || 3); i++) {
    const q = await notion("databases/" + EXAM_DB() + "/query", "POST", { filter, sorts, page_size: 100, start_cursor: cursor });
    if (!q) return out.length ? out : null;
    out.push(...(q.results || []));
    if (!q.has_more) break; cursor = q.next_cursor;
  }
  return out;
}
const most = (arr) => { const m = new Map(); arr.forEach((x) => { if (x !== "" && x != null) m.set(x, (m.get(x) || 0) + 1); }); let best = null, n = 0; m.forEach((c, k) => { if (c > n) { n = c; best = k; } }); return best; };
// 이 반의 최근 시험 목록 (시험명 + 시험일 + 종류로 묶음)
async function examList(cls) {
  const pages = await queryAll({ property: "반", select: { equals: cls } }, [{ property: "시험일", direction: "descending" }], 3);
  if (!pages) return null;
  const g = new Map();
  pages.forEach((p) => {
    const title = R.title(p, "시험명"), date = R.date(p, "시험일"), kind = R.sel(p, "종류"), key = date + "|" + title + "|" + kind;
    if (!g.has(key)) g.set(key, { title, date, kind, n: 0, maxes: [], ranges: [], st: new Map() });
    const e = g.get(key); e.n++; e.maxes.push(R.num(p, "만점")); e.ranges.push(R.text(p, "시험 범위")); (e.modes = e.modes || []).push(R.sel(p, "응시 방식"));
    // 🔁 학생마다: 한 번이라도 통과했으면 통과 · 기록이 모두 '재시험 필요'면 재시험 필요 (스스로 단어시험은 학생 한 명이 여러 기록)
    const st = recStatus(p).st, sid = R.rel(p, "학생")[0] || p.id, was = e.st.get(sid);
    const RK = { need: 1, repass: 2, pass: 3 }; if (st && (!was || RK[st] > RK[was])) e.st.set(sid, st);
  });
  return [...g.values()].slice(0, 60).map((e) => { const need = [...e.st.values()].filter((x) => x === "need").length;
    return { title: e.title, date: e.date, kind: e.kind, n: e.n, max: most(e.maxes), range: most(e.ranges) || "", mode: most(e.modes) || "종이", mixed: new Set(e.maxes).size > 1, need: need || undefined, judged: e.st.size || undefined }; });
}
// ---------- 🧩 같은 날 단어시험 모으기 (단어장이 달라도 한 반의 결과를 한 표로) ----------
//   원래 기록은 그대로 두고, 각 기록의 「묶음」 칸에 「반|이름」을 적어 모음 기록으로 남겨요.
let bdOk = null;
async function bundleProp(make) {
  if (bdOk) return true;
  const db = await notion("databases/" + EXAM_DB(), "GET"); if (!db) return false;
  if (db.properties && db.properties["묶음"]) return (bdOk = true);
  if (!make) return false;
  const up = await notion("databases/" + EXAM_DB(), "PATCH", { properties: { "묶음": { rich_text: {} } } });
  return (bdOk = !!up);
}
async function gather(cls, date, label) {
  const [ros, pages] = await Promise.all([roster(cls), queryAll({ and: [{ property: "시험일", date: { equals: date } }, { property: "종류", select: { equals: "단어시험" } }] }, [{ timestamp: "created_time", direction: "ascending" }], 4)]);
  if (!ros || !pages) return null;
  const nid = (x) => String(x || "").replace(/-/g, ""), byId = new Map(ros.map((x) => [nid(x.id), x])), per = new Map();
  pages.forEach((p) => {
    const sid = (R.rel(p, "학생")[0] || "").replace(/-/g, ""), bd = R.text(p, "묶음");
    if (!byId.has(sid)) return;
    if (label && bd !== cls + "|" + label) return;
    if (!per.has(sid)) per.set(sid, []);
    per.get(sid).push({ id: p.id.replace(/-/g, ""), title: R.title(p, "시험명"), range: R.text(p, "시험 범위"), mode: R.sel(p, "응시 방식") || "종이", score: R.num(p, "점수"), max: R.num(p, "만점"),
      pass: R.text(p, "통과 기준"), st: recStatus(p), retests: parseRetests(R.text(p, "재시험 기록"), R.num(p, "재시험 점수")), at: p.created_time || "", bundle: bd ? bd.split("|").slice(1).join("|") : "" });
  });
  return ros.map((x) => ({ sid: nid(x.id), name: x.name, status: x.status || "", recs: per.get(nid(x.id)) || [] })).filter((x) => x.recs.length || !["휴원", "퇴원"].includes(x.status));
}
async function bundleList(cls) {
  if (!(await bundleProp(false))) return [];
  const pages = await queryAll({ property: "묶음", rich_text: { starts_with: cls + "|" } }, [{ property: "시험일", direction: "descending" }], 3);
  const g = new Map();
  (pages || []).forEach((p) => { const label = R.text(p, "묶음").split("|").slice(1).join("|"), date = R.date(p, "시험일"), k = date + "|" + label;
    if (!g.has(k)) g.set(k, { bundle: label, title: label, date, kind: "단어시험", n: 0, sids: new Set() }); const e = g.get(k); e.n++; e.sids.add(R.rel(p, "학생")[0] || p.id); });
  return [...g.values()].map((e) => ({ bundle: e.bundle, title: e.title, date: e.date, kind: e.kind, n: e.sids.size, recs: e.n }));
}

// ✅ 기록 하나의 통과 상태: 「통과 기준」 칸 + 처음 점수 + 재시험 회차들
function recStatus(p) {
  const ps = PASS.parse(R.text(p, "통과 기준"));
  return PASS.status(ps, R.num(p, "점수"), R.num(p, "만점"), parseRetests(R.text(p, "재시험 기록"), R.num(p, "재시험 점수")), R.chk(p, "재시험") && R.sel(p, "응시 방식") !== "자율");
}
// 시험 하나의 학생별 기록
async function examLoad(cls, title, date, kind) {
  const and = [{ property: "반", select: { equals: cls } }, { property: "시험명", title: { equals: title } }, { property: "시험일", date: { equals: date } }];
  if (kind) and.push({ property: "종류", select: { equals: kind } });
  const pages = await queryAll({ and }, undefined, 2);
  if (!pages) return null;
  return pages.map((p) => ({
    pageId: p.id, studentId: R.rel(p, "학생")[0] || "", score: R.num(p, "점수"), max: R.num(p, "만점"), wrong: R.num(p, "오답 수"),
    retest: R.chk(p, "재시험"), retestScore: R.num(p, "재시험 점수"), retests: parseRetests(R.text(p, "재시험 기록"), R.num(p, "재시험 점수")), grade: R.sel(p, "종합 평가"), comment: R.text(p, "코멘트"),
    note: R.text(p, "특이사항"), range: R.text(p, "시험 범위"), kind: R.sel(p, "종류"), mode: R.sel(p, "응시 방식"),
    pass: R.text(p, "통과 기준"), st: recStatus(p),
  }));
}
// 학생 한 명의 기록 + 이 반 시험 중 그 학생 기록이 빠진 것
const recOf = (p) => ({
  pageId: p.id, title: R.title(p, "시험명"), date: R.date(p, "시험일"), kind: R.sel(p, "종류"), cls: R.sel(p, "반"), score: R.num(p, "점수"), max: R.num(p, "만점"),
  wrong: R.num(p, "오답 수"), retest: R.chk(p, "재시험"), retestScore: R.num(p, "재시험 점수"), retests: parseRetests(R.text(p, "재시험 기록"), R.num(p, "재시험 점수")), grade: R.sel(p, "종합 평가"), comment: R.text(p, "코멘트"),
  note: R.text(p, "특이사항"), range: R.text(p, "시험 범위"), mode: R.sel(p, "응시 방식"),
  pass: R.text(p, "통과 기준"), st: recStatus(p),
});
async function studentHistory(sid, cls) {
  const mine = await queryAll({ property: "학생", relation: { contains: sid } }, [{ property: "시험일", direction: "descending" }], 3);
  if (!mine) return null;
  const exams = cls ? (await examList(cls)) || [] : [];
  const recs = mine.map(recOf), used = new Set(), items = [];
  exams.forEach((e) => {
    const i = recs.findIndex((r, k) => !used.has(k) && r.title === e.title && r.date === e.date && r.kind === e.kind);
    if (i >= 0) used.add(i);
    items.push({ exam: e, rec: i >= 0 ? recs[i] : null });
  });
  recs.forEach((r, k) => { if (!used.has(k)) items.push({ exam: { title: r.title, date: r.date, kind: r.kind, max: r.max, range: r.range, mode: r.mode, n: null, other: r.cls && r.cls !== cls ? r.cls : "" }, rec: r }); });
  items.sort((a, b) => (a.exam.date < b.exam.date ? 1 : a.exam.date > b.exam.date ? -1 : 0));
  return items;
}
// 고치거나 지울 페이지가 정말 '시험 기록' DB의 것인지 확인
async function isExamPage(id) {
  const p = await notion("pages/" + id, "GET");
  return !!(p && p.parent && normId(p.parent.database_id) === normId(EXAM_DB()) && !p.archived);
}

module.exports = async function handler(req, res) {
  const send = (code, obj) => sendTo(res, code, obj);
  const code = String(process.env.TEACHER_CODE || "").trim();
  if (req.method === "GET") return send(200, { ok: true, ready: !!(code && process.env.NOTION_TOKEN) });
  if (req.method !== "POST") return send(405, { error: "method" });
  const origin = req.headers.origin || "";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "";
  if (origin) { let oh = ""; try { oh = new URL(origin).host; } catch (e) {} if (oh !== host) return send(403, { error: "origin" }); }
  if (!code || !process.env.NOTION_TOKEN) return send(503, { error: "unset", msg: "아직 준비되지 않았어요. (Vercel에 TEACHER_CODE, NOTION_TOKEN 필요)" });

  const ip = String((req.headers["x-forwarded-for"] || "").split(",")[0]).trim() || "x";
  if (blocked(ip)) return send(429, { error: "limit", msg: "시도가 너무 많아요. 잠시 뒤에 다시 해 주세요." });
  const b = await readBody(req);
  const a = crypto.createHash("sha256").update(String(b.code || "").trim()).digest(), c = crypto.createHash("sha256").update(code).digest();
  if (!crypto.timingSafeEqual(a, c) && !(await otherTeacherOk(b.code))) { failed(ip); return send(401, { error: "code", msg: "선생님 코드가 맞지 않아요." }); }

  lastErr = null;
  const act = b.action;
  if (act === "classes") {
    const list = await classList();
    return send(200, { ok: true, classes: list, debug: list.length ? undefined : lastErr });
  }
  if (act === "roster") {
    const cls = clip(b.cls, 40);
    const list = await roster(cls);
    if (!list) return send(502, { error: "notion", msg: "명단을 불러오지 못했어요.", debug: lastErr });
    return send(200, { ok: true, students: list });
  }
  if (act === "list") {
    const cls = clip(b.cls, 40); if (!cls) return send(400, { error: "input" });
    const [list, bds] = await Promise.all([examList(cls), bundleList(cls).catch(() => [])]);
    if (!list) return send(502, { error: "notion", msg: "저장한 기록을 불러오지 못했어요.", debug: lastErr });
    return send(200, { ok: true, exams: list, bundles: bds });
  }
  // 🧩 같은 날 단어시험 모으기 · 모음 기록 남기기 · 풀기
  if (act === "gather") {
    const cls = clip(b.cls, 40), date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null;
    if (!cls || !date) return send(400, { error: "input", msg: "반과 날짜를 골라 주세요." });
    const rows = await gather(cls, date, b.label ? clip(b.label, 60) : "");
    return rows ? send(200, { ok: true, rows }) : send(502, { error: "notion", msg: "기록을 불러오지 못했어요.", debug: lastErr });
  }
  if (act === "bundle" || act === "unbundle") {
    const cls = clip(b.cls, 40), label = clip(String(b.label || "").replace(/\|/g, "/"), 60).trim(), date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null;
    if (!cls || !label || !date) return send(400, { error: "input", msg: "모음 이름을 적어 주세요." });
    if (!(await bundleProp(act === "bundle"))) return send(502, { error: "notion", msg: "노션에 「묶음」 칸을 만들지 못했어요.", debug: lastErr });
    const cur = await gather(cls, date, ""); if (!cur) return send(502, { error: "notion", msg: "기록을 불러오지 못했어요.", debug: lastErr });
    const all = [].concat(...cur.map((x) => x.recs));
    // 남기기: 고른 기록(없으면 그날 단어시험 전부)에 이름 붙이기 · 이 이름이던 다른 기록은 빼기 / 풀기: 이 이름 지우기
    const want = act === "bundle" ? new Set(Array.isArray(b.ids) && b.ids.length ? b.ids.map((x) => String(x).replace(/-/g, "")) : all.map((r) => r.id)) : new Set();
    const tag = cls + "|" + label, todo = all.filter((r) => (want.has(r.id) ? r.bundle !== label : r.bundle === label));
    let done = 0;
    for (let i = 0; i < todo.length; i += 3) { const rs = await Promise.all(todo.slice(i, i + 3).map((r) => notion("pages/" + r.id, "PATCH", { properties: { "묶음": { rich_text: want.has(r.id) ? rt(tag) : [] } } }))); done += rs.filter(Boolean).length; }
    return send(200, { ok: done === todo.length, n: want.size, changed: done, failed: todo.length - done });
  }
  if (act === "load") {
    const cls = clip(b.cls, 40), title = clip(b.title, 150), date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null;
    if (!cls || !title || !date) return send(400, { error: "input" });
    const rows = await examLoad(cls, title, date, KINDS.includes(b.kind) ? b.kind : "");
    if (!rows) return send(502, { error: "notion", msg: "기록을 불러오지 못했어요.", debug: lastErr });
    return send(200, { ok: true, rows });
  }
  if (act === "deleteExam") { // 🗑 잘못 만든 시험 기록(같은 반·날짜·시험명·종류) 통째로 지우기 → 노션 휴지통(30일 안 되살리기 가능)
    const cls = clip(b.cls, 40), title = clip(b.title, 150), date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null;
    if (!cls || !title || !date) return send(400, { error: "input" });
    const rows = await examLoad(cls, title, date, KINDS.includes(b.kind) ? b.kind : "");
    if (!rows) return send(502, { error: "notion", msg: "기록을 불러오지 못했어요.", debug: lastErr });
    let removed = 0;
    for (let i = 0; i < rows.length; i += 4) { const r = await Promise.all(rows.slice(i, i + 4).map((x) => notion("pages/" + x.pageId, "PATCH", { archived: true }))); removed += r.filter(Boolean).length; }
    return send(200, { ok: removed > 0 || !rows.length, removed, total: rows.length });
  }
  if (act === "student") {
    const sid = clip(b.studentId, 60), cls = clip(b.cls, 40);
    if (!sid) return send(400, { error: "input" });
    const items = await studentHistory(sid, cls);
    if (!items) return send(502, { error: "notion", msg: "기록을 불러오지 못했어요.", debug: lastErr });
    return send(200, { ok: true, items });
  }
  if (act === "resetPin") {
    const id = clip(b.studentId, 60);
    if (!id) return send(400, { error: "input" });
    const r = await notion("pages/" + id, "PATCH", { properties: { "본인번호": { rich_text: [] } } });
    return r ? send(200, { ok: true }) : send(502, { error: "notion", msg: "초기화하지 못했어요.", debug: lastErr });
  }
  if (act === "addStudents") {
    const cls = clip(b.cls, 40);
    const names = (Array.isArray(b.names) ? b.names : []).map((x) => clip(x, 30)).filter(Boolean);
    if (!cls || !names.length) return send(400, { error: "input", msg: "반과 이름을 넣어 주세요." });
    const r = await addStudents(cls, names);
    if (!r) return send(502, { error: "notion", msg: "학생을 추가하지 못했어요. 노션 연결을 확인해 주세요.", debug: lastErr });
    return send(200, Object.assign({ ok: true }, r));
  }
  if (act === "save") {
    const cls = clip(b.cls, 40), kind = KINDS.includes(b.kind) ? b.kind : null;
    const title = clip(b.title, 150), date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null;
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 120);
    const removing = b.edit && Array.isArray(b.remove) && b.remove.length;
    if (!cls || !kind || !title || !date || (!rows.length && !removing)) return send(400, { error: "input", msg: "반·종류·시험명·날짜와 점수를 확인해 주세요." });
    const maxScore = num(b.maxScore, 1, 1000);
    if (!maxScore) return send(400, { error: "input", msg: "만점을 숫자로 적어 주세요." });
    const edit = b.edit && typeof b.edit === "object" ? { title: clip(b.edit.title, 150), date: clip(b.edit.date, 10) } : null; // 불러온 기록을 고치는 중
    const sameKey = edit && edit.title === title && edit.date === date;
    if (!b.force && !sameKey) { // 같은 시험을 두 번 저장하지 않도록 확인
      const dup = await notion("databases/" + EXAM_DB() + "/query", "POST", { page_size: 5, filter: { and: [
        { property: "시험명", title: { equals: title } }, { property: "반", select: { equals: cls } }, { property: "시험일", date: { equals: date } } ] } });
      if (dup && dup.results && dup.results.length) return send(200, { ok: false, dup: true, same: { title, date, kind: R.sel(dup.results[0], "종류") }, msg: "같은 이름·날짜의 시험 기록이 이미 있어요. 그래도 또 저장할까요?" });
      const rg = clip(b.range, 100);
      if (rg) { // 이름이 달라도 같은 날·같은 종류·같은 범위면 같은 시험일 가능성이 커요
        const d2 = await notion("databases/" + EXAM_DB() + "/query", "POST", { page_size: 5, filter: { and: [
          { property: "반", select: { equals: cls } }, { property: "시험일", date: { equals: date } }, { property: "종류", select: { equals: kind } }, { property: "시험 범위", rich_text: { equals: rg } } ] } });
        const o = d2 && d2.results && d2.results.find((p) => R.title(p, "시험명") !== title);
        if (o) return send(200, { ok: false, dup: true, same: { title: R.title(o, "시험명"), date, kind }, msg: "같은 날 같은 범위(" + rg + ") 기록 「" + R.title(o, "시험명") + "」이(가) 이미 있어요." });
      }
    }
    const mode = b.mode === "온라인" ? "온라인" : "종이";
    const hasNote = edit || rows.some((r) => clip(r.note, 300)) ? await ensureNoteProp() : false;
    const hasRt = rows.some((r) => Array.isArray(r.retests) && r.retests.length) || edit ? await ensureRetestProp() : false;
    const kday = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    // ✅ 통과 기준 (점수 입력 화면에서 정함 · null이면 없음 · 안 보냈으면 그대로 둠)
    const ps = PASS.norm(b.pass), passKey = Object.prototype.hasOwnProperty.call(b, "pass");
    const hasPass = passKey && (ps || edit) ? await PASS.ensureProp(notion, EXAM_DB()) : false;
    const psText = PASS.text(ps, b.unit === "score" ? "점" : "개");
    let saved = 0, updated = 0, removed = 0; const failedNames = [], ids = {};
    // 지우기: 불러온 기록 중 이번에 칸을 비우거나 결시로 바꾼 학생
    const remove = edit ? (Array.isArray(b.remove) ? b.remove : []).map((x) => clip(x, 60)).filter(Boolean).slice(0, 120) : [];
    for (const id of remove) { if (await isExamPage(id)) { if (await notion("pages/" + id, "PATCH", { archived: true })) removed++; } }
    for (let i = 0; i < rows.length; i += 3) {
      const part = rows.slice(i, i + 3);
      const done = await Promise.all(part.map(async (r) => {
        const score = num(r.score, 0, 100000);
        if (!r.studentId || score == null) return false;
        // 🔁 재시험 회차들: [{ s: 점수, d: 날짜(없으면 오늘) }]
        const rts = Array.isArray(r.retests) ? r.retests.map((x) => ({ s: num(x && x.s, 0, 100000), d: /^\d{4}-\d{2}-\d{2}$/.test((x && x.d) || "") ? x.d : kday })).filter((x) => x.s != null).slice(0, 8) : null;
        const rowMax = num(r.maxScore, 1, 1000) || maxScore, rowRange = clip(r.range, 100) || b.range; // 같은 반이라도 학생마다 시험지(문항 수·범위)가 다를 수 있어요
        const failFirst = !!ps && PASS.ok(ps, score, rowMax) === false; // 처음에 통과 못 함 → 「재시험」 체크 (재시험이 필요한 학생)
        const props = {
          "시험명": { title: rt(title) }, "학생": { relation: [{ id: String(r.studentId) }] }, "반": sel(cls), "종류": sel(kind),
          "시험일": { date: { start: date } }, "시험 범위": { rich_text: rt(rowRange) }, "점수": { number: score }, "만점": { number: rowMax },
          "오답 수": { number: num(r.wrong, 0, 1000) }, "재시험": { checkbox: !!r.retest || !!(rts && rts.length) || failFirst }, "재시험 점수": { number: rts && rts.length ? rts[rts.length - 1].s : num(r.retestScore, 0, 100000) },
          "종합 평가": GRADES.includes(r.grade) ? sel(r.grade) : { select: null }, "코멘트": { rich_text: rt(r.comment) }, "응시 방식": sel(mode),
        };
        if (hasNote) props["특이사항"] = { rich_text: rt(clip(r.note, 300)) };
        if (hasRt && rts) props["재시험 기록"] = { rich_text: rt(rts.map((x) => x.s + "@" + x.d).join(", ")) };
        if (hasPass) props["통과 기준"] = { rich_text: rt(psText) };
        if (edit && r.pageId) { // 기존 기록 고치기
          const pid = clip(r.pageId, 60);
          if (!(await isExamPage(pid))) return false;
          const pg = await notion("pages/" + pid, "PATCH", { properties: props });
          if (pg) { ids[String(r.studentId)] = pg.id; updated++; }
          return pg ? "u" : false;
        }
        const pg = await notion("pages", "POST", { parent: { database_id: EXAM_DB() }, properties: props });
        if (pg) ids[String(r.studentId)] = pg.id;
        return !!pg;
      }));
      done.forEach((ok, k) => { if (ok) saved++; else failedNames.push(part[k].name || ""); });
    }
    return send(200, { ok: saved > 0 || removed > 0, saved, updated, created: saved - updated, removed, ids, failed: failedNames, total: rows.length, debug: failedNames.length ? lastErr : undefined });
  }
  return send(400, { error: "action" });
};
