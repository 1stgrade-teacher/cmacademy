// api/_listening.js — 🎧 받아쓰기·쉐도잉 앱(/listening/) 서버
// ------------------------------------------------------------------
// monthly.js 가 action 이름이 ls_ 로 시작하는 요청만 여기로 넘겨요. (학생 로그인·선생님 코드 확인은 monthly.js 것을 그대로 씀)
// 저장소: Cloudflare R2 (S3 API) — Vercel 환경변수 4개가 필요해요.
//   R2_ACCOUNT_ID         Cloudflare 계정 ID
//   R2_ACCESS_KEY_ID      R2 API 토큰의 Access Key ID   (권한: Object Read & Write, 이 버킷만)
//   R2_SECRET_ACCESS_KEY  R2 API 토큰의 Secret Access Key
//   LISTEN_BUCKET         받아쓰기 앱 전용 버킷 이름 (공개하지 않는 비공개 버킷)
// 큰 파일(선생님 MP3 · 학생 녹음)은 브라우저가 R2로 바로 올리고(서명된 임시 주소), 서버는 목록 · 채점 · 기록만 다뤄요.
// R2 안의 자리
//   data/sets.json                { sets: [...], hidden: [숨긴 샘플 id] }
//   audio/<세트id>/<무작위>.mp3     선생님 MP3
//   rec/<YYYYMM>/<제출id>/<문항id>.webm   학생 녹음
//   subs/<YYYYMM>/<제출id>.json    제출 1건 전체 (받아쓰기 채점 결과 · 녹음 목록 · 피드백)
//   data/subs-<YYYYMM>.json       그 달 제출 목록(요약)
// ------------------------------------------------------------------
"use strict";
const crypto = require("crypto");

