// api/_homework.js — 📸 사진 과제: 선생님이 과제를 내고 → 학생이 사진으로 제출 → 마감이 지나면 미제출 학생 학부모님께 알림톡
// 노션: 📸 과제(HW_DB) · 📮 과제 제출(SUB_DB, 한 줄 = 학생 × 과제) · 학생 DB의 '학부모 연락처'·'알림 끄기'
// 마감 확인(hw_cron)은 GitHub Actions가 30분마다 불러요. 여러 번 불러도 과제마다 한 번만 처리해요.
const N = require("./_notify.js");

module.exports = function (ctx) {
  const { notion, queryAll, P, rt, sel, clip, uuid, normId, id32, roster, STUDENT_DB, listenUnit, getLastErr, ALERT, CERT_DB, lecInfo, lsSubs } = ctx;
  const crypto = require("crypto");
  const HW_DB = () => id32(process.env.NOTION_HW_DB_ID || "284584e0b6d64f2297137ffdcb2b6298");
  const SUB_DB = () => id32(process.env.NOTION_HWSUB_DB_ID || "f81f921219e94f6cb1afd0b9c58338df");
  const NV = "2022-06-28";

  // 한국 시간 "2026-11-05T21:00" ↔ 노션 날짜
  const toNotionDue = (s) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s || "") ? s + ":00+09:00" : null);
  const kst = (iso) => { const d = new Date(Date.parse(iso) + 9 * 3600e3); return d.toISOString().slice(0, 16); };
  const dueLabel = (iso) => { if (!iso) return ""; const s = kst(iso), d = new Date(Date.parse(iso) + 9 * 3600e3); return Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) + "(" + "일월화수목금토"[d.getUTCDay()] + ") " + s.slice(11, 16); };
  const dueOf = (p) => { const d = P.date(p, "마감"); if (!d || !d.start) return null; return /T/.test(d.start) ? d.start : d.start + "T23:59:00+09:00"; };

  // 🗓 공개일: 이 날 0시(한국 시간)부터 학생에게 보여요. 비어 있으면 바로 보여요. (월간 계획으로 미리 넣어 둔 과제가 한꺼번에 보이지 않게)
  const showOf = (p) => { const d = P.date(p, "공개일"); return d && d.start ? String(d.start).slice(0, 10) : ""; };
  const shownAt = (show) => (show ? Date.parse(show + "T00:00:00+09:00") : 0);
  const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  function readHw(p) {
    const due = dueOf(p), show = showOf(p);
    return { id: normId(p.id), url: p.url, title: P.title(p, "과제명"), cls: P.text(p, "반"), desc: P.text(p, "설명"), due, dueKst: due ? kst(due) : "", dueLabel: dueLabel(due), active: P.chk(p, "사용"), notify: P.chk(p, "알림 보내기"), done: P.chk(p, "알림 처리"), teacher: P.text(p, "만든 선생님"), past: !!due && Date.parse(due) <= Date.now(), show, hidden: !!show && shownAt(show) > Date.now(), dict: dictOf(p), ls: lsOf(p), targets: P.rel(p, TKEY), plus: P.chk(p, PKEY), lec: lecOf(p), created: p.created_time || "" };
  }
  // 🎬 인강 과제: '인강' 칸에 {"u":[강의 과 id…], "np":1} — 학생의 「학습 인증」 기록(📺 인증 DB)과 맞춰 이행률·빠진 강의를 보여 줘요
  //   np = 사진 제출 없이 인강 인증만으로 끝나는 과제 (다 인증하면 '제출', 마감 뒤에 끝내면 '지각 제출')
  const LKEY = "인강";
  function lecOf(p) {
    try { const j = JSON.parse(P.text(p, LKEY) || "null"); if (!j || !Array.isArray(j.u)) return null;
      const list = j.u.map((u) => lecInfo && lecInfo(String(u))).filter(Boolean); return list.length ? { list, np: !!j.np } : null; } catch (e) { return null; }
  }
  const pct100 = (v) => (typeof v === "number" ? Math.round(v <= 1.5 ? v * 100 : v) : null);
  const pathOf = (url) => { try { return decodeURIComponent(new URL(url).pathname).replace(/^\/+/, "").normalize("NFC"); } catch (e) { return ""; } };
  // 인증을 몇 날부터 쳐 줄까: 공개일(없으면 과제를 만든 날)보다 7일 전부터 (미리 들은 것도 인정)
  const sinceOf = (h) => (h.show ? Date.parse(h.show + "T00:00:00+09:00") : Date.parse(h.created || "") || Date.parse(h.due) - 14 * 864e5) - 7 * 864e5;
  function readCert(p) {
    return { sid: P.rel(p, "학생 페이지")[0] || "", at: (P.date(p, "제출시각") || {}).start || p.created_time || "", path: pathOf((p.properties["강의 링크"] || {}).url || ""), watch: pct100(P.num(p, "시청률")), verdict: P.sel(p, "판정") };
  }
  async function certsSince(ms, sid) { // sid가 있으면 그 학생만, 없으면 모든 학생 → [{ sid, at, path, watch, verdict }]
    if (!CERT_DB) return [];
    const and = [{ property: "제출시각", date: { on_or_after: new Date(ms).toISOString().slice(0, 10) } }]; // 날짜만 (정확한 시각은 lecEval에서 다시 걸러요)
    if (sid) and.push({ property: "학생 페이지", relation: { contains: uuid(sid) } });
    const rows = await queryAll(CERT_DB(), { filter: { and }, sorts: [{ property: "제출시각", direction: "ascending" }] }, sid ? 3 : 8);
    return (rows || []).map(readCert).filter((c) => c.path);
  }
  function lecEval(h, certs) { // 한 학생의 인증 기록 → 강의마다 ✅ 마감 전 / 🕓 마감 뒤 / ❌ 안 함
    const due = Date.parse(h.due), since = sinceOf(h);
    const items = h.lec.list.map((l) => {
      const f = String(l.f).normalize("NFC");
      const mine = certs.filter((c) => (c.path === f || c.path.endsWith("/" + f)) && Date.parse(c.at) >= since);
      const on = mine.filter((c) => Date.parse(c.at) <= due), c = on.length ? on[on.length - 1] : mine[mine.length - 1];
      return { t: l.t, b: l.b, c: l.c, f: l.f, s: l.s || undefined, st: c ? (Date.parse(c.at) <= due ? "ok" : "late") : "none", at: c ? kst(c.at) : "", watch: c ? c.watch : null, verdict: c ? c.verdict : "" };
    });
    const done = items.filter((x) => x.st !== "none").length, onTime = items.filter((x) => x.st === "ok").length;
    return { total: items.length, done, onTime, rate: Math.round((done / items.length) * 100), np: !!h.lec.np, items, miss: items.filter((x) => x.st === "none").map((x) => x.t) };
  }
  // 과제 상태: 인강만 과제(np)는 인증 기록으로, 나머지는 사진 제출로
  function stOf(h, s, lec) {
    if (h.lec && h.lec.np && lec) return lec.done === lec.total ? (lec.onTime === lec.total ? "제출" : "지각 제출") : h.past ? "미제출" : "";
    return s ? s.status : h.past ? "미제출" : "";
  }
  async function lecFor(sid, hws) { // 한 학생의 인강 과제들 → Map(과제 id → 결과)
    const L = hws.filter((h) => h.lec); const out = new Map(); if (!L.length || !sid) return out;
    const certs = await certsSince(Math.min.apply(null, L.map(sinceOf)), sid).catch(() => []);
    L.forEach((h) => out.set(h.id, lecEval(h, certs)));
    return out;
  }
  const lecLine = (r) => "🎬 인강 인증 " + r.done + "/" + r.total + (r.miss.length ? " · 빠진 강의: " + r.miss.slice(0, 4).join(", ") + (r.miss.length > 4 ? " 외 " + (r.miss.length - 4) + "개" : "") : "");
  // 👤 대상 학생: 비어 있으면 반 전체 과제, 학생을 고르면 그 학생들만 보는 추가과제 (노션 '대상 학생' 관계 칸, 최대 25명)
  const TKEY = "대상 학생";
  const PKEY = "플러스 수업과제"; // 🏫 체크하면 플러스 수업(자습실) 때 할 과제 — 학생·학부모 화면과 알림에 「🏫 플러스 수업과제」로 보여요
  const PLBL = "🏫 플러스 수업과제";
  const forMe = (h, sid) => !h.targets || !h.targets.length || h.targets.includes(normId(sid));
  const onlyTargets = (h, ros) => (h.targets && h.targets.length ? (ros || []).filter((st) => h.targets.includes(normId(st.id))) : ros);
  // 🎧 받아쓰기 숙제: '받아쓰기' 칸에 {"u": 듣기 회차 id, "r": 빈칸 비율} — 비어 있으면 사진 과제
  function dictOf(p) { try { const j = JSON.parse(P.text(p, "받아쓰기") || "null"); return j && j.u ? { u: String(j.u), r: Math.min(0.6, Math.max(0.1, +j.r || 0.3)) } : null; } catch (e) { return null; } }
  // 🎧 듣기 앱 숙제: '듣기앱' 칸에 {"s": 듣기 앱 세트 id, "t": 세트 이름} — 학생이 /listening/ 에서 그 세트를 제출하면 제출 기록이 저절로 생겨요
  const LSKEY = "듣기앱", LSSUB = "듣기앱 제출";
  //   p = 1 → 사진 과제 안의 「듣기 앱 부분」: 과제 제출(사진)은 따로 하고, 받아쓰기·쉐도잉 녹음을 했는지는 듣기 앱 제출 기록으로 자동 체크
  function lsOf(p) { try { const j = JSON.parse(P.text(p, LSKEY) || "null"); return j && j.s ? { s: String(j.s), t: String(j.t || ""), p: j.p ? 1 : 0 } : null; } catch (e) { return null; } }
  const lsPub = (h) => (h.ls ? { s: h.ls.s, t: h.ls.t, p: h.ls.p || 0 } : undefined);
  const lsWhole = (h) => !!(h.ls && !h.ls.p), lsIsPart = (h) => !!(h.ls && h.ls.p);
  // 학생별 듣기 앱 부분 상태: 마감 전에 낸 것 중 마지막 → 없으면 마감 뒤 마지막(늦게 함). key = 과제 id | 학생 id
  async function lsPartsFor(list, sid) {
    const parts = (list || []).filter(lsIsPart), out = new Map();
    if (!parts.length || !lsSubs) return out;
    const since = Math.min.apply(null, parts.map((h) => Date.parse(h.created || "") || Date.parse(h.due) - 30 * 864e5)) - 30 * 864e5;
    let subs = []; try { subs = await lsSubs(Array.from(new Set(parts.map((h) => h.ls.s))), since); } catch (e) { console.error("[hw] ls", e); return out; }
    const me = sid ? normId(sid) : null;
    for (const h of parts) {
      const due = Date.parse(h.due), g = new Map();
      subs.filter((x) => x.setId === h.ls.s && (!me || x.sid === me)).forEach((x) => { if (!g.has(x.sid)) g.set(x.sid, []); g.get(x.sid).push(x); });
      g.forEach((L, k) => {
        L.sort((a, b) => b.at - a.at); const x = L.find((y) => y.at <= due) || L[0];
        out.set(h.id + "|" + k, { id: x.id, at: kst(new Date(x.at).toISOString()), late: x.at > due, avg: x.avg, dd: x.dictDone, dt: x.dictTotal, rd: x.reqDone, rt: x.reqTotal, rc: x.recCount, n: L.length, ts: x.test || null });
      });
    }
    return out;
  }
  const lsPartOf = (m, h, sid) => (lsIsPart(h) ? m.get(h.id + "|" + normId(sid)) || null : undefined);
  const propOk = {};
  async function ensureProp(db, name, def) { // 칸이 없으면 한 번 만들기
    const key = db + "|" + name; if (propOk[key]) return true;
    const d = await notion("databases/" + db, "GET", null, 2); if (!d) return false;
    if (d.properties && d.properties[name]) return (propOk[key] = true);
    const u = await notion("databases/" + db, "PATCH", { properties: { [name]: def } }, 2);
    return (propOk[key] = !!(u && u.properties && u.properties[name]));
  }
  // 노션 📸 과제 DB에 '공개일'(날짜) 칸이 없으면 한 번 만들어요. 못 만들면 공개일 없이 저장해요.
  let showProp = null;
  async function ensureShowProp() {
    if (showProp !== null) return showProp;
    const d = await notion("databases/" + HW_DB(), "GET", null, 2);
    if (!d) return false; // 다음에 다시 확인
    if (d.properties && d.properties["공개일"]) return (showProp = d.properties["공개일"].type === "date");
    const u = await notion("databases/" + HW_DB(), "PATCH", { properties: { "공개일": { date: {} } } }, 2);
    return (showProp = !!(u && u.properties && u.properties["공개일"]));
  }
  function hwProps(b, title, cls, due) {
    return { "과제명": { title: rt(title) }, "반": { rich_text: rt(cls) }, "마감": { date: { start: due } }, "설명": { rich_text: rt(clip(b.desc, 1500)) }, "사용": { checkbox: b.active !== false }, "알림 보내기": { checkbox: !!b.notify } };
  }
  // 💬 선생님 답글: 과제 제출 줄의 「선생님 답글」 칸 — 「내용\n— 선생님 · 12/9 00:30」
  const REPLY = "선생님 답글";
  function readReply(t) {
    t = String(t || "").trim(); if (!t) return null;
    const m = t.match(/\n— ([^\n]*?) · (\d{1,2}\/\d{1,2} \d{2}:\d{2})$/);
    return m ? { text: t.slice(0, m.index).trim(), by: m[1], at: m[2] } : { text: t, by: "", at: "" };
  }
  function readSub(p) {
    const files = ((p.properties["사진"] || {}).files || []).map((f) => ({ name: f.name, url: (f.file && f.file.url) || (f.external && f.external.url) || "" })).filter((f) => f.url);
    return { id: normId(p.id), url: p.url, sid: P.rel(p, "학생")[0] || "", hw: P.rel(p, "과제")[0] || "", status: P.sel(p, "상태"), at: (P.date(p, "제출 시각") || {}).start || "", memo: P.text(p, "학생 메모"), notice: P.text(p, "알림 결과"), checked: P.chk(p, "선생님 확인"), files, score: P.text(p, "받아쓰기 결과"), lsSub: P.text(p, LSSUB), reply: readReply(P.text(p, REPLY)) };
  }
  const subsOf = (hwId) => queryAll(SUB_DB(), { filter: { property: "과제", relation: { contains: uuid(hwId) } } }, 3);

  // ---------- 노션에 사진 올리기 (만들기 → 보내기 → 1시간 안에 제출 줄에 붙이기) ----------
  async function uploadPhoto(name, type, b64) {
    const buf = Buffer.from(String(b64 || ""), "base64");
    if (!buf.length) return { error: "사진이 비어 있어요." };
    if (buf.length > 3.5 * 1024 * 1024) return { error: "사진이 너무 커요. 다시 찍어 주세요." };
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return { error: "사진 파일만 올릴 수 있어요." };
    const fname = clip(String(name || "photo.jpg").replace(/[^\w.\-가-힣]/g, "_"), 60) || "photo.jpg";
    const H = { Authorization: "Bearer " + process.env.NOTION_TOKEN, "Notion-Version": NV };
    try {
      let r = await fetch("https://api.notion.com/v1/file_uploads", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, H), body: JSON.stringify({ filename: fname, content_type: type }) });
      let j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) return { error: "사진을 올리지 못했어요. (" + (j.message || r.status) + ")" };
      const fd = new FormData(); fd.append("file", new Blob([buf], { type }), fname);
      r = await fetch("https://api.notion.com/v1/file_uploads/" + j.id + "/send", { method: "POST", headers: H, body: fd });
      const s = await r.json().catch(() => ({}));
      if (!r.ok || (s.status && s.status !== "uploaded")) return { error: "사진을 보내지 못했어요. (" + (s.message || r.status) + ")" };
      return { fid: j.id, name: fname };
    } catch (e) { return { error: "사진을 올리지 못했어요. 인터넷 연결을 확인해 주세요." }; }
  }

  // ---------- 학생 ----------
  async function studentList(who) {
    const rows = await queryAll(HW_DB(), { filter: { and: [{ property: "반", rich_text: { equals: who.cls } }, { property: "사용", checkbox: { equals: true } }] }, sorts: [{ property: "마감", direction: "descending" }] }, 2);
    if (!rows) return null;
    const list = rows.map(readHw).filter((h) => h.due && !h.hidden && forMe(h, who.sid) && Date.parse(h.due) > Date.now() - 21 * 864e5).slice(0, 20);
    const [mine, lecs, lsp] = await Promise.all([queryAll(SUB_DB(), { filter: { property: "학생", relation: { contains: uuid(who.sid) } } }, 2), lecFor(who.sid, list), lsPartsFor(list, who.sid)]);
    const by = new Map((mine || []).map(readSub).map((s) => [s.hw, s]));
    return list.sort((a, b) => (a.past - b.past) || (a.past ? Date.parse(b.due) - Date.parse(a.due) : Date.parse(a.due) - Date.parse(b.due)))
      .map((h) => { const s = by.get(h.id), lec = lecs.get(h.id); const st = h.lec && h.lec.np ? stOf(h, s, lec) : s ? s.status : ""; return { only: !!(h.targets && h.targets.length), plus: !!h.plus, id: h.id, title: h.title, desc: h.desc, due: h.dueKst, dueLabel: h.dueLabel, past: h.past, status: st === "미제출" ? "" : st, at: s && s.at ? kst(s.at) : "", n: s ? s.files.length : 0, dict: !!h.dict, ls: lsPub(h), lsPart: lsPartOf(lsp, h, who.sid), score: s ? s.score : "", lec: lec || undefined, memo: s ? s.memo : "", reply: s ? s.reply : null }; });
  }
  // 🗓 학생 달력: 이 달 우리 반 과제. 공개 전 과제는 제목·마감만 (설명·번호 없이 → 열기 전엔 낼 수 없어요)
  async function studentMonth(who, ym) {
    const r = await monthRows(who.cls, ym);
    if (r.status !== 200) return r;
    const list = r.list.filter((h) => h.active && forMe(h, who.sid));
    const open = list.filter((h) => !h.hidden);
    const [mine, lecs, lsp] = open.length ? await Promise.all([queryAll(SUB_DB(), { filter: { property: "학생", relation: { contains: uuid(who.sid) } } }, 2), lecFor(who.sid, open), lsPartsFor(open, who.sid)]) : [[], new Map(), new Map()];
    const by = new Map((mine || []).map(readSub).map((s) => [s.hw, s]));
    return { status: 200, list: list.map((h) => {
      if (h.hidden) return { hidden: true, title: h.title, due: h.dueKst, dueLabel: h.dueLabel, show: h.show };
      const s = by.get(h.id), lec = lecs.get(h.id); const st = h.lec && h.lec.np ? stOf(h, s, lec) : s ? s.status : ""; return { only: !!(h.targets && h.targets.length), plus: !!h.plus, id: h.id, title: h.title, desc: h.desc, due: h.dueKst, dueLabel: h.dueLabel, past: h.past, status: st === "미제출" ? "" : st, at: s && s.at ? kst(s.at) : "", n: s ? s.files.length : 0, dict: !!h.dict, ls: lsPub(h), lsPart: lsPartOf(lsp, h, who.sid), score: s ? s.score : "", lec: lec || undefined, memo: s ? s.memo : "", reply: s ? s.reply : null };
    }) };
  }
  async function studentSubmit(who, b) {
    const hp = await notion("pages/" + id32(b.id), "GET");
    if (!hp || normId(hp.parent && hp.parent.database_id) !== normId(HW_DB())) return { status: 404, msg: "과제를 찾지 못했어요." };
    const hw = readHw(hp);
    if (!hw.active || hw.cls !== who.cls || !forMe(hw, who.sid)) return { status: 403, msg: "우리 반 과제가 아니에요." };
    if (hw.hidden) return { status: 403, msg: "아직 열리지 않은 과제예요. " + Number(hw.show.slice(5, 7)) + "/" + Number(hw.show.slice(8, 10)) + "부터 낼 수 있어요." };
    if (hw.dict) return { status: 400, msg: "받아쓰기 숙제는 화면에서 듣고 빈칸을 채워 내요." };
    if (lsWhole(hw)) return { status: 400, msg: "이 과제는 🎧 듣기 앱에서 하고 [제출]을 누르면 저절로 제출돼요." };
    if (hw.lec && hw.lec.np) return { status: 400, msg: "이 과제는 사진 없이 강의를 듣고 「학습 인증」을 하면 끝나요." };
    const files = (Array.isArray(b.files) ? b.files : []).filter((f) => f && /^[0-9a-f-]{32,36}$/i.test(String(f.fid))).slice(0, 100); // 노션 파일 칸 최대 100개
    if (!files.length) return { status: 400, msg: "사진을 한 장 이상 올려 주세요." };
    const late = hw.due && Date.parse(hw.due) < Date.now();
    const props = {
      "상태": sel(late ? "지각 제출" : "제출"), "제출 시각": { date: { start: new Date().toISOString() } }, "학생 메모": { rich_text: rt(clip(b.memo, 500)) },
      "사진": { files: files.map((f) => ({ type: "file_upload", file_upload: { id: String(f.fid) }, name: clip(f.name, 60) || "photo.jpg" })) },
    };
    const ex = (await subsOf(hw.id) || []).map((p) => ({ p, s: readSub(p) })).find((x) => x.s.sid === normId(who.sid));
    const pg = ex ? await notion("pages/" + normId(ex.p.id), "PATCH", { properties: props })
      : await notion("pages", "POST", { parent: { database_id: SUB_DB() }, properties: Object.assign({ "제목": { title: rt(who.name + " · " + hw.title) }, "과제": { relation: [{ id: uuid(hw.id) }] }, "학생": { relation: [{ id: uuid(who.sid) }] } }, props) });
    if (!pg) return { status: 502, msg: "제출하지 못했어요. 다시 해 주세요.", debug: getLastErr() };
    return { status: 200, late, again: !!ex, n: files.length };
  }

  // ---------- 선생님 ----------
  // 이 반 과제 이름·마감 (날짜 거르지 않고) — 🗓 플래너가 같은 과제를 두 번 만들지 않게
  async function teacherTitles(cls) {
    const rows = await queryAll(HW_DB(), { filter: { property: "반", rich_text: { equals: cls } } }, 4);
    return rows ? rows.map(readHw).map((h) => ({ id: h.id, title: h.title, due: h.due || "" })) : null;
  }
  async function teacherList(cls) {
    const f = cls ? { filter: { property: "반", rich_text: { equals: cls } } } : {};
    const rows = await queryAll(HW_DB(), Object.assign(f, { sorts: [{ property: "마감", direction: "descending" }] }), 2);
    if (!rows) return null;
    // 2주 넘게 남은 과제는 위 🗓 달력에서 봐요 (미리 넣어 둔 한 달 치가 목록을 채우지 않게)
    const list = rows.map(readHw).filter((h) => !h.due || Date.parse(h.due) < Date.now() + 14 * 864e5).slice(0, 40);
    const counts = await Promise.all(list.slice(0, 20).map((h) => subsOf(h.id)));
    // 🎬 인강 과제: 반 학생들의 인강 이행률 (평균 · 다 끝낸 학생 수)
    const LH = list.slice(0, 20).filter((h) => h.lec && !h.hidden), lecSum = new Map();
    if (LH.length) {
      const classes = [...new Set(LH.map((h) => h.cls))];
      const [certs, ...rosters] = await Promise.all([certsSince(Math.min.apply(null, LH.map(sinceOf))).catch(() => []), ...classes.map((c) => roster(c))]);
      const rosOf = new Map(classes.map((c, i) => [c, rosters[i] || []])), bySid = new Map();
      certs.forEach((c) => { if (!bySid.has(c.sid)) bySid.set(c.sid, []); bySid.get(c.sid).push(c); });
      LH.forEach((h) => { const ros = onlyTargets(h, rosOf.get(h.cls)) || []; if (!ros.length) return; const rs = ros.map((st) => lecEval(h, bySid.get(normId(st.id)) || []));
        lecSum.set(h.id, { rate: Math.round(rs.reduce((a, r) => a + r.rate, 0) / rs.length), full: rs.filter((r) => r.done === r.total).length, n: rs.length, total: h.lec.list.length }); });
    }
    return list.map((h, i) => { const s = (counts[i] || []).map(readSub); return Object.assign(h, { nSub: s.filter((x) => x.status === "제출").length, nLate: s.filter((x) => x.status === "지각 제출").length, nMiss: s.filter((x) => x.status === "미제출").length, counted: i < 20, lecSum: lecSum.get(h.id) }); });
  }
  async function teacherSave(me, b) {
    const title = clip(b.title, 120), cls = clip(b.cls, 40), due = toNotionDue(b.due);
    if (!title || !cls || !due) return { status: 400, msg: "과제명·반·마감 날짜와 시간을 넣어 주세요." };
    const props = hwProps(b, title, cls, due);
    let warn = "";
    if (b.showFrom !== undefined) { // 수정 화면에서 공개일을 바꿀 때만
      const show = isDay(b.showFrom) ? b.showFrom : "";
      if (await ensureShowProp()) props["공개일"] = { date: show ? { start: show } : null };
      else if (show) warn = "노션 📸 과제 DB에 「공개일」(날짜) 칸을 만들지 못해 바로 보이게 저장했어요.";
    }
    if (b.dict !== undefined) { // 🎧 받아쓰기 숙제로 저장 (빈 값이면 사진 과제)
      const d = b.dict && b.dict.u ? { u: clip(b.dict.u, 40), r: Math.min(0.6, Math.max(0.1, +b.dict.r || 0.3)) } : null;
      if (d && !(listenUnit && listenUnit(d.u))) return { status: 400, msg: "받아쓰기로 쓸 듣기 회차를 찾지 못했어요. 다시 골라 주세요." };
      if (d || b.id) { if (await ensureProp(HW_DB(), "받아쓰기", { rich_text: {} })) props["받아쓰기"] = { rich_text: rt(d ? JSON.stringify(d) : "") }; else if (d) return { status: 502, msg: "노션 📸 과제 DB에 「받아쓰기」 칸을 만들지 못했어요." }; }
    }
    if (b.ls !== undefined) { // 🎧 듣기 앱 세트 숙제 (빈 값이면 아님)
      const s = b.ls && /^(set|sample)-[a-z0-9-]{2,70}$/i.test(String(b.ls.s || "")) ? Object.assign({ s: String(b.ls.s), t: clip(b.ls.t, 80) }, b.ls.p ? { p: 1 } : {}) : null;
      if (b.ls && b.ls.s && !s) return { status: 400, msg: "듣기 앱 세트를 다시 골라 주세요." };
      if (s || b.id) { if (await ensureProp(HW_DB(), LSKEY, { rich_text: {} })) props[LSKEY] = { rich_text: rt(s ? JSON.stringify(s) : "") }; else if (s) return { status: 502, msg: "노션 📸 과제 DB에 「듣기앱」 칸을 만들지 못했어요.", debug: getLastErr() }; }
    }
    if (b.lec !== undefined) { // 🎬 인강 과제 (빈 값이면 인강 없음)
      const ids = [...new Set((b.lec && Array.isArray(b.lec.u) ? b.lec.u : []).map((x) => clip(x, 40)).filter((x) => lecInfo && lecInfo(x)))];
      if (ids.length > 40) return { status: 400, msg: "인강은 한 과제에 40개까지 고를 수 있어요." };
      if (b.lec && b.lec.np && !ids.length) return { status: 400, msg: "「인강 인증만」 과제는 강의를 하나 이상 골라 주세요." };
      if (ids.length || b.id) { if (await ensureProp(HW_DB(), LKEY, { rich_text: {} })) props[LKEY] = { rich_text: rt(ids.length ? JSON.stringify(b.lec.np ? { u: ids, np: 1 } : { u: ids }) : "") }; else if (ids.length) return { status: 502, msg: "노션 📸 과제 DB에 「인강」 칸을 만들지 못했어요.", debug: getLastErr() }; }
    }
    if (b.plus !== undefined && (b.plus || b.id)) { // 🏫 플러스 수업과제
      if (await ensureProp(HW_DB(), PKEY, { checkbox: {} })) props[PKEY] = { checkbox: !!b.plus };
      else if (b.plus) return { status: 502, msg: "노션 📸 과제 DB에 「플러스 수업과제」 칸을 만들지 못했어요.", debug: getLastErr() };
    }
    if (b.targets !== undefined) { // 👤 대상 학생 (빈 배열 = 반 전체)
      const ids = (Array.isArray(b.targets) ? b.targets : []).map((x) => normId(String(x))).filter((x) => /^[0-9a-f]{32}$/.test(x));
      if (ids.length > 25) return { status: 400, msg: "추가과제 대상은 한 번에 25명까지 고를 수 있어요." };
      if (ids.length || b.id) {
        if (await ensureProp(HW_DB(), TKEY, { relation: { database_id: uuid(STUDENT_DB()), single_property: {} } })) props[TKEY] = { relation: ids.map((x) => ({ id: uuid(x) })) };
        else if (ids.length) return { status: 502, msg: "노션 📸 과제 DB에 「대상 학생」 칸을 만들지 못했어요. 노션 연결을 확인해 주세요.", debug: getLastErr() };
      }
    }
    let pg;
    if (b.id) {
      const old = await notion("pages/" + id32(b.id), "GET");
      if (!old || normId(old.parent && old.parent.database_id) !== normId(HW_DB())) return { status: 404, msg: "과제를 찾지 못했어요." };
      if (Date.parse(due) > Date.now()) { props["알림 처리"] = { checkbox: false }; // 마감을 뒤로 미루면 다시 확인
        const f = P.text(old, SNKEY); if (/due/.test(f)) props[SNKEY] = { rich_text: rt(f.replace(/,?due/g, "")) }; } // 🧑‍🎓 마감 전 알림도 다시
      pg = await notion("pages/" + id32(b.id), "PATCH", { properties: props });
    } else {
      props["만든 선생님"] = { rich_text: rt(me.name) }; props["알림 처리"] = { checkbox: false };
      pg = await notion("pages", "POST", { parent: { database_id: HW_DB() }, properties: props });
    }
    if (!pg) return { status: 502, msg: "저장하지 못했어요.", debug: getLastErr() };
    const hw = readHw(pg);
    if (!b.id && hw.active && !hw.hidden && !hw.past) { // 🧑‍🎓 새 과제 → 학생 휴대폰 알림 (알림 켠 학생만 울려요)
      try { const n = await pushNew([hw]); if (n >= 0) await markS(hw.id, "", "new"); } catch (e) {}
    }
    return { status: 200, hw, warn };
  }

  // ---------- 🧑‍🎓 학생 알림: 새 과제 · 마감 3시간 전 ----------
  //   과제 DB 「학생 알림」 칸에 보낸 것을 적어 둬요: new(새 과제 알림) · due(마감 전 알림) → 같은 알림을 두 번 보내지 않아요
  const SNKEY = "학생 알림", DUE_BEFORE = 3 * 3600e3;
  async function markS(id, cur, add) { if (!(await ensureProp(HW_DB(), SNKEY, { rich_text: {} }))) return; const v = [...new Set(String(cur || "").split(",").concat(add).filter(Boolean))].join(","); await notion("pages/" + id32(id), "PATCH", { properties: { [SNKEY]: { rich_text: rt(v) } } }); }
  const short = (t, n) => (String(t || "").length > n ? String(t).slice(0, n - 1) + "…" : String(t || ""));
  // 새 과제 여러 개 → 학생마다 한 번에 모아서
  async function pushNew(hws) {
    const rosOf = new Map(), per = new Map();
    for (const h of hws) {
      if (!rosOf.has(h.cls)) rosOf.set(h.cls, await roster(h.cls));
      (onlyTargets(h, rosOf.get(h.cls)) || []).forEach((st) => { if (!per.has(st.id)) per.set(st.id, { st, list: [] }); per.get(st.id).list.push(h); });
    }
    const L = [...per.values()];
    return ALERT().toStudents(L.map((x) => x.st), (st) => { const list = per.get(st.id).list; const one = list.length === 1 && list[0];
      return one ? { kind: "과제", title: (one.plus ? PLBL + " · " : "📸 새 과제 · ") + short(one.title, 40), body: "마감 " + one.dueLabel + (one.desc ? "\n" + short(one.desc, 150) : ""), by: "자동 알림", tag: "hw-new-" + one.id }
        : { kind: "과제", title: "📸 새 과제 " + list.length + "개", body: list.map((h) => "· " + (h.plus ? "🏫 " : "") + short(h.title, 34) + " (마감 " + h.dueLabel + ")").join("\n"), by: "자동 알림", tag: "hw-new-" + Date.now() }; });
  }
  async function studentCron() {
    if (!(await ensureProp(HW_DB(), SNKEY, { rich_text: {} }))) return { error: "과제 DB에 「학생 알림」 칸을 만들지 못했어요." };
    const y = new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);
    const rows = await queryAll(HW_DB(), { filter: { and: [{ property: "사용", checkbox: { equals: true } }, { property: "마감", date: { on_or_after: y } }] } }, 3);
    if (!rows) return { error: "과제 목록을 읽지 못했어요." };
    const now = Date.now(), recent = (t) => t && now - t < 3 * 864e5;
    const items = rows.map((p) => Object.assign(readHw(p), { sflag: P.text(p, SNKEY) })).filter((h) => h.due && !h.past);
    // 1) 새 과제 (공개일이 된 과제 · 최근에 만든 과제)
    const fresh = items.filter((h) => !/new/.test(h.sflag) && !h.hidden && (h.show ? recent(shownAt(h.show)) : recent(Date.parse(h.created))));
    let nNew = 0; if (fresh.length) { nNew = await pushNew(fresh); for (const h of fresh) await markS(h.id, h.sflag, "new"); }
    // 2) 마감 3시간 전: 아직 안 낸 학생만
    const soon = items.filter((h) => !/due/.test(h.sflag) && !h.hidden && Date.parse(h.due) - now <= DUE_BEFORE);
    const rep = [];
    for (const hw of soon) {
      const [ros0, subs] = await Promise.all([roster(hw.cls), subsOf(hw.id)]);
      if (!ros0 || !subs) continue;
      const ros = onlyTargets(hw, ros0), have = new Set(subs.map(readSub).filter((x) => x.status !== "미제출").map((x) => x.sid));
      const lecR = new Map();
      if (hw.lec) { const certs = await certsSince(sinceOf(hw)).catch(() => []); const cBy = new Map(); certs.forEach((c) => { if (!cBy.has(c.sid)) cBy.set(c.sid, []); cBy.get(c.sid).push(c); }); ros.forEach((st) => lecR.set(st.id, lecEval(hw, cBy.get(normId(st.id)) || []))); }
      const lecShort = (st) => { const r = lecR.get(st.id); return r && r.done < r.total ? r : null; };
      const miss = ros.filter((st) => (hw.lec && hw.lec.np ? !!lecShort(st) : !have.has(st.id) || !!lecShort(st)));
      const mins = Math.max(1, Math.round((Date.parse(hw.due) - now) / 60000)), leftTxt = mins >= 60 ? Math.floor(mins / 60) + "시간" + (mins % 60 >= 10 ? " " + (mins % 60) + "분" : "") : mins + "분";
      const n = await ALERT().toStudents(miss, (st) => { const ls = lecShort(st), photo = !(hw.lec && hw.lec.np) && !have.has(st.id);
        return { kind: "과제", title: "⏰ 마감 " + leftTxt + " 전 · " + short(hw.title, 36), body: "마감 " + hw.dueLabel + "\n" + (photo ? "아직 과제를 내지 않았어요. 지금 과제 화면에서 내 주세요." : "인강 인증이 덜 됐어요.") + (ls ? "\n" + lecLine(ls) : ""), by: "자동 알림", tag: "hw-due-" + hw.id }; });
      await markS(hw.id, hw.sflag, "due");
      rep.push({ title: hw.title, cls: hw.cls, missing: miss.length, pushed: n });
    }
    return { newHw: fresh.length, newPushed: nNew, due: rep };
  }

  // ---------- 🎧 받아쓰기 숙제 ----------
  // 듣기 회차의 대본(.g-script)에서 빈칸을 만들어요. 같은 과제는 늘 같은 빈칸 (과제 id로 섞기).
  const STOP = new Set("the a an and or but so to of in on at by for with from is am are was were be been do does did have has had i you he she it we they me him her us them my your his its our their this that these those there here not no yes oh okay ok can will would could should what when where who how why".split(" "));
  function rng(seed) { let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; }; }
  const normW = (w) => String(w || "").toLowerCase().replace(/[‘’`´]/g, "'").replace(/[^a-z0-9']/g, "").replace(/^'+|'+$/g, "");
  function dictBuild(hwId, d) {
    const u = listenUnit && listenUnit(d.u); if (!u) return null;
    const R = rng(hwId + "|" + d.u), items = [], key = [];
    u.items.forEach((it, qi) => {
      const lines = String(it.script || "").split(/\n+/).map((x) => x.trim()).filter(Boolean).map((ln) => {
        const m = /^([A-Z][A-Za-z]{0,10}\s?\d?)\s*:\s*(.*)$/.exec(ln); return { sp: m ? m[1] : "", text: m ? m[2] : ln };
      });
      const toks = lines.map((l) => l.text.split(/(\s+)/)); // 낱말 + 띄어쓰기 (빈칸 후보: 3글자 이상, 쉬운 기능어·줄임말(it's, I'll) 제외)
      const cand = [];
      toks.forEach((tk, li) => tk.forEach((w, wi) => { const core = w.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""); if (core.length >= 3 && /[A-Za-z]/.test(core) && core.indexOf("'") < 0 && !STOP.has(core.toLowerCase())) cand.push([li, wi]); }));
      const want = Math.max(1, Math.round(cand.length * d.r)), chosen = new Set();
      const pool = cand.slice(); while (chosen.size < want && pool.length) { const k = Math.floor(R() * pool.length); chosen.add(pool[k].join(",")); pool.splice(k, 1); }
      items.push({ n: qi + 1, audio: it.audio, lines: lines.map((l, li) => ({ sp: l.sp, parts: toks[li].map((w, wi) => {
        if (!chosen.has(li + "," + wi)) return w;
        const mm = /^([^A-Za-z0-9']*)(.*?)([^A-Za-z0-9']*)$/.exec(w); key.push(mm[2]);
        return { b: key.length - 1, pre: mm[1], post: mm[3], len: mm[2].length };
      }) })) });
    });
    return { name: u.name, items, key };
  }
  async function dictGet(who, id) {
    const hp = await notion("pages/" + id32(id), "GET");
    if (!hp || normId(hp.parent && hp.parent.database_id) !== normId(HW_DB())) return { status: 404, msg: "과제를 찾지 못했어요." };
    const hw = readHw(hp);
    if (!hw.active || (who && (hw.cls !== who.cls || !forMe(hw, who.sid)))) return { status: 403, msg: "우리 반 과제가 아니에요." };
    if (who && hw.hidden) return { status: 403, msg: "아직 열리지 않은 과제예요." };
    if (!hw.dict) return { status: 400, msg: "받아쓰기 숙제가 아니에요." };
    const d = dictBuild(hw.id, hw.dict); if (!d) return { status: 404, msg: "듣기 회차를 찾지 못했어요. 선생님께 알려 주세요." };
    return { status: 200, hw, d };
  }
  async function studentDict(who, id) {
    const r = await dictGet(who, id); if (r.status !== 200) return r;
    return { status: 200, title: r.hw.title, desc: r.hw.desc, dueLabel: r.hw.dueLabel, due: r.hw.dueKst, past: r.hw.past, name: r.d.name, items: r.d.items, blanks: r.d.key.length };
  }
  async function studentDictSubmit(who, b) {
    const r = await dictGet(who, b.id); if (r.status !== 200) return r;
    const ans = Array.isArray(b.answers) ? b.answers : [], key = r.d.key;
    const res = key.map((k, i) => normW(ans[i]) === normW(k));
    const right = res.filter(Boolean).length, pct = key.length ? Math.round((right / key.length) * 100) : 0;
    const late = r.hw.due && Date.parse(r.hw.due) < Date.now();
    const label = right + "/" + key.length + " (" + pct + "%)";
    const props = { "상태": sel(late ? "지각 제출" : "제출"), "제출 시각": { date: { start: new Date().toISOString() } } };
    if (await ensureProp(SUB_DB(), "받아쓰기 결과", { rich_text: {} })) props["받아쓰기 결과"] = { rich_text: rt(label) };
    const wrong = key.map((k, i) => (res[i] ? null : k + "←" + clip(String(ans[i] || "(빈칸)"), 30))).filter(Boolean);
    props["학생 메모"] = { rich_text: rt(clip("🎧 받아쓰기 " + label + (wrong.length ? " · 틀린 곳: " + wrong.join(", ") : " · 모두 맞음"), 1900)) };
    const ex = (await subsOf(r.hw.id) || []).map((p) => ({ p, s: readSub(p) })).find((x) => x.s.sid === normId(who.sid));
    // 처음 제출한 점수가 기록이에요. 이미 낸 뒤 다시 풀면 연습(기록은 그대로). 미제출로 기록된 뒤 늦게 내면 지각 제출로 기록.
    if (ex && ex.s.score && /제출/.test(ex.s.status) && ex.s.status !== "미제출") return { status: 200, practice: true, first: ex.s.score, right, total: key.length, pct, res, key };
    const pg = ex ? await notion("pages/" + normId(ex.p.id), "PATCH", { properties: props })
      : await notion("pages", "POST", { parent: { database_id: SUB_DB() }, properties: Object.assign({ "제목": { title: rt(who.name + " · " + r.hw.title) }, "과제": { relation: [{ id: uuid(r.hw.id) }] }, "학생": { relation: [{ id: uuid(who.sid) }] } }, props) });
    if (!pg) return { status: 502, msg: "제출하지 못했어요. 다시 해 주세요.", debug: getLastErr() };
    return { status: 200, late, right, total: key.length, pct, res, key };
  }
  function dictPreview(u, ratio) { const d = dictBuild("preview|" + u, { u, r: Math.min(0.6, Math.max(0.1, +ratio || 0.3)) }); return d ? { status: 200, name: d.name, items: d.items, key: d.key } : { status: 404, msg: "듣기 회차를 찾지 못했어요." }; }

  // ---------- 🎧 듣기 앱 제출 → 과제 제출 기록 ----------
  // 학생이 /listening/ 에서 세트를 내면 불려요. sum: { id(접수번호), setId, setTitle, submittedAt, avgScore, reqTotal, reqDone, recCount }
  // 그 세트로 낸 우리 반(또는 나에게 낸) 과제 중 아직 안 낸 과제를 모두 '제출'(마감 뒤면 '지각 제출')로 기록해요.
  // 이미 낸 과제는 처음 기록을 그대로 둬요 (받아쓰기 숙제와 같은 규칙 — 다시 낸 건 연습).
  const lsLabel = (sum) => (sum.test && sum.test.t ? "시험 " + sum.test.c + "/" + sum.test.t + " · " : "") + "정확도 " + (Number(sum.avgScore) || 0) + "%" + (sum.reqTotal ? " · 녹음 " + (sum.reqDone || 0) + "/" + sum.reqTotal : sum.recCount ? " · 녹음 " + sum.recCount + "개" : "");
  async function lsDone(who, sum) {
    if (!who || !who.sid || !who.cls || !sum || !sum.setId) return { linked: 0 };
    const rows = await queryAll(HW_DB(), { filter: { and: [{ property: "반", rich_text: { equals: who.cls } }, { property: "사용", checkbox: { equals: true } }] } }, 2);
    const all = (rows || []).map(readHw).filter((h) => h.ls && h.ls.s === sum.setId && h.due && !h.hidden && forMe(h, who.sid));
    const parts = all.filter(lsIsPart).filter((h) => Date.parse(h.due) > Date.now() - 21 * 864e5).map((h) => h.title), hws = all.filter(lsWhole);
    if (!hws.length) return { linked: 0, parts };
    const mine = await queryAll(SUB_DB(), { filter: { property: "학생", relation: { contains: uuid(who.sid) } } }, 2);
    const by = new Map((mine || []).map((p) => ({ p, s: readSub(p) })).map((x) => [x.s.hw, x]));
    const at = new Date(Number(sum.submittedAt) || Date.now()), label = lsLabel(sum), out = { linked: 0, titles: [], kept: [], late: false, parts };
    const canLs = await ensureProp(SUB_DB(), LSSUB, { rich_text: {} }), canScore = await ensureProp(SUB_DB(), "받아쓰기 결과", { rich_text: {} });
    for (const h of hws.sort((a, b) => Date.parse(a.due) - Date.parse(b.due))) {
      const ex = by.get(h.id);
      if (ex && /제출/.test(ex.s.status) && ex.s.status !== "미제출") { out.kept.push(h.title); continue; }
      const late = Date.parse(h.due) < at.getTime();
      const props = { "상태": sel(late ? "지각 제출" : "제출"), "제출 시각": { date: { start: at.toISOString() } },
        "학생 메모": { rich_text: rt(clip("🎧 듣기 앱 「" + (sum.setTitle || h.ls.t || "") + "」 · 받아쓰기 " + label + " · 접수번호 " + (sum.id || ""), 1900)) } };
      if (canScore) props["받아쓰기 결과"] = { rich_text: rt(label) };
      if (canLs && sum.id) props[LSSUB] = { rich_text: rt(String(sum.id)) };
      const pg = ex ? await notion("pages/" + normId(ex.p.id), "PATCH", { properties: props })
        : await notion("pages", "POST", { parent: { database_id: SUB_DB() }, properties: Object.assign({ "제목": { title: rt(who.name + " · " + h.title) }, "과제": { relation: [{ id: uuid(h.id) }] }, "학생": { relation: [{ id: uuid(who.sid) }] } }, props) });
      if (pg) { out.linked++; out.titles.push(h.title); if (late) out.late = true; }
    }
    return out;
  }

  // ---------- 🗓 월간 계획 ----------
  // 한 달(한국 시간 기준) 마감 과제 목록. 경계 시간대가 어긋나지 않게 앞뒤 하루씩 넓게 읽고 여기서 거릅니다.
  async function teacherMonth(cls, ym) { return monthRows(cls, ym); }
  async function monthRows(cls, ym) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym || "")) return { status: 400, msg: "달을 다시 골라 주세요." };
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const from = new Date(Date.UTC(y, m - 1, 1) - 864e5).toISOString().slice(0, 10), to = new Date(Date.UTC(y, m, 1) + 864e5).toISOString().slice(0, 10);
    const and = [{ property: "마감", date: { on_or_after: from } }, { property: "마감", date: { before: to } }];
    if (cls) and.push({ property: "반", rich_text: { equals: cls } });
    const rows = await queryAll(HW_DB(), { filter: { and }, sorts: [{ property: "마감", direction: "ascending" }] }, 3);
    if (!rows) return { status: 502, msg: "과제 목록을 읽지 못했어요.", debug: getLastErr() };
    return { status: 200, list: rows.map(readHw).filter((h) => h.dueKst.slice(0, 7) === ym) };
  }
  // 여러 과제를 한 번에 만들기 (월간 계획 저장). items: [{ cls, title, due:"YYYY-MM-DDTHH:MM", desc, notify, showFrom:"YYYY-MM-DD"|"" }]
  async function teacherBulk(me, items) {
    items = (Array.isArray(items) ? items : []).slice(0, 80);
    if (!items.length) return { status: 400, msg: "저장할 과제가 없어요." };
    const bad = items.findIndex((x) => !clip(x && x.title, 120) || !clip(x && x.cls, 40) || !toNotionDue(x && x.due));
    if (bad >= 0) return { status: 400, msg: (bad + 1) + "번째 줄: 과제명·반·마감 날짜와 시간을 넣어 주세요." };
    const wantShow = items.some((x) => isDay(x.showFrom)), canShow = wantShow ? await ensureShowProp() : false;
    // 🎬 인강 과제(lec.u = 강의 id들)도 같이 — 🗓 시험 대비 플래너의 「회차별 인강 과제 만들기」
    const lecOf = (x) => { const ids = [...new Set((x && x.lec && Array.isArray(x.lec.u) ? x.lec.u : []).map((v) => clip(v, 40)).filter((v) => lecInfo && lecInfo(v)))].slice(0, 40); return ids.length ? JSON.stringify(x.lec.np ? { u: ids, np: 1 } : { u: ids }) : ""; };
    const wantLec = items.some((x) => lecOf(x)), canLec = wantLec ? await ensureProp(HW_DB(), LKEY, { rich_text: {} }) : false;
    if (wantLec && !canLec) return { status: 502, msg: "노션 📸 과제 DB에 「인강」 칸을 만들지 못했어요." };
    // 👤 대상 학생(개별 과제): 같은 반이라도 교과서·교재가 다른 학생에게만
    const tgOf = (x) => (Array.isArray(x && x.targets) ? x.targets : []).map((v) => normId(String(v))).filter((v) => /^[0-9a-f]{32}$/.test(v)).slice(0, 25);
    const wantTg = items.some((x) => tgOf(x).length), canTg = wantTg ? await ensureProp(HW_DB(), TKEY, { relation: { database_id: uuid(STUDENT_DB()), single_property: {} } }) : false;
    if (wantTg && !canTg) return { status: 502, msg: "노션 📸 과제 DB에 「대상 학생」 칸을 만들지 못했어요." };
    const wantPl = items.some((x) => x && x.plus), canPl = wantPl ? await ensureProp(HW_DB(), PKEY, { checkbox: {} }) : false;
    if (wantPl && !canPl) return { status: 502, msg: "노션 📸 과제 DB에 「플러스 수업과제」 칸을 만들지 못했어요." };
    const out = new Array(items.length);
    for (let s = 0; s < items.length; s += 5) {
      await Promise.all(items.slice(s, s + 5).map(async (x, k) => {
        const props = hwProps(Object.assign({}, x, { active: true }), clip(x.title, 120), clip(x.cls, 40), toNotionDue(x.due));
        props["만든 선생님"] = { rich_text: rt(me.name) }; props["알림 처리"] = { checkbox: false };
        if (canShow && isDay(x.showFrom)) props["공개일"] = { date: { start: x.showFrom } };
        if (canLec && lecOf(x)) props[LKEY] = { rich_text: rt(lecOf(x)) };
        if (canTg && tgOf(x).length) props[TKEY] = { relation: tgOf(x).map((v) => ({ id: uuid(v) })) };
        if (canPl && x.plus) props[PKEY] = { checkbox: true };
        const pg = await notion("pages", "POST", { parent: { database_id: HW_DB() }, properties: props });
        out[s + k] = pg ? { ok: true, hw: readHw(pg) } : { ok: false, msg: (getLastErr() || {}).msg || "저장 실패" };
      }));
    }
    return { status: 200, results: out, saved: out.filter((r) => r.ok).length, warn: wantShow && !canShow ? "노션 📸 과제 DB에 「공개일」(날짜) 칸을 만들지 못해 모두 바로 보이게 저장했어요. 노션에서 이 이름의 날짜 칸을 만들어 주세요." : "" };
  }
  async function teacherDetail(id) {
    const hp = await notion("pages/" + id32(id), "GET");
    if (!hp || normId(hp.parent && hp.parent.database_id) !== normId(HW_DB())) return null;
    const hw = readHw(hp);
    const [ros0, subs, certs, lsp] = await Promise.all([roster(hw.cls), subsOf(hw.id), hw.lec ? certsSince(sinceOf(hw)).catch(() => []) : [], lsPartsFor([hw], null)]);
    const ros = onlyTargets(hw, ros0);
    const by = new Map((subs || []).map(readSub).map((s) => [s.sid, s]));
    const cBy = new Map(); (certs || []).forEach((c) => { if (!cBy.has(c.sid)) cBy.set(c.sid, []); cBy.get(c.sid).push(c); });
    const rows = (ros || []).map((st) => { const s = by.get(st.id), lec = hw.lec ? lecEval(hw, cBy.get(normId(st.id)) || []) : null; return { sid: st.id, name: st.name, phone: !!N.phone(st.phone), mute: !!st.mute, status: stOf(hw, s, lec), lec: lec || undefined, at: s ? s.at : "", memo: s ? s.memo : "", reply: s ? s.reply : null, sub: s ? s.id : "", notice: s ? s.notice : "", files: s ? s.files : [], url: s ? s.url : "", score: s ? s.score : "", lsSub: s ? s.lsSub : "", lsPart: lsPartOf(lsp, hw, st.id) }; });
    return { hw, rows, mode: N.mode() };
  }

  // ---------- 👪 부모님 전용 링크 ----------
  // 링크 = /parent.html?k=<학생 id>.<비밀 키>. 키는 학생 DB '부모 링크 키' 칸에 있어요. 새 링크로 바꾸면 예전 링크는 바로 안 열려요.
  const PKEY = "부모 링크 키";
  let pkProp = null;
  async function ensureKeyProp() {
    if (pkProp) return true;
    const d = await notion("databases/" + STUDENT_DB(), "GET", null, 2);
    if (!d) return false;
    if (d.properties && d.properties[PKEY]) return (pkProp = true);
    const u = await notion("databases/" + STUDENT_DB(), "PATCH", { properties: { [PKEY]: { rich_text: {} } } }, 2);
    return (pkProp = !!(u && u.properties && u.properties[PKEY]));
  }
  const newKey = () => crypto.randomBytes(15).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
  const linkOf = (sid, key) => normId(sid) + "." + key;
  async function setKey(sid) { const key = newKey(); const pg = await notion("pages/" + id32(sid), "PATCH", { properties: { [PKEY]: { rich_text: rt(key) } } }); return pg ? key : ""; }
  async function parentLinks(cls) {
    if (!cls) return { status: 400, msg: "반을 골라 주세요." };
    if (!(await ensureKeyProp())) return { status: 502, msg: "노션 학생 DB에 「부모 링크 키」 칸을 만들지 못했어요. 노션에서 이 이름의 텍스트 칸을 만들어 주세요.", debug: getLastErr() };
    const rows = await queryAll(STUDENT_DB(), { filter: { property: "반", select: { equals: cls } }, sorts: [{ property: "이름", direction: "ascending" }] }, 4);
    if (!rows) return { status: 502, msg: "명단을 읽지 못했어요.", debug: getLastErr() };
    const list = rows.filter((p) => !["휴원", "퇴원"].includes(P.sel(p, "상태"))).map((p) => ({ sid: normId(p.id), name: P.title(p, "이름"), key: P.text(p, PKEY) }));
    const need = list.filter((x) => !x.key);
    for (let i = 0; i < need.length; i += 5) await Promise.all(need.slice(i, i + 5).map(async (x) => { x.key = await setKey(x.sid); }));
    return { status: 200, list: list.map((x) => ({ sid: x.sid, name: x.name, k: x.key ? linkOf(x.sid, x.key) : "" })) };
  }
  async function parentReset(sid) {
    if (!/^[0-9a-f-]{32,36}$/i.test(sid || "")) return { status: 400, msg: "학생을 다시 골라 주세요." };
    const p = await notion("pages/" + id32(sid), "GET");
    if (!p || normId(p.parent && p.parent.database_id) !== normId(STUDENT_DB())) return { status: 404, msg: "학생을 찾지 못했어요." };
    if (!(await ensureKeyProp())) return { status: 502, msg: "노션 학생 DB에 「부모 링크 키」 칸을 만들지 못했어요." };
    const key = await setKey(sid);
    return key ? { status: 200, k: linkOf(sid, key) } : { status: 502, msg: "새 링크를 만들지 못했어요." };
  }
  function sameKey(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
  async function parentView(k) {
    const m = /^([0-9a-f]{32})\.([A-Za-z0-9_-]{16,40})$/.exec(k || "");
    if (!m) return { status: 404, msg: "링크가 올바르지 않아요. 선생님께 받은 링크를 그대로 열어 주세요." };
    const p = await notion("pages/" + m[1], "GET");
    if (!p || normId(p.parent && p.parent.database_id) !== normId(STUDENT_DB())) return { status: 404, msg: "링크가 올바르지 않아요." };
    const key = P.text(p, PKEY);
    if (!key || !sameKey(key, m[2])) return { status: 403, msg: "이 링크는 더 이상 쓰지 않아요. 선생님께 새 링크를 받아 주세요." };
    if (P.sel(p, "상태") === "퇴원") return { status: 403, msg: "이 링크는 더 이상 쓰지 않아요." };
    const name = P.title(p, "이름"), cls = P.sel(p, "반");
    const list = await hwForStudent(m[1], cls);
    if (!list) return { status: 502, msg: "과제를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요." };
    return { status: 200, name, cls, list };
  }
  // 한 학생의 최근 두 달 과제 + 제출 사진 (부모님 화면용, 공개 전 과제는 빼요)
  async function hwForStudent(sid, cls, range) { // range: { from, to } (YYYY-MM-DD, 한국 시간) — 인쇄용 기간 보고서
    const [hws, subs] = await Promise.all([
      queryAll(HW_DB(), { filter: { and: [{ property: "반", rich_text: { equals: cls } }, { property: "사용", checkbox: { equals: true } }] }, sorts: [{ property: "마감", direction: "descending" }] }, 2),
      queryAll(SUB_DB(), { filter: { property: "학생", relation: { contains: uuid(sid) } } }, 3),
    ]);
    if (!hws || !subs) return null;
    const by = new Map(subs.map(readSub).map((s) => [s.hw, s]));
    const inRange = (h) => (range ? (h.dueKst || "").slice(0, 10) >= range.from && (h.dueKst || "").slice(0, 10) <= range.to : Date.parse(h.due) > Date.now() - 62 * 864e5);
    const list = hws.map(readHw).filter((h) => h.due && !h.hidden && forMe(h, sid) && inRange(h)).sort((x, y) => Date.parse(y.due) - Date.parse(x.due)).slice(0, range ? 200 : 40);
    const [lecs, lsp] = await Promise.all([lecFor(sid, list), lsPartsFor(list, sid)]);
    return list.map((h) => {
      const s = by.get(h.id), lec = lecs.get(h.id);
      return { only: !!(h.targets && h.targets.length), plus: !!h.plus, dict: !!h.dict, ls: lsPub(h), lsPart: lsPartOf(lsp, h, sid), score: s ? s.score : "", lec: lec || undefined, title: h.title, desc: h.desc, due: h.dueKst, dueLabel: h.dueLabel, past: h.past, status: stOf(h, s, lec), at: s && s.at ? kst(s.at) : "", memo: s ? s.memo : "", reply: s ? s.reply : null, checked: s ? s.checked : false, photos: s ? s.files.map((f) => f.url) : [] };
    });
  }

  // ---------- 마감 확인 + 학부모 알림 ----------
  // 마감이 지난 과제마다: 반 학생 중 제출 줄이 없는 학생 → '미제출' 줄을 만들고, 알림이 켜져 있으면 학부모님께 보내요. 끝나면 '알림 처리' 체크.
  async function cron(opts) {
    opts = opts || {}; const t0 = Date.now(), report = [];
    const rows = await queryAll(HW_DB(), { filter: { and: [{ property: "사용", checkbox: { equals: true } }, { property: "알림 처리", checkbox: { equals: false } }, { property: "마감", date: { is_not_empty: true } }] } }, 3); // 마감 시각 비교는 아래에서 (시간대 차이 없이)
    if (!rows) return { ok: false, msg: "과제 목록을 읽지 못했어요.", debug: getLastErr() };
    const due = rows.map(readHw).filter((h) => h.due && Date.parse(h.due) <= Date.now() && (!opts.only || h.id === normId(opts.only)));
    for (const hw of due) {
      if (Date.now() - t0 > 40000) { report.push({ title: hw.title, skipped: "시간이 부족해 다음 확인 때 처리" }); continue; }
      const [ros0, subs] = await Promise.all([roster(hw.cls), subsOf(hw.id)]);
      if (!ros0 || !subs) { report.push({ title: hw.title, error: "명단/제출 기록을 읽지 못함" }); continue; }
      const ros = onlyTargets(hw, ros0);
      const have = new Set(subs.map(readSub).map((s) => s.sid));
      // 🎬 인강 과제: 인증을 다 못 한 학생도 '안 한 과제'로 봐요 (사진은 냈어도 알림에 빠진 강의를 적어요)
      const lecR = new Map();
      if (hw.lec) { const certs = await certsSince(sinceOf(hw)).catch(() => []); const cBy = new Map(); certs.forEach((c) => { if (!cBy.has(c.sid)) cBy.set(c.sid, []); cBy.get(c.sid).push(c); }); ros.forEach((st) => lecR.set(st.id, lecEval(hw, cBy.get(normId(st.id)) || []))); }
      const lecShort = (st) => { const r = lecR.get(st.id); return r && r.done < r.total ? r : null; };
      const noRow = ros.filter((st) => !have.has(st.id) && !(hw.lec && hw.lec.np && !lecShort(st)));
      const miss = ros.filter((st) => (hw.lec && hw.lec.np ? !!lecShort(st) : !have.has(st.id) || !!lecShort(st)));
      // 🔔 앱 알림(무료) 먼저 → 설정에 따라 앱 알림을 못 받는 부모님께만 문자
      const res = new Map(), sent = [];
      if (hw.notify) { let qi = 0; const one = async () => { while (qi < miss.length) { const st = miss[qi++];
        const ls = lecShort(st), photoMiss = !(hw.lec && hw.lec.np) && !have.has(st.id);
        const body = st.name + " 학생이 " + (hw.plus ? "플러스 수업과제 " : "") + "「" + hw.title + "」 " + (photoMiss ? "과제를 마감(" + hw.dueLabel + ")까지 내지 않았어요." : "과제의 인강을 마감(" + hw.dueLabel + ")까지 다 하지 않았어요.") + (ls ? "\n" + lecLine(ls) : "") + "\n가정에서 한 번 확인 부탁드려요.";
        const r = await ALERT().deliver(st.id, { kind: "과제", title: (hw.plus ? "🏫 플러스 수업과제 " : photoMiss ? "📸 과제 " : "🎬 인강 과제 ") + (photoMiss ? "미제출 안내" : "미완료 안내"), body, by: "자동 알림" },
          !st.mute && N.phone(st.phone) ? async () => { const o = (await N.sendMany([{ to: st.phone, vars: { 학생: st.name, 과제: (hw.plus ? "[플러스 수업과제] " : "") + hw.title, 마감: hw.dueLabel } }]))[0] || {}; return { ok: o.ok, msg: o.how === "off" ? "" : o.msg }; } : null);
        res.set(st.id, { msg: r.note }); sent.push(r); } };
        await Promise.all([one(), one(), one()]); }
      let made = 0;
      for (const st of noRow) {
        const r = res.get(st.id), ls = lecShort(st), note = (ls ? "인강 " + ls.done + "/" + ls.total + " · " : "") + (!hw.notify ? "알림 꺼짐" : r ? r.msg : "");
        const pg = await notion("pages", "POST", { parent: { database_id: SUB_DB() }, properties: { "제목": { title: rt(st.name + " · " + hw.title) }, "과제": { relation: [{ id: uuid(hw.id) }] }, "학생": { relation: [{ id: uuid(st.id) }] }, "상태": sel("미제출"), "알림 결과": { rich_text: rt(clip(new Date(Date.now() + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ") + " " + note, 1900)) } } });
        if (pg) made++;
      }
      await notion("pages/" + hw.id, "PATCH", { properties: { "알림 처리": { checkbox: true } } });
      report.push({ title: hw.title, cls: hw.cls, students: ros.length, missing: miss.length, lecShort: hw.lec ? ros.filter((st) => lecShort(st)).length : undefined, sent: sent.filter((x) => x && x.ok).length, failed: 0, notSent: sent.filter((x) => x && !x.ok).length, rows: made });
    }
    return { ok: true, checked: due.length, mode: N.mode(), report };
  }

  // 🗑 과제 지우기: 노션 휴지통으로 (30일 안에 되살릴 수 있어요) · 만든 선생님이나 관리자만
  async function teacherDelete(me, ids) {
    ids = [...new Set((Array.isArray(ids) ? ids : [ids]).map((x) => normId(String(x || ""))).filter((x) => /^[0-9a-f]{32}$/.test(x)))].slice(0, 100);
    if (!ids.length) return { status: 400, msg: "지울 과제를 골라 주세요." };
    const out = { deleted: 0, denied: [], failed: 0 };
    for (const id of ids) {
      const p = await notion("pages/" + uuid(id), "GET", null, 2);
      if (!p || p.archived || normId(p.parent && p.parent.database_id) !== normId(HW_DB())) { out.failed++; continue; }
      const h = readHw(p);
      if (!me.master && h.teacher && h.teacher !== me.name) { out.denied.push(h.title + " (" + h.teacher + ")"); continue; }
      const r = await notion("pages/" + uuid(id), "PATCH", { archived: true }, 2);
      if (r) out.deleted++; else out.failed++;
    }
    return Object.assign({ status: 200 }, out);
  }
  // 💬 학생 메모에 선생님 답글 (비우면 지워요) · 학생 과제 화면·학부모 앱에 보여요
  async function teacherReply(me, b) {
    const hw = String(b.hw || "").replace(/-/g, ""), sid = String(b.sid || "").replace(/-/g, "");
    if (!/^[0-9a-f]{32}$/.test(hw) || !/^[0-9a-f]{32}$/.test(sid)) return { status: 400, msg: "과제·학생을 찾지 못했어요." };
    const text = clip(String(b.text || "").replace(/\r/g, "").trim(), 800);
    if (!(await ensureProp(SUB_DB(), REPLY, { rich_text: {} }))) return { status: 502, msg: "노션 과제 제출 DB에 「선생님 답글」 칸을 만들지 못했어요.", debug: getLastErr() };
    const rows = await queryAll(SUB_DB(), { filter: { and: [{ property: "과제", relation: { contains: uuid(hw) } }, { property: "학생", relation: { contains: uuid(sid) } }] } }, 1);
    if (!rows) return { status: 502, msg: "제출 기록을 읽지 못했어요.", debug: getLastErr() };
    let row = rows.filter((p) => !p.archived)[0];
    const hp = await notion("pages/" + hw, "GET"); if (!hp || normId(hp.parent && hp.parent.database_id) !== normId(HW_DB())) return { status: 404, msg: "과제를 찾지 못했어요." };
    const h = readHw(hp);
    const now = new Date(Date.now() + 9 * 3600e3), stamp = (now.getUTCMonth() + 1) + "/" + now.getUTCDate() + " " + String(now.getUTCHours()).padStart(2, "0") + ":" + String(now.getUTCMinutes()).padStart(2, "0");
    const val = text ? text + "\n— " + clip(me.name || "선생님", 20) + " 선생님 · " + stamp : "";
    if (!row) return { status: 400, msg: "이 학생은 아직 낸 기록이 없어서 답글을 달 수 없어요. (💬 학부모 탭에서 메시지를 보낼 수 있어요)" };
    {
      const up = await notion("pages/" + id32(row.id), "PATCH", { properties: Object.assign({ [REPLY]: { rich_text: rt(val) } }, text ? { "선생님 확인": { checkbox: true } } : {}) });
      if (!up) return { status: 502, msg: "답글을 저장하지 못했어요.", debug: getLastErr() };
    }
    let note = "";
    if (text) { try { await ALERT().deliverStudent(sid, { kind: "과제", by: (me.name || "") + " 선생님", tag: "s-hw-reply-" + hw, title: "💬 선생님 답글 · " + clip(h.title, 30), body: text }); } catch (e) {} } // 🧑‍🎓 학생 본인에게
    if (text && b.notify) { // 📱 학부모 앱으로도 (무료 앱 알림)
      try { const d = await ALERT().deliver(sid, { kind: "과제", by: (me.name || "") + " 선생님", tag: "hw-reply-" + hw + "-" + sid, title: "💬 과제 답글 · " + clip(h.title, 30), body: text }); note = d && d.note; } catch (e) { note = "알림 실패"; }
    }
    return { status: 200, reply: readReply(val), note };
  }

  return { studentCron, teacherReply, studentList, studentMonth, studentSubmit, uploadPhoto, teacherList, teacherTitles, teacherSave, teacherDelete, teacherDetail, teacherMonth, teacherBulk, studentDict, studentDictSubmit, dictPreview, lsDone, parentLinks, parentReset, parentView, hwForStudent, cron, HW_DB, SUB_DB, _t: { toNotionDue, dueLabel, readHw, lsLabel } };
};
