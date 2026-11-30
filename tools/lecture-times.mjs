// ⏱ 강의 런닝타임 계산 → /lecture-times.json
// 강의(HTML)가 쓰는 음성 파일(mp3)의 길이를 모두 더해요. (1.0배속 기준 · 문장 사이 쉬는 시간 포함)
//  - AI 강의 플레이어(lecturePlayer): 슬라이드의 문장마다 「음성폴더/번호.mp3」 + 쉬는 시간(pause)
//    음성 파일이 없는 문장은 플레이어처럼 자막 길이로 어림해요.
//  - 예전 강의: HTML 안에 적힌 "…/숫자.mp3" 주소들의 길이를 더해요.
// 결과: { "v": 1, "t": { "구문/…/unit01.html": 초, … } }  (음성 없이 자막만으로 어림한 강의는 음수)
// 한 번 계산한 강의는 tools/.lecture-times-cache.json 에 기억 → 바뀐 강의만 다시 계산해요.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AREAS = ["문법", "구문", "독해", "교과서", "듣기", "어휘"];
const OUT = path.join(ROOT, "lecture-times.json"), CACHE = path.join(ROOT, "tools", ".lecture-times-cache.json");

// ---------- mp3 길이 (프레임을 하나씩 세요: CBR·VBR 모두 정확) ----------
const BR = { // [버전][레이어] → kbps 표
  1: { 1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
  2: { 1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], 3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] },
};
const SR = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 25: [11025, 12000, 8000] };
export function mp3Seconds(buf) {
  let i = 0;
  if (buf.length > 10 && buf.toString("latin1", 0, 3) === "ID3") i = 10 + ((buf[6] & 127) << 21 | (buf[7] & 127) << 14 | (buf[8] & 127) << 7 | (buf[9] & 127)) + (buf[5] & 16 ? 10 : 0);
  let end = buf.length; if (end > 128 && buf.toString("latin1", end - 128, end - 125) === "TAG") end -= 128;
  let secs = 0, frames = 0, miss = 0;
  while (i + 4 <= end) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) { i++; if (++miss > 65536) break; continue; }
    const vb = (buf[i + 1] >> 3) & 3, lb = (buf[i + 1] >> 1) & 3, bi = buf[i + 2] >> 4, si = (buf[i + 2] >> 2) & 3, pad = (buf[i + 2] >> 1) & 1;
    if (vb === 1 || lb === 0 || bi === 0 || bi === 15 || si === 3) { i++; continue; }
    const ver = vb === 3 ? 1 : vb === 2 ? 2 : 25, layer = 4 - lb, kbps = BR[ver === 1 ? 1 : 2][layer][bi], sr = SR[ver][si];
    const spf = layer === 1 ? 384 : layer === 2 ? 1152 : ver === 1 ? 1152 : 576;
    const len = layer === 1 ? (Math.floor(12 * kbps * 1000 / sr) + pad) * 4 : Math.floor((spf / 8) * kbps * 1000 / sr) + pad;
    if (len < 5) { i++; continue; }
    secs += spf / sr; frames++; i += len;
  }
  return frames ? secs : 0;
}

// ---------- 강의 HTML 읽기 ----------
function jsonAt(s, start) { // s[start] === "{" → 짝이 맞는 } 까지
  let d = 0, q = false, e = false;
  for (let k = start; k < s.length; k++) {
    const c = s[k];
    if (q) { if (e) e = false; else if (c === "\\") e = true; else if (c === '"') q = false; continue; }
    if (c === '"') q = true; else if (c === "{") d++; else if (c === "}" && --d === 0) return s.slice(start, k + 1);
  }
  return null;
}
const exists = (p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };

