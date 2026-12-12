// api/_plus.js — 🏫 플러스 수업 출결 (자습실)
// ------------------------------------------------------------------
// · 학생마다 매주 같은 요일·시각을 학생 DB의 「플러스 수업」 칸에 적어 둬요. (예: "화 17:00" / "화 17:00, 목 18:00")
// · 자습실 화면(/admin/plus.html?screen=1)에 30초마다 바뀌는 QR과 숫자 4자리가 떠요.
//   학생은 휴대폰으로 QR을 찍거나, 공용 태블릿(/plus.html)에 숫자 4자리를 넣고 → 반·이름·본인번호로 출석해요.
// · 수업 시각 10분 안에 출석 = '출석', 그 뒤(3시간 안) = '지각'. 출석하면 바로 학부모님께 참여 알림.
// · 수업 시각 10분이 지나도록 출석이 없으면 '미참여'로 기록하고 학부모님께 알림. (반 일정에 '휴원'인 날은 '면제')
// · 미참여 확인은 ① 자습실 출석 화면이 켜져 있으면 1분마다 ② Vercel 크론(Pro) ③ GitHub Actions(5분마다, 예비)가 불러요.
//   여러 곳에서 동시에 불러도 학생·수업마다 한 번만 처리돼요.
// 노션: 🏫 플러스 수업 출결 (NOTION_PLUS_DB_ID로 바꿀 수 있음)
// 알림톡 템플릿 ID: KAKAO_TPL_PLUS_IN(참여), KAKAO_TPL_PLUS_OUT(미참여) — 없으면 문자로, 솔라피가 없으면 '발송 설정 전'으로 기록만
// ------------------------------------------------------------------
const crypto = require("crypto");
const N = require("./_notify.js");

const TPL = {
  in: {
    tplEnv: "KAKAO_TPL_PLUS_IN",
    template: "[#{학원}] 플러스 수업 참여 안내\n\n#{학생} 학생이 오늘 플러스 수업에 참여했습니다.\n\n■ 수업: #{수업}\n■ 출석: #{출석}\n\n자습실에서 학습을 시작했습니다. 문의는 학원으로 연락 주세요.",
  },
  out: {
    tplEnv: "KAKAO_TPL_PLUS_OUT",
    template: "[#{학원}] 플러스 수업 미참여 안내\n\n#{학생} 학생이 오늘 플러스 수업에 참여하지 않았습니다.\n\n■ 수업: #{수업}\n■ 확인 시각: #{확인}\n\n가정에서 한 번 확인 부탁드립니다. 문의는 학원으로 연락 주세요.",
  },
};

