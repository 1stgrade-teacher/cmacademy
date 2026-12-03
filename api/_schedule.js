// api/_schedule.js — 📅 반 일정: 단어시험·평가·휴원 같은 일정을 미리 넣어 두면 학생 달력·다가오는 일정·학부모 앱에 보여요
// 노션: 📅 반 일정 (일정명 · 반 · 날짜 · 종류 · 범위 · 메모 · 사용 · 만든 선생님)
//   반에 '전체'를 쓰면 모든 반에 보여요. 과제와 달리 제출·알림은 없어요.
module.exports = function (ctx) {
  const { notion, queryAll, P, rt, sel, clip, normId, id32, getLastErr } = ctx;
  const SCHED_DB = () => id32(process.env.NOTION_SCHED_DB_ID || "f99ae2309c3c44a4931cb6316fbe6c2d");
  const KINDS = ["단어시험", "단어 외우기", "듣기시험", "주간평가", "월간평가", "분기평가", "행사", "휴원", "기타"];
  const ALL = "전체";
  const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const addDays = (s, n) => new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

  // ⏰ 날짜 칸에 시각이 있으면(2026-12-04T17:00+09:00) 한국 시각으로 읽어요
  const kHm = (iso) => { if (!iso || String(iso).length <= 10) return ""; const t = Date.parse(iso); if (isNaN(t)) return ""; const k = new Date(t + 9 * 3600e3); return String(k.getUTCHours()).padStart(2, "0") + ":" + String(k.getUTCMinutes()).padStart(2, "0"); };
  const kDay = (iso) => { if (!iso) return ""; if (String(iso).length <= 10) return String(iso).slice(0, 10); const t = Date.parse(iso); return isNaN(t) ? String(iso).slice(0, 10) : new Date(t + 9 * 3600e3).toISOString().slice(0, 10); };
  const isHm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || "");
  function read(p) {
    const d = P.date(p, "날짜");
    return { id: normId(p.id), title: P.title(p, "일정명"), cls: P.text(p, "반"), date: d && d.start ? kDay(d.start) : "", time: d ? kHm(d.start) : "", end: d && d.end ? kHm(d.end) : "", kind: P.sel(p, "종류") || "기타",
      range: P.text(p, "범위"), memo: P.text(p, "메모"), active: P.chk(p, "사용"), pid: P.text(p, "시험지"), notify: P.chk(p, "알림"), sent: P.chk(p, "알림 보냄"), at: p.created_time || "" };
  }
  const forCls = (cls) => (cls ? { or: [{ property: "반", rich_text: { equals: cls } }, { property: "반", rich_text: { equals: ALL } }] } : null);

  async function between(cls, from, to, onlyActive) { // from ≤ 날짜 < to
    const and = [{ property: "날짜", date: { on_or_after: from } }, { property: "날짜", date: { before: to } }];
    const fc = forCls(cls); if (fc) and.push(fc);
    if (onlyActive) and.push({ property: "사용", checkbox: { equals: true } });
    const rows = await queryAll(SCHED_DB(), { filter: { and }, sorts: [{ property: "날짜", direction: "ascending" }] }, 3);
    return rows ? rows.map(read) : null;
  }
  async function month(cls, ym, onlyActive) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym || "")) return { status: 400, msg: "달을 다시 골라 주세요." };
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const list = await between(cls, ym + "-01", new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), onlyActive);
    return list ? { status: 200, list } : { status: 502, msg: "일정을 읽지 못했어요.", debug: getLastErr() };
  }
  // 학생·학부모: 오늘부터 days일 안의 일정
  async function upcoming(cls, days) {
    const t = today();
    return (await between(cls, t, addDays(t, days || 21), true)) || [];
  }
  const pub = (e) => ({ title: e.title, date: e.date, time: e.time || undefined, end: e.end || undefined, kind: e.kind, range: e.range, memo: e.memo, pid: e.pid || undefined });

  // 새 칸(시험지·알림·알림 보냄)이 없으면 한 번 만들어요
  let colsOk = false;
  async function ensureCols() {
    if (colsOk) return true;
    const d = await notion("databases/" + SCHED_DB(), "GET", null, 2); if (!d) return false;
    const need = {}; if (!d.properties["시험지"]) need["시험지"] = { rich_text: {} }; if (!d.properties["알림"]) need["알림"] = { checkbox: {} }; if (!d.properties["알림 보냄"]) need["알림 보냄"] = { checkbox: {} };
    if (Object.keys(need).length && !(await notion("databases/" + SCHED_DB(), "PATCH", { properties: need }, 2))) return false;
    return (colsOk = true);
  }

  function props(me, it) {
    const o = {
      "일정명": { title: rt(clip(it.title, 120)) }, "반": { rich_text: rt(clip(it.cls, 40)) },
      "날짜": { date: isHm(it.time) ? { start: it.date + "T" + it.time + ":00+09:00", end: isHm(it.end) && it.end > it.time ? it.date + "T" + it.end + ":00+09:00" : null } : { start: it.date } },
      "종류": sel(KINDS.includes(it.kind) ? it.kind : "기타"), "범위": { rich_text: rt(clip(it.range, 200)) }, "메모": { rich_text: rt(clip(it.memo, 500)) },
      "사용": { checkbox: it.active !== false },
    };
    if (me && !it.id) o["만든 선생님"] = { rich_text: rt(clip(me, 40)) };
    if (colsOk) {
      if (it.pid !== undefined) o["시험지"] = { rich_text: rt(clip(it.pid, 40)) };
      if (it.notify !== undefined) o["알림"] = { checkbox: !!it.notify };
      if (it.resend) o["알림 보냄"] = { checkbox: false }; // 날짜·시간을 바꾸면 알림을 다시 보낼 수 있게
    }
    return o;
  }
  async function isSched(id) {
    const p = await notion("pages/" + id, "GET", null, 2);
    return !!(p && p.parent && normId(p.parent.database_id) === normId(SCHED_DB()) && !p.archived);
  }
  // 여러 일정 한 번에 저장 (id 있으면 고치기). items: [{ id?, cls, date, kind, title, range, memo, active }]
  async function save(me, items) {
    const L = (Array.isArray(items) ? items : []).slice(0, 200);
    if (!L.length) return { status: 400, msg: "저장할 일정이 없어요." };
    const bad = L.filter((it) => !isDay(it.date) || !clip(it.cls, 40) || !clip(it.title, 120));
    if (bad.length) return { status: 400, msg: "날짜·반·일정명이 빠진 일정이 " + bad.length + "개 있어요." };
    if (L.some((it) => it.pid !== undefined || it.notify !== undefined)) await ensureCols();
    let made = 0, updated = 0; const failed = [], ids = [];
    for (let i = 0; i < L.length; i += 3) {
      const part = L.slice(i, i + 3);
      const done = await Promise.all(part.map(async (it) => {
        const id = clip(it.id, 60);
        if (id) {
          if (!(await isSched(id))) return null;
          const pg = await notion("pages/" + id, "PATCH", { properties: props(me, it) }, 2);
          if (pg) updated++; return pg ? normId(pg.id) : null;
        }
        const pg = await notion("pages", "POST", { parent: { database_id: SCHED_DB() }, properties: props(me, it) }, 2);
        if (pg) made++; return pg ? normId(pg.id) : null;
      }));
      done.forEach((x, k) => { ids.push(x); if (!x) failed.push(part[k].date + " " + part[k].title); });
    }
    return { status: made + updated ? 200 : 502, made, updated, failed, ids, msg: made + updated ? "" : "저장하지 못했어요.", debug: failed.length ? getLastErr() : undefined };
  }
  async function del(ids) {
    let n = 0;
    for (const raw of (Array.isArray(ids) ? ids : [ids]).slice(0, 100)) {
      const id = clip(raw, 60); if (!id) continue;
      if ((await isSched(id)) && (await notion("pages/" + id, "PATCH", { archived: true }, 2))) n++;
    }
    return { status: 200, removed: n };
  }
  async function markSent(id) { return !!(await notion("pages/" + id, "PATCH", { properties: { "알림 보냄": { checkbox: true } } }, 2)); }
  async function get(id) { const p = await notion("pages/" + clip(id, 60), "GET", null, 2); return p && !p.archived && normId(p.parent && p.parent.database_id) === normId(SCHED_DB()) ? read(p) : null; }
  return { SCHED_DB, KINDS, ALL, month, upcoming, between, pub, save, del, read, get, markSent, ensureCols, today, addDays };
};
