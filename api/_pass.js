// api/_pass.js — ✅ 통과 기준 · 🔁 재시험 필요 판단 (점수 입력 · 온라인 시험 · 학부모 앱이 같이 써요)
//   기준: { by: "cnt"(점수·맞힌 개수 그대로) | "pct"(100점 환산), v: 숫자 }
//   시험 기록의 「통과 기준」 칸에는 사람이 읽는 글자로: 「18개 이상」 · 「85점 이상」 · 「100점 환산 80점 이상」
//   상태: "pass"(처음에 통과) · "repass"(n차 재시험에서 통과) · "need"(아직 통과 못 함 → 재시험 필요) · ""(기준 없음)

function norm(x) {
  if (!x || typeof x !== "object") return null;
  const by = x.by === "pct" ? "pct" : x.by === "cnt" ? "cnt" : "";
  const v = Number(x.v);
  return by && v > 0 && v <= (by === "pct" ? 100 : 100000) ? { by, v: Math.round(v * 10) / 10 } : null;
}
function text(ps, unitWord) {
  ps = norm(ps); if (!ps) return "";
  return ps.by === "pct" ? "100점 환산 " + ps.v + "점 이상" : ps.v + (unitWord === "점" ? "점" : "개") + " 이상";
}
function parse(t) {
  t = String(t || "").trim(); if (!t) return null;
  const m = t.match(/([\d.]+)\s*(?:개|점|%)?\s*이상/) || t.match(/([\d.]+)/);
  return m ? norm({ by: /환산|%/.test(t) ? "pct" : "cnt", v: Number(m[1]) }) : null;
}
function ok(ps, s, total) {
  if (!ps || typeof s !== "number" || !isFinite(s)) return null;
  if (ps.by === "cnt") return s >= ps.v - 1e-9;
  return total > 0 ? (s / total) * 100 >= ps.v - 1e-9 : null;
}
// score: 처음 점수 · retests: [{ s, d }] 재시험 회차들 · chk: 「재시험」 체크 (기준이 없을 때만 씀)
function status(ps, score, total, retests, chk) {
  const R = Array.isArray(retests) ? retests : [];
  if (ps) {
    const first = ok(ps, score, total);
    if (first === null) return { st: "" };
    if (first) return { st: "pass" };
    const k = R.findIndex((x) => ok(ps, x && x.s, total));
    return k >= 0 ? { st: "repass", n: k + 1 } : { st: "need" };
  }
  return chk && !R.length ? { st: "need" } : { st: "" };
}
// 「통과 기준」 칸이 없으면 시험 기록 DB에 한 번 만들어요
const made = new Map();
async function ensureProp(notion, dbId) {
  if (made.get(dbId)) return true;
  const db = await notion("databases/" + dbId, "GET");
  if (!db) return false;
  if (db.properties && db.properties["통과 기준"]) { made.set(dbId, true); return true; }
  const up = await notion("databases/" + dbId, "PATCH", { properties: { "통과 기준": { rich_text: {} } } });
  if (up) made.set(dbId, true);
  return !!up;
}

module.exports = { norm, text, parse, ok, status, ensureProp };