module.exports = function (ctx) {
  const { ALERT, notion, queryAll, P, rt, sel, clip, uuid, normId, id32, STUDENT_DB, SCHED_DB, secret, signToken, readToken, login, getLastErr } = ctx;
  const PLUS_DB = () => id32(process.env.NOTION_PLUS_DB_ID || "c539836a490b41ec98df5ddc0b384b6d");
  const PROP = "플러스 수업";
  const XPROP = "보충 수업"; // ➕ 일시적 보충: 한 줄에 하나 「2026-12-09 17:40 | 사유」 (지난 지 60일이 넘은 줄은 고칠 때 빠져요)
  const RPROP = "플러스 알림"; // 시스템용: 학생에게 보낸 수업 전 알림 표시 「2026-12-12|17:40,19:00」
  const MIN = 60000;
  const REMIND = () => Math.max(10, Math.min(180, Number(process.env.PLUS_REMIND_MIN) || 60)) * MIN; // 수업 몇 분 전에 학생에게 알릴지
  const GRACE = () => Math.max(1, Math.min(60, Number(process.env.PLUS_GRACE_MIN) || 10)) * MIN; // 이 안에 오면 '출석'
  const EARLY = 30 * MIN;   // 수업 30분 전부터 출석 가능
  const LATE_MAX = 180 * MIN; // 수업 3시간 뒤까지는 '지각'으로 출석 가능, 미참여 확인도 이 안에서만 (오래된 알림 방지)
  const WIN = 30000;        // 화면 코드가 바뀌는 간격
  const KEEP = 4;           // 지난 코드도 이만큼(약 2분)은 받아 줌
  const DAYS = "일월화수목금토";

  // ---------- 한국 시간 ----------
  const kst = (ms) => new Date((ms == null ? Date.now() : ms) + 9 * 3600e3);
  const dayOf = (ms) => kst(ms).toISOString().slice(0, 10);
  const dowOf = (ms) => kst(ms).getUTCDay();
  const hmOf = (ms) => kst(ms).toISOString().slice(11, 16);
  const isoKst = (ms) => kst(ms).toISOString().slice(0, 19) + "+09:00";
  const slotAt = (date, hm) => Date.parse(date + "T" + hm + ":00+09:00");
  const label = (date, hm) => Number(date.slice(5, 7)) + "/" + Number(date.slice(8, 10)) + "(" + DAYS[new Date(date + "T00:00:00Z").getUTCDay()] + ") " + hm;

  // "화 17:00, 목 6시 30분" → [{dow:2, hm:"17:00"}, ...]
  function parseSlots(s) {
    const out = [], seen = {};
    String(s || "").replace(/([일월화수목금토])(?:요일)?\s*(\d{1,2})\s*(?:[:시]\s*(\d{1,2})?\s*분?)?/g, function (m, d, h, mi) {
      h = Number(h); mi = Number(mi || 0);
      if (h > 23 || mi > 59) return m;
      const x = { dow: DAYS.indexOf(d), hm: String(h).padStart(2, "0") + ":" + String(mi).padStart(2, "0") };
      if (!seen[x.dow + x.hm]) { seen[x.dow + x.hm] = 1; out.push(x); }
      return m;
    });
    return out.sort((a, b) => ((a.dow + 6) % 7) - ((b.dow + 6) % 7) || (a.hm < b.hm ? -1 : 1));
  }
  const fmtSlots = (a) => a.map((x) => DAYS[x.dow] + " " + x.hm).join(", ");
  function parseExtra(s) {
    const out = [], seen = {};
    String(s || "").split(/\n|;/).forEach((ln) => {
      const m = ln.match(/(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})(?:\s*[|｜]\s*(.*))?/); if (!m || Number(m[2]) > 23 || Number(m[3]) > 59) return;
      const x = { date: m[1], hm: String(Number(m[2])).padStart(2, "0") + ":" + m[3], memo: String(m[4] || "").trim().slice(0, 80) };
      if (!seen[x.date + x.hm]) { seen[x.date + x.hm] = 1; out.push(x); }
    });
    return out.sort((a, b) => (a.date + a.hm < b.date + b.hm ? -1 : 1));
  }
  const fmtExtra = (a) => a.map((x) => x.date + " " + x.hm + (x.memo ? " | " + x.memo : "")).join("\n");
  // 그날의 수업: 매주 플러스 수업 + 그날 보충
  function slotsOn(st, date) {
    const dow = new Date(date + "T00:00:00Z").getUTCDay(), out = [], seen = {};
    (st.extras || []).forEach((x) => { if (x.date === date && !seen[x.hm]) { seen[x.hm] = 1; out.push({ hm: x.hm, kind: "보충", memo: x.memo }); } });
    if (onDate(st, date)) st.slots.forEach((x) => { if (x.dow === dow && !seen[x.hm]) { seen[x.hm] = 1; out.push({ hm: x.hm, kind: "플러스" }); } });
    return out.sort((a, b) => (a.hm < b.hm ? -1 : 1));
  }
  const kname = (k) => (k === "보충" ? "보충 수업" : "플러스 수업");
  // 학생이 스스로 고른 일정은 「· 2026-12-01부터」가 붙어요 → 그날부터 출석·미참여 확인
  const fromOf = (s) => { const m = String(s || "").match(/(\d{4}-\d{2}-\d{2})부터/); return m ? m[1] : ""; };
  const onDate = (st, date) => !st.from || date >= st.from;

  // 🙋 학생이 직접 고르는 플러스 수업 시간표 (월~금 · 1~5교시 · 일주일에 최소 1회, 최대 3회)
  const PERIODS = [["1교시", "16:20", "17:40"], ["2교시", "17:40", "19:00"], ["3교시", "19:00", "20:20"], ["4교시", "20:20", "21:40"], ["5교시", "21:40", "23:00"]];
  const PICK_DAYS = [1, 2, 3, 4, 5];
  const PICK_MIN = () => Math.max(1, Number(process.env.PLUS_PICK_MIN) || 1), PICK_MAX = () => Math.max(PICK_MIN(), Number(process.env.PLUS_PICK_MAX) || 3);
  const CUTOFF = "15:00"; // 이 시각 전에 바꾸면 오늘부터, 뒤에 바꾸면 내일부터

  // ---------- 화면 코드 (QR · 숫자 4자리) ----------
  const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  function codeFor(w) {
    const h = crypto.createHmac("sha256", "cm-plus|" + secret()).update(String(w)).digest();
    return { qr: w.toString(36) + "." + b64u(h.subarray(0, 9)), pin: String(h.readUInt32BE(12) % 10000).padStart(4, "0") };
  }
  function proofOk(p) {
    p = String(p || "").trim(); if (!p) return "";
    const w = Math.floor(Date.now() / WIN);
    for (let i = 0; i < KEEP; i++) { const c = codeFor(w - i); if (p === c.pin) return "숫자"; if (p === c.qr) return "QR"; }
    return "";
  }
  const fails = new Map(); // 코드를 계속 틀리면 잠시 막기 (숫자 맞히기 방지)
  const blocked = (ip) => { const e = fails.get(ip); return !!e && Date.now() - e.t < 10 * MIN && e.n >= 40; }; // 학원 와이파이는 학생 모두 같은 주소라 넉넉하게
  const fail = (ip) => { const e = fails.get(ip); if (!e || Date.now() - e.t >= 10 * MIN) fails.set(ip, { n: 1, t: Date.now() }); else e.n++; if (fails.size > 3000) fails.clear(); };
  function proof(p, ip) {
    if (blocked(ip)) return { status: 429, msg: "숫자를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요." };
    const how = proofOk(p);
    if (!how) { fail(ip); return { status: 403, expired: true, msg: "화면의 숫자가 바뀌었거나 맞지 않아요. 자습실 화면의 숫자를 다시 넣어 주세요." }; }
    return { status: 200, how };
  }

  // ---------- 학생 ----------
  function readStu(p) {
    return { id: normId(p.id), name: P.title(p, "이름"), cls: P.sel(p, "반") || "기타", slots: parseSlots(P.text(p, PROP)), slotText: P.text(p, PROP), from: fromOf(P.text(p, PROP)), extras: parseExtra(P.text(p, XPROP)),
      phone: (p.properties["학부모 연락처"] || {}).phone_number || "", mute: P.chk(p, "알림 끄기"), state: P.sel(p, "상태"), hasPin: !!P.text(p, "본인번호"),
      ssubs: (ALERT().subsOf(p, "학생 알림 구독") || []).length, remind: P.text(p, RPROP), page: p };
  }
  const active = (s) => !["휴원", "퇴원"].includes(s.state);
  // 학생 DB에 「보충 수업」 칸이 없으면 만들어요 (없는 칸으로 거르면 노션이 오류를 내요)
  let xOk = null;
  async function ensureExtra() {
    if (xOk !== null && (xOk || Date.now() - xOk.t < 600000)) return xOk === true;
    const d = await notion("databases/" + STUDENT_DB(), "GET", null, 2);
    if (d && d.properties && d.properties[XPROP]) return (xOk = true);
    const u = d ? await notion("databases/" + STUDENT_DB(), "PATCH", { properties: { [XPROP]: { rich_text: {} } } }, 2) : null;
    if (u && u.properties && u.properties[XPROP]) return (xOk = true);
    xOk = { t: Date.now() }; return false;
  }
  let cache = { t: 0, list: null };
  async function scheduled(fresh) {
    if (!fresh && cache.list && Date.now() - cache.t < 60000) return cache.list;
    const x = await ensureExtra();
    const f = { property: PROP, rich_text: { is_not_empty: true } };
    const rows = await queryAll(STUDENT_DB(), { filter: x ? { or: [f, { property: XPROP, rich_text: { is_not_empty: true } }] } : f, sorts: [{ property: "이름", direction: "ascending" }] }, 6);
    if (!rows) return null;
    cache = { t: Date.now(), list: rows.map(readStu).filter((s) => active(s) && (s.slots.length || s.extras.length)) };
    return cache.list;
  }
  async function student(sid) {
    const p = await notion("pages/" + id32(sid), "GET");
    return p && normId(p.parent && p.parent.database_id) === normId(STUDENT_DB()) ? readStu(p) : null;
  }

  // 반 일정에 '휴원'인 날
  async function closedOn(date) {
    if (!SCHED_DB) return { all: false, cls: new Set() };
    const rows = await queryAll(SCHED_DB(), { filter: { and: [{ property: "날짜", date: { equals: date } }, { property: "종류", select: { equals: "휴원" } }, { property: "사용", checkbox: { equals: true } }] } }, 1);
    const cls = new Set((rows || []).map((p) => P.text(p, "반").trim()));
    return { all: cls.has("전체"), cls };
  }

  // ---------- 출결 기록 ----------
  const keyOf = (sid, date, hm) => normId(sid) + "|" + date + "|" + hm;
  function readRec(p) {
    const k = P.text(p, "키").split("|"), at = P.date(p, "출석 시각");
    const en = P.date(p, "마친 시각");
    return { id: normId(p.id), url: p.url, key: P.text(p, "키"), sid: P.rel(p, "학생")[0] || k[0] || "", title: P.title(p, "기록"), cls: P.text(p, "반"), date: k[1] || "", hm: k[2] || "",
      state: P.sel(p, "상태"), at: at && at.start ? hmOf(Date.parse(at.start)) : "", atMs: at && at.start ? Date.parse(at.start) : 0, end: en && en.start ? hmOf(Date.parse(en.start)) : "", how: P.sel(p, "방법"), notice: P.text(p, "알림 결과"), memo: P.text(p, "메모"), created: p.created_time };
  }
  async function byKey(key) {
    const rows = await queryAll(PLUS_DB(), { filter: { property: "키", rich_text: { equals: key } }, sorts: [{ timestamp: "created_time", direction: "ascending" }] }, 1);
    return rows && rows.filter((p) => !p.archived).map(readRec);
  }
  async function onDay(date) {
    const rows = await queryAll(PLUS_DB(), { filter: { property: "키", rich_text: { contains: "|" + date + "|" } } }, 4);
    return rows && rows.map(readRec);
  }
  const kindOn = (st, date, hm) => ((st.extras || []).some((x) => x.date === date && x.hm === hm) ? "보충" : "플러스");
  function recProps(st, date, hm, extra) {
    return Object.assign({
      "기록": { title: rt(st.name + " · " + label(date, hm) + (kindOn(st, date, hm) === "보충" ? " · 보충" : "")) }, "학생": { relation: [{ id: uuid(st.id) }] }, "반": { rich_text: rt(st.cls) },
      "수업 시각": { date: { start: date + "T" + hm + ":00+09:00" } }, "키": { rich_text: rt(keyOf(st.id, date, hm)) },
    }, extra);
  }
  const stamp = () => hmOf() + " ";
  // 🔔 앱 알림(무료) 먼저 → 설정에 따라 앱 알림을 못 받는 부모님께만 문자(마침 알림은 앱 알림만)
  async function notify(kind, st, vars) {
    const tag = stamp() + ({ in: "참여 알림: ", out: "미참여 알림: ", end: "마침 알림: " })[kind];
    const M = {
      in: { title: "🏫 " + (vars.종류 || "플러스 수업") + " 출석", body: st.name + " 학생이 " + vars.수업 + "에 출석했어요.\n출석 " + vars.출석 },
      out: { title: "⚠️ " + (vars.종류 || "플러스 수업") + " 미참여", body: st.name + " 학생이 " + vars.수업 + "에 아직 오지 않았어요. (확인 " + vars.확인 + ")\n가정에서 한 번 확인 부탁드려요." },
      end: { title: "🏁 " + (vars.종류 || "플러스 수업") + " 마침", body: st.name + " 학생이 " + vars.수업 + "을 마쳤어요.\n" + vars.시간 },
    }[kind];
    const sms = kind !== "end" && !st.mute && N.phone(st.phone) ? async () => { const r = (await N.sendMany([{ to: st.phone, vars }], TPL[kind]))[0] || {}; return { ok: r.ok, msg: r.how === "off" ? "" : r.msg }; } : null;
    try { const d = await ALERT().deliver(st.id, Object.assign({ kind: "플러스 수업", by: "자동 알림", tag: "plus-" + kind + "-" + st.id }, M), sms); return tag + d.note; }
    catch (e) { return tag + "알림 실패"; }
  }
  // 🏁 수업 마치기: 오늘 출석한 기록에 「마친 시각」을 남기고 부모님께 알림
  let endProp = false;
  async function ensureEndProp() {
    if (endProp) return true;
    const d = await notion("databases/" + PLUS_DB(), "GET", null, 2); if (!d) return false;
    if (d.properties && d.properties["마친 시각"]) return (endProp = true);
    const u = await notion("databases/" + PLUS_DB(), "PATCH", { properties: { "마친 시각": { date: {} } } }, 2);
    return (endProp = !!(u && u.properties && u.properties["마친 시각"]));
  }
  async function checkOut(sid) {
    const now = Date.now(), date = dayOf(now);
    const st = await student(sid); if (!st) return { status: 404, msg: "학생을 찾지 못했어요." };
    if (!(await ensureEndProp())) return { status: 502, msg: "노션 출결 DB에 「마친 시각」 칸을 만들지 못했어요. 선생님께 알려 주세요.", debug: getLastErr() };
    const recs = await onDay(date); if (!recs) return { status: 502, msg: "출결 기록을 읽지 못했어요.", debug: getLastErr() };
    const mine = recs.filter((r) => normId(r.sid) === normId(st.id) && (r.state === "출석" || r.state === "지각")).sort((a, b) => (a.hm < b.hm ? 1 : -1));
    if (!mine.length) return { status: 400, msg: "오늘 출석한 기록이 없어요. 먼저 「✅ 출석하기」를 해 주세요." };
    const r = mine.find((x) => !x.end);
    if (!r) return { status: 200, already: true, name: st.name, cls: st.cls, slot: label(date, mine[0].hm), at: mine[0].at, end: mine[0].end };
    const mins = r.atMs ? Math.max(0, Math.round((now - r.atMs) / MIN)) : null;
    if (mins != null && mins < 5 && !process.env.PLUS_TEST) return { status: 400, msg: "출석한 지 " + mins + "분밖에 안 됐어요. 플러스 수업을 다 마친 뒤에 눌러 주세요." };
    const pg = await notion("pages/" + id32(r.id), "PATCH", { properties: { "마친 시각": { date: { start: isoKst(now) } } } });
    if (!pg) return { status: 502, msg: "저장하지 못했어요. 다시 해 주세요.", debug: getLastErr() };
    const kn = kname(kindOn(st, date, r.hm));
    const note = await notify("end", st, { 학생: st.name, 종류: kn, 수업: label(date, r.hm) + " " + kn, 시간: (r.at ? r.at + " 출석 → " : "") + hmOf(now) + " 마침" + (mins != null ? " (" + (mins >= 60 ? Math.floor(mins / 60) + "시간 " : "") + (mins % 60) + "분 공부)" : "") });
    await notion("pages/" + id32(r.id), "PATCH", { properties: { "알림 결과": { rich_text: rt(addNote(r.notice, note)) } } }, 2);
    return { status: 200, out: true, name: st.name, cls: st.cls, slot: label(date, r.hm), kind: kn, at: r.at, end: hmOf(now), mins };
  }
  const addNote = (old, s) => clip((old ? old + "\n" : "") + s, 1900);

  // ---------- 출석 ----------
  function slotNow(st, now) {
    const date = dayOf(now);
    const c = slotsOn(st, date).map((x) => ({ date, hm: x.hm, kind: x.kind, t: slotAt(date, x.hm) }))
      .filter((x) => now >= x.t - EARLY && now <= x.t + LATE_MAX);
    c.sort((a, b) => Math.abs(now - a.t) - Math.abs(now - b.t));
    return c[0] || null;
  }
  const busy = new Set();
  async function checkIn(sid, how) {
    const now = Date.now();
    const st = await student(sid);
    if (!st) return { status: 404, msg: "학생을 찾지 못했어요." };
    if (!st.slots.length && !st.extras.length) return { status: 400, msg: "플러스 수업 시간이 아직 등록되지 않았어요. 선생님께 말씀해 주세요." };
    const c = slotNow(st, now);
    if (!c && st.slots.length && !onDate(st, dayOf(now))) return { status: 400, msg: st.name + " 학생이 새로 고른 플러스 수업은 " + st.from.slice(5).replace("-", "/") + "부터예요. (내 플러스 수업: " + fmtSlots(st.slots) + ")" };
    if (!c) { const nx = st.extras.filter((x) => x.date >= dayOf(now))[0]; return { status: 400, msg: "지금은 " + st.name + " 학생의 플러스 수업 시간이 아니에요. (내 플러스 수업: " + (fmtSlots(st.slots) || "없음") + (nx ? " · 보충: " + label(nx.date, nx.hm) : "") + ")" }; }
    const key = keyOf(st.id, c.date, c.hm);
    if (busy.has(key)) return { status: 409, msg: "출석을 처리하고 있어요. 잠시만 기다려 주세요." };
    busy.add(key);
    try {
      const rows = await byKey(key);
      if (!rows) return { status: 502, msg: "출결 기록을 읽지 못했어요. 선생님께 알려 주세요.", debug: getLastErr() };
      const old = rows[0];
      if (old && (old.state === "출석" || old.state === "지각")) return { status: 200, already: true, name: st.name, cls: st.cls, state: old.state, at: old.at, slot: label(c.date, c.hm), kind: kname(c.kind) };
      const late = now > c.t + GRACE(), state = late ? "지각" : "출석", lateMin = Math.max(0, Math.round((now - c.t) / MIN));
      const props = { "상태": sel(state), "출석 시각": { date: { start: isoKst(now) } }, "방법": sel(how) };
      const pg = old ? await notion("pages/" + id32(old.id), "PATCH", { properties: props }) : await notion("pages", "POST", { parent: { database_id: PLUS_DB() }, properties: recProps(st, c.date, c.hm, props) });
      if (!pg) return { status: 502, msg: "출석을 저장하지 못했어요. 다시 해 주세요.", debug: getLastErr() };
      const note = await notify("in", st, { 학생: st.name, 종류: kname(c.kind), 수업: label(c.date, c.hm) + " " + kname(c.kind), 출석: hmOf(now) + (late ? " (" + lateMin + "분 늦게 출석)" : " (정시 출석)") });
      await notion("pages/" + id32(pg.id), "PATCH", { properties: { "알림 결과": { rich_text: rt(addNote(old && old.notice, note)) } } }, 2);
      return { status: 200, name: st.name, cls: st.cls, state, at: hmOf(now), slot: label(c.date, c.hm), kind: kname(c.kind), late: lateMin };
    } finally { busy.delete(key); }
  }

  // ---------- 🧑‍🎓 수업 전 학생 알림 (플러스·보충 수업 약 1시간 전, 학생 알림을 켠 학생만) ----------
  const periodOf = (hm) => PERIODS.find((p) => p[1] === hm);
  async function remind(list, now, date) {
    const todo = [];
    list.forEach((st) => {
      if (!st.ssubs) return;
      const sent = st.remind.indexOf(date + "|") === 0 ? st.remind.slice(11).split(",") : [];
      slotsOn(st, date).forEach((x) => { const t = slotAt(date, x.hm); if (now >= t - REMIND() && now <= t - 3 * MIN && !sent.includes(x.hm)) todo.push({ st, x, sent }); });
    });
    if (!todo.length) return 0;
    const closed = await closedOn(date);
    if (!(await ALERT().ensureSubProp(RPROP))) return 0;
    let n = 0;
    for (const d of todo) {
      const st = d.st, x = d.x;
      if (closed.all || closed.cls.has(st.cls)) continue;
      const mark = date + "|" + d.sent.concat(x.hm).join(",");
      const up = await notion("pages/" + id32(st.id), "PATCH", { properties: { [RPROP]: { rich_text: rt(mark) } } }, 2);
      if (!up) continue; // 보낸 표시를 못 남기면 보내지 않아요 (같은 알림이 여러 번 가지 않게)
      st.remind = mark;
      const pr = periodOf(x.hm), mins = Math.max(1, Math.round((slotAt(date, x.hm) - now) / MIN));
      const r = await ALERT().deliverStudent(st.page || st.id, { kind: "플러스 수업", by: "자동 알림", noLog: true, tag: "s-plus-" + date + "-" + x.hm,
        title: "🏫 오늘 " + x.hm + " " + kname(x.kind) + (x.kind === "보충" ? " (보강)" : ""),
        body: st.name + " 학생, " + mins + "분 뒤 " + x.hm + (pr ? "~" + pr[2] + " (" + pr[0] + ")" : "") + " " + kname(x.kind) + "이 있어요." + (x.memo ? "\n■ " + x.memo : "") + "\n자습실 화면의 QR이나 숫자로 출석해요." }).catch(() => null);
      if (r && r.ok) n++;
    }
    return n;
  }
  // 선생님이 일정을 바꾸면 학생에게도 알려요 (학생 알림함에 남아요)
  async function tellStudent(st, me, title, body, tag) {
    try { const r = await ALERT().deliverStudent(st.page || st.id, { kind: "플러스 수업", by: (me && me.name ? me.name + " 선생님" : "선생님"), tag, title, body }); return r && r.note ? r.note : ""; } catch (e) { return ""; }
  }

  // ---------- 미참여 확인 ----------
  let lastTick = 0, ticking = false;
  async function tick(force) {
    if (ticking || (!force && Date.now() - lastTick < 40000)) return { ok: true, skipped: true };
    ticking = true; lastTick = Date.now();
    try {
      const now = Date.now(), date = dayOf(now), dow = dowOf(now);
      const list = await scheduled(true);
      if (!list) return { ok: false, msg: "학생 명단을 읽지 못했어요.", debug: getLastErr() };
      let reminded = 0; try { reminded = await remind(list, now, date); } catch (e) { reminded = -1; }
      const due = [];
      list.forEach((st) => slotsOn(st, date).forEach((x) => { const t = slotAt(date, x.hm); if (now >= t + GRACE() && now <= t + LATE_MAX) due.push({ st, hm: x.hm, kind: x.kind }); }));
      if (!due.length) return { ok: true, due: 0, reminded };
      const recs = await onDay(date);
      if (!recs) return { ok: false, msg: "출결 기록을 읽지 못했어요. 노션 🏫 플러스 수업 출결에 'cmacademy 학습인증' 연결이 있는지 확인해 주세요.", debug: getLastErr() };
      const have = new Set(recs.map((r) => r.key));
      const todo = due.filter((d) => !have.has(keyOf(d.st.id, date, d.hm)));
      if (!todo.length) return { ok: true, due: due.length, absent: 0, reminded };
      const closed = await closedOn(date);
      let absent = 0, exempt = 0;
      for (const d of todo) {
        const st = d.st, key = keyOf(st.id, date, d.hm);
        if (closed.all || closed.cls.has(st.cls)) {
          const pg = await notion("pages", "POST", { parent: { database_id: PLUS_DB() }, properties: recProps(st, date, d.hm, { "상태": sel("면제"), "메모": { rich_text: rt("반 일정: 휴원") } }) });
          if (pg) exempt++; continue;
        }
        const pg = await notion("pages", "POST", { parent: { database_id: PLUS_DB() }, properties: recProps(st, date, d.hm, { "상태": sel("미참여") }) });
        if (!pg) continue;
        const rows = await byKey(key); // 동시에 두 곳에서 처리했으면 먼저 만든 쪽만 남김
        if (rows && rows.length > 1 && rows[0].id !== normId(pg.id)) { await notion("pages/" + id32(pg.id), "PATCH", { archived: true }, 2); continue; }
        const note = await notify("out", st, { 학생: st.name, 종류: kname(d.kind), 수업: label(date, d.hm) + " " + kname(d.kind), 확인: hmOf(now) });
        await notion("pages/" + id32(pg.id), "PATCH", { properties: { "알림 결과": { rich_text: rt(note) } } }, 2);
        absent++;
      }
      return { ok: true, due: due.length, absent, exempt, reminded };
    } catch (e) { return { ok: false, msg: clip(e && e.message, 200) }; }
    finally { ticking = false; }
  }

  // ---------- 오늘 현황 ----------
  async function board(date, cls) {
    date = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : dayOf();
    const dow = new Date(date + "T00:00:00Z").getUTCDay();
    const [list, recs] = await Promise.all([scheduled(), onDay(date)]);
    if (!list || !recs) return null;
    const by = new Map(recs.map((r) => [r.key, r])), now = Date.now(), out = [];
    list.forEach((st) => { if (cls && st.cls !== cls) return; slotsOn(st, date).forEach((x) => {
      const r = by.get(keyOf(st.id, date, x.hm)), t = slotAt(date, x.hm);
      out.push({ sid: st.id, name: st.name, cls: st.cls, hm: x.hm, kind: x.kind, xmemo: x.memo || "", state: r ? r.state : now < t + GRACE() ? "대기" : "확인 중", at: r ? r.at : "", end: r ? r.end : "", how: r ? r.how : "", notice: r ? r.notice : "", memo: r ? r.memo : "", rec: r ? r.id : "", url: r ? r.url : "" });
    }); });
    out.sort((a, b) => (a.hm < b.hm ? -1 : a.hm > b.hm ? 1 : a.name < b.name ? -1 : 1));
    return { date, label: label(date, "").trim(), list: out };
  }

  // ---------- 학생 화면 (/plus.html) ----------
  // 오늘 플러스 수업이 있는 학생만 반별로 (화면 숫자를 맞혀야 볼 수 있음)
  async function today(b, ip) {
    const pr = proof(b.proof, ip); if (pr.status !== 200) return pr;
    const list = await scheduled(); if (!list) return { status: 502, msg: "명단을 불러오지 못했어요." };
    const now = Date.now(), dow = dowOf(now), date = dayOf(now), m = new Map();
    if (b.mode === "out") { // 🏁 수업 마치기: 오늘 출석하고 아직 안 마친 학생
      const recs = await onDay(date); if (!recs) return { status: 502, msg: "출결 기록을 읽지 못했어요." };
      const open = new Map(); recs.filter((r) => (r.state === "출석" || r.state === "지각") && !r.end).forEach((r) => open.set(normId(r.sid), r));
      list.forEach((st) => { const r = open.get(normId(st.id)); if (!r) return; if (!m.has(st.cls)) m.set(st.cls, []); m.get(st.cls).push({ id: st.id, name: st.name, hasPin: st.hasPin, hm: r.at + " 출석" }); });
      return { status: 200, how: pr.how, mode: "out", classes: Array.from(m.keys()).sort().map((c) => ({ cls: c, students: m.get(c) })) };
    }
    list.forEach((st) => { const sl = slotsOn(st, date).filter((x) => now >= slotAt(date, x.hm) - EARLY && now <= slotAt(date, x.hm) + LATE_MAX); if (!sl.length) return;
      if (!m.has(st.cls)) m.set(st.cls, []); m.get(st.cls).push({ id: st.id, name: st.name, hasPin: st.hasPin, hm: sl.map((x) => x.hm + (x.kind === "보충" ? " 보충" : "")).join(", ") }); });
    return { status: 200, how: pr.how, classes: Array.from(m.keys()).sort().map((c) => ({ cls: c, students: m.get(c) })) };
  }
  async function check(b, ip) {
    const pr = proof(b.proof, ip); if (pr.status !== 200) return pr;
    const lg = await login(clip(b.sid, 60), String(b.pin || ""), !!b.setPin);
    if (lg.status !== 200) return { status: lg.status, msg: lg.msg, needSet: lg.needSet };
    if (b.setPin) cache.t = 0; // 방금 번호를 정했으면 명단을 새로 읽게
    if (b.mode === "out") return checkOut(lg.sid);
    return checkIn(lg.sid, b.how === "QR" || pr.how === "QR" ? "QR" : "숫자");
  }

  // ---------- 출석 화면 (자습실) ----------
  const screenToken = (me) => signToken({ sc: "ps", by: me.name, exp: Date.now() + 365 * 864e5 });
  async function screen(b) {
    const t = readToken(b.screen); if (!t || t.sc !== "ps") return { status: 401, msg: "출석 화면을 다시 켜 주세요. (선생님 화면 → 출석 화면 켜기)" };
    const w = Math.floor(Date.now() / WIN), c = codeFor(w);
    const out = { status: 200, qr: c.qr, pin: c.pin, left: WIN - (Date.now() % WIN), now: hmOf() };
    if (b.board) { tick(false).catch(() => {}); const bd = await board(); if (bd) out.board = bd; }
    return out;
  }

  // ---------- 🙋 학생: 내 플러스 수업 시간 고르기 (/플러스/) ----------
  const slotKey = (dow, hm) => dow + "|" + hm;
  const STD = new Set(); PICK_DAYS.forEach((d) => PERIODS.forEach((p) => STD.add(slotKey(d, p[1]))));
  async function studentPick(act, b, who) {
    const st = await student(who.sid); if (!st) return { status: 404, msg: "학생을 찾지 못했어요." };
    if (!active(st)) return { status: 403, msg: "지금은 플러스 수업을 고를 수 없어요. 선생님께 말씀해 주세요." };
    if (act === "s_plus_get") {
      const list = await scheduled(); const counts = {};
      (list || []).forEach((o) => { if (normId(o.id) === normId(st.id)) return; o.slots.forEach((x) => { const k = slotKey(x.dow, x.hm); counts[k] = (counts[k] || 0) + 1; }); });
      return { status: 200, name: st.name, cls: st.cls, mine: st.slots.map((x) => slotKey(x.dow, x.hm)), mineText: fmtSlots(st.slots), from: st.from, other: st.slots.filter((x) => !STD.has(slotKey(x.dow, x.hm))).map((x) => DAYS[x.dow] + " " + x.hm),
        periods: PERIODS.map((p) => ({ name: p[0], start: p[1], end: p[2] })), days: PICK_DAYS.map((d) => ({ dow: d, name: DAYS[d] })), min: PICK_MIN(), max: PICK_MAX(), counts: list ? counts : null, cutoff: CUTOFF, now: hmOf(), today: dayOf() };
    }
    if (act === "s_plus_save") {
      const raw = Array.isArray(b.picks) ? b.picks.slice(0, 20).map(String) : [], picks = [...new Set(raw)];
      if (picks.some((k) => !STD.has(k))) return { status: 400, msg: "고를 수 없는 시간이 있어요. 화면을 새로 고쳐 다시 골라 주세요." };
      if (picks.length < PICK_MIN()) return { status: 400, msg: "플러스 수업은 일주일에 최소 " + PICK_MIN() + "번 골라야 해요." };
      if (picks.length > PICK_MAX()) return { status: 400, msg: "플러스 수업은 일주일에 최대 " + PICK_MAX() + "번까지 고를 수 있어요." };
      const sl = picks.map((k) => ({ dow: Number(k.split("|")[0]), hm: k.split("|")[1] })).sort((a, c) => ((a.dow + 6) % 7) - ((c.dow + 6) % 7) || (a.hm < c.hm ? -1 : 1));
      const now = Date.now(), today = dayOf(now), from = hmOf(now) < CUTOFF ? today : dayOf(now + 864e5);
      const same = fmtSlots(sl) === fmtSlots(st.slots);
      if (same) return { status: 200, same: true, slots: fmtSlots(sl), from: st.from || "" };
      const text = fmtSlots(sl) + " · " + from + "부터";
      const up = await notion("pages/" + id32(st.id), "PATCH", { properties: { [PROP]: { rich_text: rt(text) } } });
      if (!up) return { status: 502, msg: "저장하지 못했어요. 잠시 뒤 다시 해 주세요.", debug: getLastErr() };
      cache.t = 0;
      return { status: 200, slots: fmtSlots(sl), from, before: fmtSlots(st.slots) };
    }
    return { status: 400, msg: "action" };
  }

  // ---------- 선생님 ----------
  async function teacher(act, b, me) {
    if (act === "t_plus_list") {
      const cls = clip(b.cls, 40);
      const rows = await queryAll(STUDENT_DB(), cls ? { filter: { property: "반", select: { equals: cls } }, sorts: [{ property: "이름", direction: "ascending" }] } : { filter: { property: PROP, rich_text: { is_not_empty: true } }, sorts: [{ property: "이름", direction: "ascending" }] }, 6);
      if (!rows) return { status: 502, msg: "학생 명단을 읽지 못했어요.", debug: getLastErr() };
      const ok = await notion("databases/" + PLUS_DB(), "GET", null, 1);
      return { status: 200, dbOk: !!ok, dbErr: ok ? null : getLastErr(), students: rows.map(readStu).filter(active).map((s) => ({ id: s.id, name: s.name, cls: s.cls, slots: fmtSlots(s.slots), raw: s.slotText, extras: s.extras.filter((x) => x.date >= dayOf()), phone: !!N.phone(s.phone), mute: s.mute, from: s.from || "" })), mode: { in: N.mode(TPL.in), out: N.mode(TPL.out) }, periods: PERIODS.map((p) => ({ name: p[0], start: p[1], end: p[2] })) };
    }
    if (act === "t_plus_board") { const bd = await board(clip(b.date, 10), clip(b.cls, 40)); return bd ? Object.assign({ status: 200 }, bd) : { status: 502, msg: "출결 기록을 읽지 못했어요. 노션 🏫 플러스 수업 출결에 'cmacademy 학습인증' 연결이 있는지 확인해 주세요.", debug: getLastErr() }; }
    if (act === "t_plus_set") {
      const raw = clip(b.slots, 200), sl = parseSlots(raw);
      if (raw.trim() && !sl.length) return { status: 400, msg: "요일과 시각을 '화 17:00'처럼 써 주세요." };
      const st = await student(b.sid); if (!st) return { status: 404, msg: "학생을 찾지 못했어요." };
      const up = await notion("pages/" + id32(st.id), "PATCH", { properties: { [PROP]: { rich_text: rt(fmtSlots(sl)) } } });
      cache.t = 0;
      if (!up) return { status: 502, msg: "저장하지 못했어요.", debug: getLastErr() };
      const note = sl.length && fmtSlots(sl) !== fmtSlots(st.slots) && b.notify !== false ? await tellStudent(st, me, "🏫 플러스 수업 시간이 바뀌었어요", st.name + " 학생, 이제 매주 " + fmtSlots(sl) + "에 플러스 수업이 있어요.", "s-plus-set-" + st.id) : "";
      return { status: 200, slots: fmtSlots(sl), note };
    }
    if (act === "t_plus_set_many") { // 여러 학생 일정을 한 번에 (같은 시간 학생 묶어 넣기)
      const items = Array.isArray(b.items) ? b.items.slice(0, 80) : [];
      if (!items.length) return { status: 400, msg: "학생을 골라 주세요." };
      const results = new Array(items.length);
      let k = 0;
      const one = async () => {
        while (k < items.length) {
          const n = k++, it = items[n] || {}, raw = clip(it.slots, 200), sl = parseSlots(raw);
          if (raw.trim() && !sl.length) { results[n] = { ok: false, msg: "요일·시각 형식" }; continue; }
          const st = await student(it.sid);
          if (!st) { results[n] = { ok: false, msg: "학생 없음" }; continue; }
          const up = await notion("pages/" + id32(st.id), "PATCH", { properties: { [PROP]: { rich_text: rt(fmtSlots(sl)) } } });
          if (up && sl.length && fmtSlots(sl) !== fmtSlots(st.slots) && b.notify !== false) await tellStudent(st, me, "🏫 플러스 수업 시간이 바뀌었어요", st.name + " 학생, 이제 매주 " + fmtSlots(sl) + "에 플러스 수업이 있어요.", "s-plus-set-" + st.id);
          results[n] = up ? { ok: true, slots: fmtSlots(sl) } : { ok: false, msg: "저장 실패" };
        }
      };
      await Promise.all([one(), one(), one()]);
      cache.t = 0;
      return { status: 200, results, ok: results.every((r) => r && r.ok) };
    }
    if (act === "t_plus_mark") { // 선생님이 직접: 면제(미리 결석 연락) · 출석 · 미참여 — 알림은 보내지 않아요
      const state = ["출석", "지각", "미참여", "면제"].includes(b.state) ? b.state : null;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null, hm = /^\d{2}:\d{2}$/.test(b.hm || "") ? b.hm : null;
      if (!state || !date || !hm) return { status: 400, msg: "날짜·시각·상태를 확인해 주세요." };
      const st = await student(b.sid); if (!st) return { status: 404, msg: "학생을 찾지 못했어요." };
      const rows = await byKey(keyOf(st.id, date, hm)); if (!rows) return { status: 502, msg: "출결 기록을 읽지 못했어요.", debug: getLastErr() };
      const memo = clip(b.memo, 300) || (state === "면제" ? "미리 연락" : "") ;
      const props = { "상태": sel(state), "방법": sel("선생님"), "메모": { rich_text: rt(clip((memo ? memo + " · " : "") + me.name + " 선생님 " + dayOf().slice(5) + " " + hmOf(), 500)) } };
      if ((state === "출석" || state === "지각") && !(rows[0] && rows[0].at)) props["출석 시각"] = { date: { start: date + "T" + hm + ":00+09:00" } };
      const pg = rows[0] ? await notion("pages/" + id32(rows[0].id), "PATCH", { properties: props }) : await notion("pages", "POST", { parent: { database_id: PLUS_DB() }, properties: recProps(st, date, hm, props) });
      return pg ? { status: 200 } : { status: 502, msg: "저장하지 못했어요.", debug: getLastErr() };
    }
    if (act === "t_plus_extras") { // ➕ 앞으로의 보충 (지난 14일 포함)
      if (!(await ensureExtra())) return { status: 502, msg: "학생 DB에 「보충 수업」 칸을 만들지 못했어요.", debug: getLastErr() };
      const rows = await queryAll(STUDENT_DB(), { filter: { property: XPROP, rich_text: { is_not_empty: true } }, sorts: [{ property: "이름", direction: "ascending" }] }, 4);
      if (!rows) return { status: 502, msg: "학생 명단을 읽지 못했어요.", debug: getLastErr() };
      const since = dayOf(Date.now() - 14 * 864e5), list = [];
      rows.map(readStu).filter(active).forEach((s) => s.extras.forEach((x) => { if (x.date >= since) list.push({ sid: s.id, name: s.name, cls: s.cls, date: x.date, hm: x.hm, memo: x.memo, label: label(x.date, x.hm) }); }));
      list.sort((a, b) => (a.date + a.hm < b.date + b.hm ? -1 : a.date + a.hm > b.date + b.hm ? 1 : a.name < b.name ? -1 : 1));
      return { status: 200, list, today: dayOf() };
    }
    if (act === "t_plus_extra_add" || act === "t_plus_extra_del") {
      if (!(await ensureExtra())) return { status: 502, msg: "학생 DB에 「보충 수업」 칸을 만들지 못했어요.", debug: getLastErr() };
      const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null, hm = /^\d{2}:\d{2}$/.test(b.hm || "") ? b.hm : null;
      if (!date || !hm) return { status: 400, msg: "보충 날짜와 시각을 골라 주세요." };
      const add = act === "t_plus_extra_add";
      if (add && date < dayOf()) return { status: 400, msg: "지난 날짜에는 보충을 넣을 수 없어요." };
      const sids = (Array.isArray(b.sids) ? b.sids : [b.sid]).filter(Boolean).slice(0, 60), memo = clip(String(b.memo || "").replace(/[\n|｜;]/g, " "), 60), results = [];
      if (!sids.length) return { status: 400, msg: "학생을 골라 주세요." };
      let k = 0;
      const one = async () => {
        while (k < sids.length) {
          const n = k++, st = await student(sids[n]); if (!st) { results[n] = { ok: false, msg: "학생 없음" }; continue; }
          const keep = st.extras.filter((x) => x.date >= dayOf(Date.now() - 60 * 864e5) && !(x.date === date && x.hm === hm));
          if (add) keep.push({ date, hm, memo });
          keep.sort((a, c) => (a.date + a.hm < c.date + c.hm ? -1 : 1));
          const up = await notion("pages/" + id32(st.id), "PATCH", { properties: { [XPROP]: { rich_text: rt(clip(fmtExtra(keep), 1900)) } } });
          if (!up) { results[n] = { ok: false, name: st.name, msg: "저장 실패" }; continue; }
          let note = "";
          if (add ? b.notify !== false : date >= dayOf()) { // 🧑‍🎓 학생 본인에게도 (학생 알림을 켠 학생은 휴대폰 알림, 모두 학생 알림함에 남아요)
            const sn = add ? await tellStudent(st, me, "📅 보충 수업(보강)이 잡혔어요", st.name + " 학생 보충 수업이 잡혔어요.\n■ " + label(date, hm) + (memo ? "\n■ " + memo : "") + "\n자습실 화면의 QR이나 숫자로 출석해요.", "s-plus-extra-" + date + hm)
              : await tellStudent(st, me, "📅 보충 수업 취소", st.name + " 학생 " + label(date, hm) + " 보충 수업이 취소됐어요.", "s-plus-extra-del-" + date + hm);
            if (sn) note = sn; // 학부모 알림 결과가 있으면 뒤에 붙여요
          }
          if (add && b.notify !== false) { // 📱 학부모 앱으로 보충 안내 (무료 앱 알림)
            try { const d = await ALERT().deliver(st.id, { kind: "플러스 수업", by: me.name + " 선생님", tag: "plus-extra-" + st.id + "-" + date + hm, title: "📅 보충 수업 안내", body: st.name + " 학생 보충 수업이 잡혔어요.\n■ " + label(date, hm) + (memo ? "\n■ " + memo : "") + "\n학원 자습실에서 출석해요." }); note = d.note + (note ? " · " + note : ""); } catch (e) { note = "알림 실패"; }
          } else if (!add && b.notify) {
            try { const d = await ALERT().deliver(st.id, { kind: "플러스 수업", by: me.name + " 선생님", tag: "plus-extra-del-" + st.id + "-" + date + hm, title: "📅 보충 수업 취소", body: st.name + " 학생 " + label(date, hm) + " 보충 수업이 취소됐어요." }); note = d.note + (note ? " · " + note : ""); } catch (e) { note = "알림 실패"; }
          }
          results[n] = { ok: true, name: st.name, note };
        }
      };
      await Promise.all([one(), one(), one()]);
      cache.t = 0;
      return { status: 200, results, ok: results.every((r) => r && r.ok), label: label(date, hm) };
    }
    if (act === "t_plus_screen") return { status: 200, screen: screenToken(me) };
    if (act === "t_plus_tick") { lastTick = 0; return Object.assign({ status: 200 }, await tick(true)); }
    if (act === "t_plus_template") {
      const sv = { 학원: N.ACADEMY(), 학생: "김민준", 수업: "11/17(화) 17:00 플러스 수업" };
      return { status: 200, in: { template: TPL.in.template, sample: N.fill(Object.assign({ 출석: "17:03 (정시 출석)" }, sv), TPL.in.template), mode: N.mode(TPL.in), env: TPL.in.tplEnv },
        out: { template: TPL.out.template, sample: N.fill(Object.assign({ 확인: "17:10" }, sv), TPL.out.template), mode: N.mode(TPL.out), env: TPL.out.tplEnv } };
    }
    return { status: 400, msg: "action" };
  }

  // ---------- 👪 학부모 앱: 플러스·보충 수업 일정과 최근 출결 ----------
  async function forParent(sid) {
    const st = await student(sid); if (!st) return null;
    const rows = await queryAll(PLUS_DB(), { filter: { property: "학생", relation: { contains: uuid(st.id) } }, sorts: [{ property: "수업 시각", direction: "descending" }] }, 1);
    const today = dayOf(), recent = (rows || []).filter((p) => !p.archived).map(readRec).filter((r) => r.date && r.date <= today).slice(0, 8)
      .map((r) => ({ date: r.date, hm: r.hm, label: label(r.date, r.hm), kind: /보충/.test(r.title) ? "보충" : "플러스", state: r.state, at: r.at, end: r.end }));
    const todayList = slotsOn(st, today).map((x) => x.hm);
    if (!st.slots.length && !st.extras.length && !recent.length) return null;
    return { slots: st.slots.map((x) => ({ day: DAYS[x.dow], hm: x.hm, end: (PERIODS.find((p) => p[1] === x.hm) || [])[2] || "", period: (PERIODS.find((p) => p[1] === x.hm) || [])[0] || "" })), from: st.from && st.from > today ? st.from : "",
      extras: st.extras.filter((x) => x.date >= today).slice(0, 10).map((x) => ({ date: x.date, hm: x.hm, memo: x.memo, label: label(x.date, x.hm) })), recent, today: todayList };
  }

  // ---------- 🧑‍🎓 학생 과제 화면: 내 플러스·보충 수업 일정 ----------
  async function forStudent(sid) {
    const st = await student(sid); if (!st || (!st.slots.length && !st.extras.length)) return null;
    const now = Date.now(), today = dayOf(now), up = [];
    for (let i = 0; i < 14 && up.length < 4; i++) { const d = dayOf(now + i * 864e5); slotsOn(st, d).forEach((x) => { if (slotAt(d, x.hm) + 80 * MIN > now && up.length < 4) up.push({ date: d, hm: x.hm, kind: x.kind, memo: x.memo || "", label: label(d, x.hm), today: d === today, end: (periodOf(x.hm) || [])[2] || "" }); }); }
    return { slots: fmtSlots(st.slots), from: st.from && st.from > today ? st.from : "", next: up, extras: st.extras.filter((x) => x.date >= today).slice(0, 6).map((x) => ({ label: label(x.date, x.hm), memo: x.memo })), push: st.ssubs > 0, remindMin: Math.round(REMIND() / MIN) };
  }

  return { forStudent, forParent, parseSlots, fmtSlots, codeFor, proofOk, tick, today, check, screen, teacher, board, studentPick, PERIODS, TPL };
};