// 이 강의가 쓰는 소리 조각들: [{ file | est(초) , pause(초) }]
function partsOf(file, html) {
  const dir = path.dirname(file), name = path.basename(file).replace(/\.html?$/i, "");
  const m = html.indexOf("lecturePlayer(document.getElementById(");
  if (m >= 0) {
    const j = html.indexOf("{", m), raw = j > 0 ? jsonAt(html, j) : null; let D = null;
    try { D = raw && JSON.parse(raw); } catch (e) { D = null; }
    if (D && Array.isArray(D.slides)) {
      const cands = [D.audioDir, name + "_audio", name.replace(/_AI강의$/, "") + "_audio", "audio"].map((x) => String(x || "").replace(/\/+$/, "")).filter(Boolean);
      const segs = []; D.slides.forEach((sl) => (sl.segs || []).forEach((g) => segs.push(g)));
      const base = cands.map((c) => path.join(dir, c)).find((p) => isDir(p) && segs.some((g) => exists(path.join(p, g.n + ".mp3")))) || null;
      return segs.map((g) => {
        const f = base ? path.join(base, g.n + ".mp3") : null, pause = (+g.pause || 0) / 1000;
        return f && exists(f) ? { file: f, pause } : { est: Math.max(1.8, String(g.text || "").length * 0.13 + 0.7), pause };
      });
    }
  }
  const out = [], seen = new Set(), re = /["']([^"'<>\s]+?\.mp3)["']/g; let x;
  while ((x = re.exec(html))) {
    let u = x[1]; if (/^(https?:|data:)/.test(u) || u.includes("+")) continue;
    try { u = decodeURI(u); } catch (e) {}
    const f = u.startsWith("/") ? path.join(ROOT, u) : path.join(dir, u);
    if (!seen.has(f) && exists(f)) { seen.add(f); out.push({ file: f, pause: 0 }); }
  }
  return out;
}

function walk(d, out) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!/_audio$|^audio$|^node_modules$/.test(e.name)) walk(p, out); }
    else if (/\.html?$/i.test(e.name) && e.name !== "index.html") out.push(p);
  }
}

const cache = (() => { try { return JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch (e) { return {}; } })();
const files = []; AREAS.forEach((a) => { if (isDir(path.join(ROOT, a))) walk(path.join(ROOT, a), files); });
const t = {}, newCache = {}; let fresh = 0, reused = 0;
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join("/");
  const html = fs.readFileSync(f, "utf8"), parts = partsOf(f, html);
  if (!parts.length) continue;
  const sig = html.length + ":" + parts.length + ":" + parts.reduce((a, p) => a + (p.file ? fs.statSync(p.file).size : 0), 0);
  let sec;
  if (cache[rel] && cache[rel].sig === sig) { sec = cache[rel].s; reused++; }
  else {
    let s = 0, real = 0;
    for (const p of parts) { if (p.file) { const d = mp3Seconds(fs.readFileSync(p.file)); s += d; if (d) real++; } else s += p.est; s += p.pause; }
    sec = real ? Math.round(s) : -Math.round(s); fresh++;
  }
  if (sec) { t[rel] = sec; newCache[rel] = { sig, s: sec }; }
}
const sorted = Object.fromEntries(Object.keys(t).sort().map((k) => [k, t[k]]));
fs.writeFileSync(OUT, JSON.stringify({ v: 1, t: sorted }));
fs.writeFileSync(CACHE, JSON.stringify(newCache));
console.log("⏱ 강의 " + Object.keys(t).length + "개 (새로 계산 " + fresh + " · 그대로 " + reused + ")");

// 문제은행 목록(exam-bank/catalog.json)의 과마다 강의 시간(sec)도 적어 둬요 → 🎬 인강 과제 고를 때 바로 보여요
try {
  const CAT = path.join(ROOT, "exam-bank", "catalog.json"), cat = JSON.parse(fs.readFileSync(CAT, "utf8")); let n = 0;
  for (const b of cat.books || []) {
    let units = {}; try { units = JSON.parse(fs.readFileSync(path.join(ROOT, "exam-bank", "books", b.id + ".json"), "utf8")).units || {}; } catch (e) { continue; }
    for (const c of b.chapters || []) for (const u of c.units || []) {
      const f = units[u.id] && units[u.id].file, s = f ? sorted[String(f).replace(/^\/+/, "")] : 0;
      if (s) { u.sec = s; n++; } else delete u.sec;
    }
  }
  fs.writeFileSync(CAT, JSON.stringify(cat, null, 1)); console.log("⏱ 문제은행 과 " + n + "개에 강의 시간 표시");
} catch (e) { console.log("문제은행 목록에는 못 넣었어요:", e.message); }