/* ---------- R2 (S3 서명) ---------- */
const E = () => ({ acct: (process.env.R2_ACCOUNT_ID || "").trim(), id: (process.env.R2_ACCESS_KEY_ID || "").trim(), secret: (process.env.R2_SECRET_ACCESS_KEY || "").trim(), bucket: (process.env.LISTEN_BUCKET || "").trim() });
const ready = () => { const e = E(); return !!(e.acct && e.id && e.secret && e.bucket); };
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const hm = (k, s) => crypto.createHmac("sha256", k).update(s).digest();
const TEST_EP = (process.env.LISTEN_R2_ENDPOINT || "").trim(); // (시험용) 다른 S3 호환 서버 주소. 실제 운영에서는 비워 둠
const host = (e) => (TEST_EP ? new URL(TEST_EP).host : e.acct + ".r2.cloudflarestorage.com");
const origin = (e) => (TEST_EP ? new URL(TEST_EP).origin : "https://" + host(e));
const pathOf = (e, key) => "/" + e.bucket + (key ? "/" + key.split("/").map(enc).join("/") : "");
const qstr = (q) => Object.keys(q).sort().map((k) => enc(k) + "=" + enc(q[k])).join("&");
function stamp(floorHour) {
  const d = new Date(); if (floorHour) d.setUTCMinutes(0, 0, 0); // 한 시간 동안 같은 주소 → 브라우저가 MP3를 다시 받지 않아요
  const a = d.toISOString().replace(/[:-]|\.\d{3}/g, ""); return { amz: a, day: a.slice(0, 8) };
}
const sigKey = (e, day) => hm(hm(hm(hm("AWS4" + e.secret, day), "auto"), "s3"), "aws4_request");
async function r2(method, key, opt = {}) {
  const e = E(), { amz, day } = stamp(), h0 = host(e), path = pathOf(e, key), query = opt.query || {};
  const body = opt.body == null ? "" : opt.body, ph = sha(body);
  const hd = { host: h0, "x-amz-content-sha256": ph, "x-amz-date": amz };
  Object.keys(opt.headers || {}).forEach((k) => { hd[k.toLowerCase()] = String(opt.headers[k]); });
  const names = Object.keys(hd).sort(), scope = day + "/auto/s3/aws4_request";
  const creq = [method, path, qstr(query), names.map((k) => k + ":" + hd[k].trim() + "\n").join(""), names.join(";"), ph].join("\n");
  const sig = crypto.createHmac("sha256", sigKey(e, day)).update(["AWS4-HMAC-SHA256", amz, scope, sha(creq)].join("\n")).digest("hex");
  hd.authorization = "AWS4-HMAC-SHA256 Credential=" + e.id + "/" + scope + ", SignedHeaders=" + names.join(";") + ", Signature=" + sig;
  delete hd.host;
  const qs = qstr(query);
  return fetch(origin(e) + path + (qs ? "?" + qs : ""), { method, headers: hd, body: method === "PUT" || method === "POST" ? body : undefined });
}
function presign(method, key, secs, extra, floorHour) {
  const e = E(), { amz, day } = stamp(floorHour), h0 = host(e), path = pathOf(e, key), scope = day + "/auto/s3/aws4_request";
  const q = Object.assign({ "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": e.id + "/" + scope, "X-Amz-Date": amz, "X-Amz-Expires": String(secs), "X-Amz-SignedHeaders": "host" }, extra || {});
  const qs = qstr(q);
  const creq = [method, path, qs, "host:" + h0 + "\n", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const sig = crypto.createHmac("sha256", sigKey(e, day)).update(["AWS4-HMAC-SHA256", amz, scope, sha(creq)].join("\n")).digest("hex");
  return origin(e) + path + "?" + qs + "&X-Amz-Signature=" + sig;
}
const getUrl = (key) => presign("GET", key, 7200, null, true); // 1~2시간 쓰는 재생 주소
const dlUrl = (key, name) => presign("GET", key, 3600, { "response-content-disposition": "attachment; filename*=UTF-8''" + enc(name) });
const putUrl = (key, secs) => presign("PUT", key, secs || 1800);
const xmlUn = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
async function getJSON(key) {
  const r = await r2("GET", key);
  if (r.status === 404) return { data: null, etag: null };
  if (!r.ok) throw r2err("GET", key, r.status, (await r.text()).slice(0, 300));
  return { data: await r.json(), etag: r.headers.get("etag") };
}
/* R2 오류를 선생님이 알아볼 수 있는 말로 (화면에 짧게 보여 줘요) */
function r2err(m, key, status, text) {
  const code = (/<Code>([^<]+)<\/Code>/.exec(text || "") || [])[1] || "";
  const why = code === "SignatureDoesNotMatch" ? "R2 Secret Access Key가 Access Key ID와 짝이 안 맞아요"
    : code === "InvalidAccessKeyId" ? "R2 Access Key ID가 없거나 지워진 토큰이에요"
    : code === "AccessDenied" || status === 403 ? "R2 API 토큰에 이 버킷 쓰기 권한이 없어요"
    : code === "NoSuchBucket" ? "LISTEN_BUCKET 버킷 이름이 달라요"
    : status === 412 ? "동시에 저장하는 사람이 많아요" : "";
  const e = new Error("R2 " + m + " " + key + " → " + status + " " + (code || String(text || "").slice(0, 120)));
  e.why = why || ("R2 " + m + " " + status + (code ? " " + code : "")); return e;
}
// R2가 조건부 저장(If-Match / If-None-Match)을 거절하면(400·501 등) 조건 없이 한 번 더 저장해요 — 학원 규모에선 동시에 고칠 일이 드물어요
let NOCOND = false;
async function putJSON(key, data, cond) {
  const headers = { "content-type": "application/json; charset=utf-8" };
  const useCond = !NOCOND && cond && (cond.ifMatch || cond.ifNoneMatch);
  if (useCond && cond.ifMatch) headers["if-match"] = cond.ifMatch;
  if (useCond && cond.ifNoneMatch) headers["if-none-match"] = "*";
  const body = Buffer.from(JSON.stringify(data), "utf8");
  let r = await r2("PUT", key, { body, headers });
  if (r.status === 412) return false;
  if (!r.ok && useCond && r.status !== 403) {
    const t0 = (await r.text()).slice(0, 200); console.error("[listening] 조건부 저장 거절 → 조건 없이 다시", key, r.status, t0);
    if (r.status === 400 || r.status === 501 || /NotImplemented|InvalidArgument|condition/i.test(t0)) NOCOND = true;
    delete headers["if-match"]; delete headers["if-none-match"];
    r = await r2("PUT", key, { body, headers });
  }
  if (!r.ok) throw r2err("PUT", key, r.status, (await r.text()).slice(0, 300));
  return true;
}
// 여러 사람이 동시에 고쳐도 덮어쓰지 않게: 읽은 판(ETag)이 그대로일 때만 저장, 아니면 다시 읽고 다시
async function update(key, def, fn) {
  for (let i = 0; i < 6; i++) {
    const { data, etag } = await getJSON(key);
    const cur = data || def();
    if (fn(cur) === false) return cur;
    const last = i === 5; // 마지막엔 조건 없이 저장 (조건부 비교가 계속 어긋나도 멈추지 않게)
    if (await putJSON(key, cur, last ? null : etag ? { ifMatch: etag } : { ifNoneMatch: true })) return cur;
    await new Promise((r) => setTimeout(r, 150 + Math.random() * 350));
  }
  throw new Error("busy " + key);
}
async function list(prefix) {
  const keys = []; let token = "";
  for (let i = 0; i < 30; i++) {
    const q = { "list-type": "2", prefix }; if (token) q["continuation-token"] = token;
    const r = await r2("GET", "", { query: q });
    if (!r.ok) throw r2err("LIST", prefix, r.status, (await r.text()).slice(0, 300));
    const x = await r.text();
    for (const m of x.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(xmlUn(m[1]));
    const t = x.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/); if (!t) break; token = xmlUn(t[1]);
  }
  return keys;
}
async function head(key) { const r = await r2("HEAD", key); return r.ok; }
async function del(key) { const r = await r2("DELETE", key); return r.ok || r.status === 404; }

/* ---------- 채점 (학생 화면과 같은 규칙 — 서버에서 다시 채점해서 점수를 믿을 수 있게) ---------- */
const SPK_RE = /^\s*([A-Z][A-Za-z.]{0,11}|[가-힣]{1,4})\s*:\s*/;
const G = {
  clean: (t) => String(t || "").replace(/[‘’‚‛′ʼ`´]/g, "'").replace(/[“”„″]/g, '"').replace(/[–—…\/]/g, " ").replace(/\s+/g, " ").trim(),
  norm: (w) => w.toLowerCase().replace(/[.,?!;:"()\[\]{}<>~*]/g, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""),
  tokens(t) { t = this.clean(t); return t ? t.split(" ").map((w) => ({ raw: w, n: this.norm(w) })).filter((x) => x.n) : []; },
  lineTokens(text) {
    const out = [];
    String(text || "").split(/\r?\n/).forEach((line) => {
      let label = null; const m = line.match(SPK_RE); if (m) { label = m[1]; line = line.slice(m[0].length); }
      this.tokens(line).forEach((t, k) => { if (k === 0) { if (out.length) t.br = true; if (label) t.label = label; } out.push(t); });
    });
    return out;
  },
  align(ans, stu) {
    const n = ans.length, m = stu.length, dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) dp[i][0] = i; for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i][j] = Math.min(dp[i - 1][j - 1] + (ans[i - 1].n === stu[j - 1].n ? 0 : 1), dp[i - 1][j] + 1, dp[i][j - 1] + 1);
    const ops = []; let i = n, j = m; const A = (x, o) => { if (x.br) o.br = true; if (x.label) o.label = x.label; return o; };
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && ans[i - 1].n === stu[j - 1].n && dp[i][j] === dp[i - 1][j - 1]) { ops.push(A(ans[i - 1], { t: "ok", a: ans[i - 1].raw })); i--; j--; }
      else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) { ops.push(A(ans[i - 1], { t: "sub", a: ans[i - 1].raw, s: stu[j - 1].raw })); i--; j--; }
      else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) { ops.push(A(ans[i - 1], { t: "miss", a: ans[i - 1].raw })); i--; }
      else { ops.push({ t: "extra", s: stu[j - 1].raw }); j--; }
    }
    ops.reverse(); return { ops, errors: ops.filter((o) => o.t !== "ok").length, total: n };
  },
  score: (t, e) => (t ? Math.max(0, Math.round((100 * (t - e)) / t)) : 0),
  plain: (s) => String(s || "").replace(/\[([^\]]+)\]/g, "$1"),
  parseBlanks(s) { const out = []; const re = /\[([^\]]+)\]/g; let m; while ((m = re.exec(s))) out.push(m[1].trim()); return out; },
  full(script, text) { const r = this.align(this.lineTokens(this.plain(script)), this.lineTokens(text)); return Object.assign(r, { score: this.score(r.total, r.errors), text: String(text || "") }); },
  blanks(script, inputs) {
    let total = 0, errors = 0;
    const blanks = this.parseBlanks(script).map((v, i) => { const r = this.align(this.tokens(v), this.tokens((inputs || [])[i] || "")); total += r.total; errors += r.errors; return r; });
    return { blanks, total, errors, score: this.score(total, errors), inputs: (inputs || []).map((x) => String(x || "")) };
  },
};
const typeOf = (it) => (it.type === "blank" && /\[[^\]]+\]/.test(it.script) ? "blank" : "full");
const scriptLines = (s) => G.plain(s).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const shadowText = (it) => { const ls = scriptLines(it.script); return it.shadowLine >= 0 && ls[it.shadowLine] ? ls[it.shadowLine] : G.plain(it.script).trim(); };

/* ---------- 도우미 ---------- */
const arr = (v) => (Array.isArray(v) ? v : []);
const txt = (s, n) => { s = s == null ? "" : String(s).replace(/\r/g, "").replace(/[ \t]+/g, " "); return s.length > n ? s.slice(0, n) : s; };
const one = (s, n) => txt(s, n).replace(/\s+/g, " ").trim();
const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 && v < 36000 ? Math.round(v * 10) / 10 : null);
const rnd = (n) => crypto.randomBytes(16).toString("hex").slice(0, n || 10);
const AUDIO_KEY = /^audio\/set-[a-z0-9-]{4,60}\/[a-z0-9]{8,40}\.(mp3|m4a|wav|ogg|aac|webm|mp4)$/i;
const IMG_KEY = /^img\/set-[a-z0-9-]{4,60}\/[a-z0-9]{8,40}\.(png|jpe?g|gif|webp)$/i; // 📝 실전 문제 그림
const FILE_KEY = (k) => AUDIO_KEY.test(k || "") || IMG_KEY.test(k || "");
const IMG_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const int = (v, lo, hi, d) => { if (v === "" || v == null) return d; const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
const r2d = (v) => Math.round(v * 100) / 100;
const extOf = (name, mime) => {
  const m = String(name || "").toLowerCase().match(/\.(mp3|m4a|wav|ogg|aac|webm|mp4)$/); if (m) return m[1];
  mime = String(mime || ""); return /mpeg|mp3/.test(mime) ? "mp3" : /mp4|aac|m4a/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : /wav/.test(mime) ? "wav" : "webm";
};
function kst() { const d = new Date(Date.now() + 9 * 3600e3); return { ym: d.toISOString().slice(0, 7).replace("-", ""), stamp: d.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-") }; }
const subIdOk = (id) => /^\d{8}-\d{4}-[A-Z0-9]{6}$/.test(String(id || ""));
const SETS = "data/sets.json", newSets = () => ({ sets: [], hidden: [] });
const audioKeys = (s) => { const k = []; if (s.master && s.master.key) k.push(s.master.key); arr(s.items).forEach((it) => { if (it.audio && it.audio.key) k.push(it.audio.key); if (it.q && it.q.img && it.q.img.key) k.push(it.q.img.key); }); return k; };
function withUrls(s) { const urls = {}; audioKeys(s).forEach((k) => { urls[k] = getUrl(k); }); return Object.assign({}, s, { urls }); }

/* ---------- 📝 실전 문제 (받아쓰기 전에 시험지처럼 푸는 객관식) ----------
   문항.q = { text: 발문, img: { key, name } | null, n: 보기 수(2~5), opts: [보기 글] (비우면 ①~⑤ 번호만 = OMR), ans: 정답(0부터, -1 = 아직 없음), pt: 배점, ty: 유형, exp: 해설 }
   세트.test = { mode: 'exam'(시험처럼 이어서 듣기) | 'free'(문항마다 다시 듣기), gap: 문항 사이 쉬는 초 }
   TEST 관리 문제은행과 같은 모양(q·opts·ans·pt·ty·exp)이라 나중에 문법·독해 시험지와 합칠 수 있어요 → ls_t_export */
function cleanQ(q) {
  if (!q || typeof q !== "object") return null;
  const n = int(q.n, 2, 5, 5), opts = arr(q.opts).slice(0, n).map((o) => one(o, 200));
  while (opts.length && !opts[opts.length - 1]) opts.pop();
  const pt = q.pt === "" || q.pt == null ? 1 : Number(q.pt);
  const o = { text: txt(q.text, 600).trim(), img: q.img && IMG_KEY.test(q.img.key || "") ? { key: q.img.key, name: one(q.img.name, 120) } : null, n, opts, ans: int(q.ans, 0, n - 1, -1), pt: Number.isFinite(pt) && pt >= 0 ? r2d(Math.min(100, pt)) : 1, ty: one(q.ty, 30), exp: txt(q.exp, 1000).trim() };
  if (!o.text && !o.img && !o.opts.length && o.ans < 0) return null;
  return o;
}
const hasTest = (s) => arr(s && s.items).some((it) => it.q);
const testCfg = (t) => ({ mode: t && t.mode === "free" ? "free" : "exam", gap: int(t && t.gap, 0, 30, 4) });
function cleanAns(set, a) { const o = {}; set.items.forEach((it) => { if (!it.q) return; const v = a && a[it.id]; o[it.id] = int(v, 0, it.q.n - 1, -1); }); return o; }
function testGrade(set, answers) {
  const rows = []; let c = 0, pts = 0, max = 0;
  set.items.forEach((it, i) => {
    if (!it.q) return;
    const q = it.q, a = int(answers && answers[it.id], 0, q.n - 1, -1), keyed = q.ans >= 0, ok = keyed && a === q.ans;
    if (keyed) { max += q.pt; if (ok) { c++; pts += q.pt; } }
    rows.push({ itemId: it.id, no: i + 1, a, ans: q.ans, ok, keyed, pt: q.pt, ty: q.ty || "", exp: q.exp || "" });
  });
  const t = rows.filter((r) => r.keyed).length;
  return { c, t, n: rows.length, pts: r2d(pts), max: r2d(max), sc: max ? Math.round((pts / max) * 100) : 0, mk: rows.map((r) => (!r.keyed ? "-" : r.ok ? "o" : "x")).join(""), rows };
}
const testShort = (a, g) => ({ a, c: g.c, t: g.t, n: g.n, pts: g.pts, max: g.max, sc: g.sc, mk: g.mk });
function forStudent(s) { // 학생에게는 정답·해설을 빼고 보내요 (채점은 서버에서)
  const x = withUrls(s);
  x.items = x.items.map((it) => { if (!it.q) return it; const q = Object.assign({}, it.q); delete q.ans; delete q.exp; return Object.assign({}, it, { q }); });
  return x;
}
const testKey = (setId, sid) => "test/" + setId + "/" + String(sid).replace(/[^a-z0-9-]/gi, "").slice(0, 64) + ".json";
const keySig = (s) => arr(s && s.items).map((it) => (it.q ? it.id + ":" + it.q.n + ":" + it.q.ans + ":" + it.q.pt : "")).join("|");
// 정답·배점을 고치면 이미 낸 제출의 시험 점수도 다시 매겨요 (달마다 요약 파일만 — 상세는 열 때마다 다시 채점)
async function regradeIndexes(set) {
  const keys = (await list("data/subs-")).filter((k) => /^data\/subs-\d{6}\.json$/.test(k));
  for (const k of keys) {
    const d = (await getJSON(k)).data;
    if (!d || !arr(d.list).some((x) => x.setId === set.id && x.test && x.test.a)) continue;
    await update(k, () => ({ list: [] }), (dd) => { let ch = false; arr(dd.list).forEach((x) => { if (x.setId === set.id && x.test && x.test.a) { x.test = testShort(x.test.a, testGrade(set, x.test.a)); ch = true; } }); return ch ? undefined : false; });
  }
}
/* TEST 관리용: 문제은행(exam-bank) 문항 모양 + OMR 정답표 줄. 파일은 /api/monthly?lsf=키 (열 때마다 새 임시 주소로 보내 줘요) */
const CIRC = ["①", "②", "③", "④", "⑤"];
function exportSet(s) {
  const base = "/api/monthly?lsf=";
  const qs = s.items.map((it, i) => ({ it, i })).filter((x) => x.it.q).map(({ it, i }) => {
    const q = it.q, a = it.audio || {}, opts = CIRC.slice(0, q.n).map((c, k) => q.opts[k] || c);
    const audio = a.src === "file" && a.key ? base + encodeURIComponent(a.key) : a.src === "master" && s.master && s.master.key ? base + encodeURIComponent(s.master.key) + (a.start != null && a.end != null ? "#t=" + a.start + "," + a.end : "") : "";
    return { id: "ls" + it.id, no: i + 1, area: "듣기", type: "mc", kind: "객관식", q: q.text || (i + 1) + "번", sub: "", opts, ans: q.ans, answer: q.ans >= 0 ? opts[q.ans] : "", exp: q.exp, pt: q.pt, ty: q.ty, lv: 2, img: q.img ? base + encodeURIComponent(q.img.key) : "", audio, start: a.src === "master" ? a.start : null, end: a.src === "master" ? a.end : null, script: it.script, tts: !audio };
  });
  const lines = []; let cur = null;
  qs.forEach((q) => { const head = "듣기 " + q.pt; if (!cur || cur.head !== head) { cur = { head, toks: [] }; lines.push(cur); } cur.toks.push((q.ans >= 0 ? String(q.ans + 1) : "0") + (q.ty ? "{" + q.ty + "}" : "")); });
  return { set: { id: s.id, title: s.title }, area: "듣기", omr: lines.map((l) => l.head + ": " + l.toks.join(" ")).join("\n"), missing: qs.filter((q) => q.ans < 0).map((q) => q.no), qs };
}
const fileUrl = (k) => (ready() && FILE_KEY(String(k || "")) ? getUrl(String(k)) : "");
function cleanSet(x, old, me) {
  const id = /^set-[a-z0-9-]{4,60}$/i.test(x.id || "") ? x.id : "set-" + rnd(12);
  const s = {
    id, title: one(x.title, 80) || "(제목 없음)", description: one(x.description, 120),
    classes: [...new Set(arr(x.classes).map((c) => one(c, 40)).filter(Boolean))].slice(0, 40), published: x.published !== false,
    master: x.master && AUDIO_KEY.test(x.master.key || "") ? { key: x.master.key, name: one(x.master.name, 120), size: Number(x.master.size) || 0 } : null,
    createdAt: (old && old.createdAt) || Date.now(), updatedAt: Date.now(), updatedBy: me.name,
    items: arr(x.items).slice(0, 80).map((it, i) => {
      const a = it.audio || {}, src = ["file", "master"].includes(a.src) ? a.src : "tts";
      const audio = { src };
      if (src === "file") { if (AUDIO_KEY.test(a.key || "")) Object.assign(audio, { key: a.key, name: one(a.name, 120) }); else audio.src = "tts"; }
      if (src === "master") Object.assign(audio, { start: num(a.start), end: num(a.end) });
      const o = { id: /^[a-z0-9]{1,40}$/i.test(it.id || "") ? it.id : rnd(10), no: i + 1, type: it.type === "blank" ? "blank" : "full", script: txt(it.script, 5000).trim(), korean: txt(it.korean, 4000).trim(), shadowing: !!it.shadowing, audio, shadowLine: Number.isInteger(it.shadowLine) && it.shadowLine >= 0 ? it.shadowLine : -1 };
      if (o.shadowLine >= 0) { o.shadowStart = num(it.shadowStart); o.shadowEnd = num(it.shadowEnd); }
      const q = cleanQ(it.q); if (q) o.q = q;
      return o;
    }).filter((it) => it.script),
  };
  s.test = testCfg(x.test);
  return s;
}
// 세트를 지우거나 MP3를 바꿨을 때, 다른 세트(복사본)가 쓰지 않는 파일만 지워요
async function dropAudio(keys, remaining) {
  const used = new Set(); remaining.forEach((s) => audioKeys(s).forEach((k) => used.add(k)));
  for (const k of keys) if (!used.has(k) && FILE_KEY(k)) await del(k).catch(() => {});
}
async function monthIndexes(months) {
  let keys = (await list("data/subs-")).filter((k) => /^data\/subs-\d{6}\.json$/.test(k)).sort().reverse();
  if (months > 0) keys = keys.slice(0, months);
  const all = await Promise.all(keys.map((k) => getJSON(k).then((r) => (r.data && r.data.list) || [])));
  return [].concat(...all).sort((a, b) => b.submittedAt - a.submittedAt);
}

/* ---------- 학생 ---------- */
async function studentAct(act, b, who, H) {
  if (act === "ls_sets") {
    const D = (await getJSON(SETS)).data || newSets();
    const want = one(b.want, 80); // 📸 과제로 받은 세트는 반·공개 설정과 상관없이 보여 줘요 (과제 페이지에서 바로 열기)
    const sets = D.sets.filter((s) => (s.published !== false && (!arr(s.classes).length || s.classes.includes(who.cls))) || (want && s.id === want)).map(forStudent);
    return [200, { ok: true, sets, hidden: D.hidden || [] }];
  }
  if (act === "ls_my") {
    const l = (await monthIndexes(6)).filter((s) => s.student && s.student.sid === who.sid);
    return [200, { ok: true, list: l }];
  }
  if (act === "ls_test") { // 📝 실전 문제 답안 제출 → 서버에서 채점. 처음 낸 답안만 기록 (다시 내도 처음 답 그대로) · peek = 낸 기록만 보기
    const setId = one(b.setId, 80), D = (await getJSON(SETS)).data || newSets(), set = D.sets.find((s) => s.id === setId);
    if (!set || !hasTest(set)) return [404, { ok: false, msg: "시험 문제를 찾지 못했어요. 선생님께 알려 주세요." }];
    const key = testKey(set.id, who.sid), old = (await getJSON(key)).data;
    const out = (rec) => Object.assign({ at: rec.at, answers: rec.answers }, testGrade(set, rec.answers));
    if (b.peek) return [200, { ok: true, result: old ? out(old) : null }];
    if (old) return [200, { ok: true, kept: true, result: out(old) }];
    const rec = { sid: who.sid, name: who.name, cls: who.cls, setId: set.id, at: Date.now(), answers: cleanAns(set, b.answers) };
    if (!(await putJSON(key, rec, { ifNoneMatch: true }))) { const again = (await getJSON(key)).data; return [200, { ok: true, kept: true, result: again ? out(again) : out(rec) }]; }
    return [200, { ok: true, result: out(rec) }];
  }
  if (act === "ls_up") { // 녹음 올릴 임시 주소
    const items = arr(b.items).slice(0, 80), { ym, stamp } = kst();
    const id = stamp + "-" + rnd(6).toUpperCase();
    const ups = items.filter((x) => /^[a-z0-9]{1,40}$/i.test(x.itemId || "")).map((x) => {
      const key = "rec/" + ym + "/" + id + "/" + x.itemId + "." + extOf("", x.mime);
      return { itemId: x.itemId, key, url: putUrl(key, 1800) };
    });
    return [200, { ok: true, subId: id, ups }];
  }
  if (act === "ls_submit") {
    const id = String(b.subId || ""); if (!subIdOk(id)) return [400, { ok: false, msg: "제출 번호가 올바르지 않아요. 다시 제출해 주세요." }];
    const setId = one(b.setId, 80);
    let set = null;
    if (/^sample-/.test(setId) && b.sample && Array.isArray(b.sample.items)) set = { id: setId, title: one(b.sample.title, 80), items: b.sample.items.slice(0, 80).map((it) => Object.assign({ id: one(it.id, 40), type: it.type, script: txt(it.script, 5000), shadowing: !!it.shadowing, shadowLine: it.shadowLine }, cleanQ(it.q) ? { q: cleanQ(it.q) } : {})) };
    else { const D = (await getJSON(SETS)).data || newSets(); set = D.sets.find((s) => s.id === setId); }
    if (!set) return [404, { ok: false, msg: "학습 세트를 찾지 못했어요. 선생님께 알려 주세요." }];
    const ans = new Map(arr(b.answers).map((a) => [a.itemId, a]));
    const items = set.items.map((it, i) => {
      const a = ans.get(it.id) || {}, type = typeOf(it);
      const result = type === "full" ? G.full(it.script, txt(a.text, 6000)) : G.blanks(it.script, arr(a.inputs).slice(0, 60).map((x) => txt(x, 200)));
      result.at = Number(a.at) || Date.now();
      return { itemId: it.id, no: i + 1, type, script: it.script, answer: G.plain(it.script), result };
    });
    const prefix = "rec/" , okKey = new RegExp("^rec/\\d{6}/" + id + "/[a-z0-9]{1,40}\\.(webm|m4a|ogg|wav|mp3|mp4)$", "i");
    const byId = new Map(set.items.map((it, i) => [it.id, { it, i }]));
    const recs = [];
    for (const r of arr(b.recordings).slice(0, 80)) {
      const x = byId.get(r.itemId); if (!x || !okKey.test(r.key || "") || !r.key.startsWith(prefix)) continue;
      if (!(await head(r.key))) return [409, { ok: false, msg: "녹음이 아직 다 올라가지 않았어요. 다시 제출해 주세요." }];
      recs.push({ itemId: x.it.id, no: x.i + 1, required: !!x.it.shadowing, key: r.key, text: shadowText(x.it), duration: num(r.duration) || 0, mime: one(r.mime, 40), size: Number(r.size) || 0 });
    }
    const setIds = new Set(set.items.map((it) => it.id)); // 받아쓰기를 실제로 해 본 문항 수 (확인 버튼을 누른 문항)
    const dictDone = arr(b.answers).filter((a) => a && setIds.has(a.itemId) && Number(a.at) > 0 && (String(a.text || "").trim() || arr(a.inputs).some((x) => String(x || "").trim()))).length;
    const req = set.items.filter((it) => it.shadowing), reqDone = req.filter((it) => recs.some((r) => r.itemId === it.id)).length;
    const avg = items.length ? Math.round(items.reduce((s, x) => s + x.result.score, 0) / items.length) : 0;
    const now = Date.now(), ym = id.slice(0, 6);
    let test = null; // 📝 실전 문제: 서버에 남은 첫 답안으로 채점 (샘플 세트는 학생 기기가 보낸 답안)
    if (hasTest(set)) {
      let answers = null;
      if (/^sample-/.test(set.id)) answers = b.test && b.test.answers ? cleanAns(set, b.test.answers) : null;
      else { const rec = (await getJSON(testKey(set.id, who.sid))).data; answers = rec ? rec.answers : null; }
      if (answers) test = testShort(answers, testGrade(set, answers));
    }
    const sub = { id, no: id, student: { klass: who.cls, name: who.name, sid: who.sid }, setId: set.id, setTitle: set.title, submittedAt: now, avgScore: avg, dictDone, dictTotal: set.items.length, reqTotal: req.length, reqDone, items, recordings: recs, test };
    if (!(await putJSON("subs/" + ym + "/" + id + ".json", sub, { ifNoneMatch: true }))) return [409, { ok: false, msg: "이미 제출된 과제예요." }];
    const sum = { id, student: sub.student, setId: set.id, setTitle: set.title, submittedAt: now, avgScore: avg, dictDone, dictTotal: set.items.length, reqTotal: req.length, reqDone, recCount: recs.length, test };
    await update("data/subs-" + ym + ".json", () => ({ list: [] }), (d) => { d.list = arr(d.list).filter((x) => x.id !== id); d.list.push(sum); });
    let hw = null; // 📸 이 세트로 낸 과제가 있으면 과제 제출 기록(노션)에도 남겨요 — 실패해도 제출은 그대로 돼요
    if (H && H.hwDone) { try { hw = await H.hwDone(who, sum); } catch (e) { console.error("[listening] hw", e); hw = { linked: 0, error: true }; } }
    return [200, { ok: true, id, avgScore: avg, submittedAt: now, recCount: recs.length, reqDone, reqTotal: req.length, hw, test: test ? { c: test.c, t: test.t, sc: test.sc, pts: test.pts, max: test.max } : null }];
  }
  if (act === "ls_hw_link") { // 📸 과제가 나오기 전에 이미 낸 세트: 그 제출로 과제 기록 남기기 (여러 번 불러도 처음 기록만 남아요)
    const id = String(b.subId || ""); if (!subIdOk(id)) return [400, { ok: false, msg: "제출 번호가 올바르지 않아요." }];
    const d = (await getJSON("data/subs-" + id.slice(0, 6) + ".json")).data || { list: [] };
    const sum = arr(d.list).find((x) => x.id === id && x.student && x.student.sid === who.sid);
    if (!sum) return [404, { ok: false, msg: "제출 기록을 찾지 못했어요." }];
    let hw = null; if (H && H.hwDone) hw = await H.hwDone(who, sum);
    return [200, { ok: true, hw }];
  }
  return [400, { ok: false, msg: "알 수 없는 요청이에요." }];
}

/* ---------- 선생님 ---------- */
async function teacherAct(act, b, me) {
  if (act === "ls_t_check") {
    const e = E(), out = { ok: true, env: { R2_ACCOUNT_ID: !!e.acct, R2_ACCESS_KEY_ID: !!e.id, R2_SECRET_ACCESS_KEY: !!e.secret, LISTEN_BUCKET: !!e.bucket } };
    if (!ready()) return [200, Object.assign(out, { ready: false })];
    try { await list("data/"); out.bucket = true; } catch (err) { out.bucket = false; out.err = (err.why ? err.why + " — " : "") + String(err.message || err).slice(0, 300); }
    if (out.bucket) { // 쓰기 점검: 그냥 저장 → 조건부 저장(새 파일·고치기) → 읽기 → 지우기
      const k = "test/write-check.json", steps = [];
      const step = async (name, fn) => { try { const v = await fn(); steps.push({ name, ok: v !== false }); return v; } catch (err) { steps.push({ name, ok: false, err: (err.why ? err.why + " — " : "") + String(err.message || err).slice(0, 200) }); return false; } };
      await del(k).catch(() => {}); NOCOND = false;
      await step("저장", () => putJSON(k, { at: Date.now() }));
      await del(k).catch(() => {});
      await step("새 파일 저장 (If-None-Match)", () => putJSON(k, { at: Date.now() }, { ifNoneMatch: true }));
      const g = await step("읽기", async () => (await getJSON(k)).etag || false);
      if (g) await step("고쳐 저장 (If-Match)", () => putJSON(k, { at: Date.now(), n: 2 }, { ifMatch: g }));
      await step("지우기", () => del(k));
      out.write = steps; out.writeOk = steps.every((x) => x.ok); out.nocond = NOCOND;
    }
    if (out.bucket) { out.corsUrl = putUrl("test/cors-check.txt", 600); out.corsGet = getUrl("test/cors-check.txt"); }
    return [200, Object.assign(out, { ready: true })];
  }
  if (!ready()) return [503, { ok: false, error: "unset", msg: "Cloudflare R2 연결 설정(Vercel 환경변수)이 아직 없어요." }];
  if (act === "ls_t_sets") { const D = (await getJSON(SETS)).data || newSets(); return [200, { ok: true, sets: D.sets.map(withUrls), hidden: D.hidden || [] }]; }
  if (act === "ls_t_save") {
    let saved = null, dropped = [], prev = null;
    const D = await update(SETS, newSets, (d) => {
      const i = d.sets.findIndex((s) => s.id === (b.set || {}).id), old = i >= 0 ? d.sets[i] : null;
      saved = cleanSet(b.set || {}, old, me); prev = old;
      if (old) { const keep = new Set(audioKeys(saved)); dropped = audioKeys(old).filter((k) => !keep.has(k)); d.sets[i] = saved; } else d.sets.unshift(saved);
    });
    if (dropped.length) await dropAudio(dropped, D.sets);
    let regraded = false;
    if (prev && hasTest(prev) && keySig(prev) !== keySig(saved)) { try { await regradeIndexes(saved); regraded = true; } catch (e) { console.error("[listening] regrade", e); } }
    return [200, { ok: true, set: withUrls(saved), regraded }];
  }
  if (act === "ls_t_img") { // 📝 문제 그림 올릴 임시 주소
    const setId = /^set-[a-z0-9-]{4,60}$/i.test(b.setId || "") ? b.setId : null; if (!setId) return [400, { ok: false, msg: "세트 정보가 올바르지 않아요." }];
    const ext = IMG_TYPES[String(b.mime || "").toLowerCase()]; if (!ext) return [400, { ok: false, msg: "그림은 PNG · JPG · GIF · WEBP 파일만 올릴 수 있어요." }];
    if (Number(b.size) > 8 * 1024 * 1024) return [400, { ok: false, msg: "그림이 너무 커요. (8MB까지)" }];
    const key = "img/" + setId + "/" + rnd(16) + "." + ext;
    return [200, { ok: true, key, url: putUrl(key, 1800), get: getUrl(key) }];
  }
  if (act === "ls_t_export") { // 📤 TEST 관리에서 불러가기: OMR 정답표 줄 + 문제은행 모양 문항
    const D = (await getJSON(SETS)).data || newSets(), s = D.sets.find((x) => x.id === b.id);
    if (!s) return [404, { ok: false, msg: "듣기 세트를 찾지 못했어요." }];
    if (!hasTest(s)) return [400, { ok: false, msg: "이 세트에는 실전 문제(객관식)가 없어요. 듣기 앱에서 문제와 정답을 먼저 넣어 주세요." }];
    return [200, Object.assign({ ok: true }, exportSet(s))];
  }
  if (act === "ls_t_del") {
    let gone = null;
    const D = await update(SETS, newSets, (d) => { const i = d.sets.findIndex((s) => s.id === b.id); if (i < 0) return false; gone = d.sets.splice(i, 1)[0]; });
    if (gone) await dropAudio(audioKeys(gone), D.sets);
    return [200, { ok: true }];
  }
  if (act === "ls_t_pub") {
    await update(SETS, newSets, (d) => {
      if (b.sample) { d.hidden = arr(d.hidden).filter((x) => x !== b.id); if (!b.on) d.hidden.push(one(b.id, 60)); return; }
      const s = d.sets.find((x) => x.id === b.id); if (!s) return false; s.published = !!b.on;
    });
    return [200, { ok: true }];
  }
  if (act === "ls_t_audio") { // 선생님 MP3 올릴 임시 주소
    const setId = /^set-[a-z0-9-]{4,60}$/i.test(b.setId || "") ? b.setId : null; if (!setId) return [400, { ok: false, msg: "세트 정보가 올바르지 않아요." }];
    if (Number(b.size) > 150 * 1024 * 1024) return [400, { ok: false, msg: "파일이 너무 커요. (150MB까지)" }];
    const key = "audio/" + setId + "/" + rnd(16) + "." + extOf(b.name, b.mime);
    return [200, { ok: true, key, url: putUrl(key, 3600), get: getUrl(key) }];
  }
  if (act === "ls_t_subs") { const l = await monthIndexes(b.all ? 0 : Math.max(1, Math.min(24, Number(b.months) || 6))); return [200, { ok: true, list: l }]; }
  if (act === "ls_t_sub") {
    if (!subIdOk(b.id)) return [400, { ok: false, msg: "제출 번호가 올바르지 않아요." }];
    const s = (await getJSON("subs/" + b.id.slice(0, 6) + "/" + b.id + ".json")).data;
    if (!s) return [404, { ok: false, msg: "제출 기록을 찾지 못했어요." }];
    if (s.test && s.test.a) { // 지금 정답으로 다시 채점해서 문항별로 보여 줘요
      const D = (await getJSON(SETS)).data || newSets(), set = D.sets.find((x) => x.id === s.setId);
      if (set && hasTest(set)) {
        const g = testGrade(set, s.test.a), qOf = new Map(set.items.filter((it) => it.q).map((it) => [it.id, it.q]));
        s.test = Object.assign(testShort(s.test.a, g), { rows: g.rows.map((r) => Object.assign(r, { text: qOf.get(r.itemId).text, opts: qOf.get(r.itemId).opts, n: qOf.get(r.itemId).n })) });
      }
    }
    const urls = {}, dls = {};
    arr(s.recordings).forEach((r) => {
      const ext = (r.key.match(/\.([a-z0-9]+)$/i) || [])[1] || "webm";
      urls[r.key] = getUrl(r.key);
      dls[r.key] = dlUrl(r.key, (s.student.klass + "_" + s.student.name + "_" + s.setTitle + "_문항" + r.no + "." + ext).replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "_"));
    });
    return [200, { ok: true, sub: s, urls, dls }];
  }
  if (act === "ls_t_fb") {
    if (!subIdOk(b.id)) return [400, { ok: false, msg: "제출 번호가 올바르지 않아요." }];
    const text = one(b.text, 100), at = Date.now(), ym = b.id.slice(0, 6);
    let found = false;
    await update("subs/" + ym + "/" + b.id + ".json", () => null, (s) => { if (!s) return false; found = true; s.feedback = text; s.feedbackAt = at; s.feedbackBy = me.name; });
    if (!found) return [404, { ok: false, msg: "제출 기록을 찾지 못했어요." }];
    await update("data/subs-" + ym + ".json", () => ({ list: [] }), (d) => { const x = arr(d.list).find((y) => y.id === b.id); if (!x) return false; x.feedback = text; x.feedbackAt = at; });
    return [200, { ok: true, feedback: text, feedbackAt: at }];
  }
  return [400, { ok: false, msg: "알 수 없는 요청이에요." }];
}

/* ---------- 입구 ---------- */
// H: monthly.js 의 도구들 { siteOk, readToken, whoTeacher, tBlocked, tFail, hwDone }
async function handle(act, b, req, send, H) {
  try {
    if (act === "ls_ping") return send(200, { ok: true, ready: ready() });
    if (act.startsWith("ls_t_")) {
      const ip = String((req.headers["x-forwarded-for"] || "").split(",")[0]).trim() || "x";
      if (H.tBlocked(ip)) return send(429, { ok: false, error: "limit", msg: "코드를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요." });
      const me = await H.whoTeacher(b.code);
      if (me && me.down) return send(503, { ok: false, error: "down", msg: "선생님 확인이 잠깐 안 됐어요. 잠시 뒤 다시 시도해 주세요." });
      if (!me) { H.tFail(ip); return send(401, { ok: false, error: "code", msg: "선생님 코드가 맞지 않아요." }); }
      const [code, body] = await teacherAct(act, b, me); return send(code, body);
    }
    if (!H.siteOk(req)) return send(401, { ok: false, error: "site", msg: "입장 코드가 필요해요. 페이지를 새로고침해 주세요." });
    const who = H.readToken(b.token);
    if (!who || !who.sid) return send(401, { ok: false, error: "login", relogin: true, msg: "로그인 시간이 끝났어요. 다시 로그인해 주세요." });
    if (!ready()) return send(503, { ok: false, error: "unset", msg: "아직 준비되지 않았어요. 선생님께 알려 주세요." });
    const [code, body] = await studentAct(act, b, who, H); return send(code, body);
  } catch (e) {
    console.error("[listening]", act, e);
    const why = (e && e.why) || (e && /^R2 |busy/.test(e.message || "") ? "" : "서버 오류: " + String((e && e.message) || e).slice(0, 80));
    return send(502, { ok: false, error: "r2", msg: "저장소에 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." + (why ? " (" + why + ")" : ""), debug: String((e && e.message) || e).slice(0, 300) });
  }
}
/* 📸 과제 현황용: 이 세트들의 제출 요약 (since 이후 달들의 data/subs-YYYYMM.json) — 저장소 준비 전이면 빈 목록 */
async function subsFor(setIds, since) {
  if (!ready() || !setIds || !setIds.length) return [];
  const want = new Set(setIds), months = [], end = kst().ym;
  const d0 = new Date(Math.max(Number(since) || 0, Date.now() - 200 * 864e5) + 9 * 3600e3);
  for (let y = d0.getUTCFullYear(), m = d0.getUTCMonth() + 1; months.length < 8; m++) { if (m > 12) { m = 1; y++; } const ym = y + String(m).padStart(2, "0"); months.push(ym); if (ym >= end) break; }
  const lists = await Promise.all(months.map((ym) => getJSON("data/subs-" + ym + ".json").then((r) => arr((r.data || {}).list)).catch(() => [])));
  const nid = (x) => String(x || "").replace(/-/g, "").toLowerCase();
  return [].concat(...lists).filter((x) => x && x.student && want.has(x.setId)).map((x) => ({ id: x.id, sid: nid(x.student.sid), setId: x.setId, at: Number(x.submittedAt) || 0, avg: Number(x.avgScore) || 0,
    dictDone: x.dictDone == null ? null : Number(x.dictDone), dictTotal: x.dictTotal == null ? null : Number(x.dictTotal), reqDone: Number(x.reqDone) || 0, reqTotal: Number(x.reqTotal) || 0, recCount: Number(x.recCount) || 0, test: x.test ? { c: x.test.c, t: x.test.t, sc: x.test.sc } : null }));
}
module.exports = { handle, subsFor, fileUrl, _test: { G, presign, cleanSet, kst, cleanQ, testGrade, exportSet, forStudent } };
