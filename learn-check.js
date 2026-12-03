/**
 * learn-check.js — 강의 페이지용 "학습 완료 인증"
 * ------------------------------------------------------
 * chat-widget.js 가 자동으로 불러옵니다. (강의 HTML은 고칠 필요 없음)
 *
 * 1) 강의를 보는 동안 몰래(가볍게) 기록합니다.
 *    - 시청률: 전체 슬라이드 중 실제로 넘겨 본 슬라이드 비율
 *    - 집중시간: 화면을 켜 두고 강의가 재생 중이거나 직접 조작한 시간
 *    - 자리비움: 강의 재생 중에 다른 탭/앱으로 나간 횟수
 *    - 최고 배속
 * 2) 강의를 다 보면 '학습 인증' 버튼을 눌러
 *    확인 문제 + 한줄요약 + 이해도 + 선생님께 한마디를 제출합니다. → /api/report → 선생님 노션(+구글 시트)에 자동 기록
 * 3) 확인 문제 (2026.12 개선)
 *    - 메이커가 강의 파일에 넣어 둔 '확인 문제 은행'(<script id="cm-check">, 객관식 20 + 배열 5)을 가장 먼저 씀
 *    - 은행·강의 속 문제·AI 문제를 한데 모아 겹치는 문제와 정답이 문제에 드러난 문제를 빼고,
 *      영역(내용·구문·문법·어휘)을 고르게 섞어 학생마다 다른 10문항을 뽑음
 *    - 그 학생이 전에 받은 문제는 되도록 피하고, 문제 창을 닫았다 열면 새 문제로 바뀜(강의 화면 보며 베끼기 방지)
 *    - 문제를 푸는 동안 AI 조교(chat-widget.js)에 이 문제들을 '잠금'으로 알려 답을 알려 주지 않게 함
 * ------------------------------------------------------
 */
(function () {
  if (window.__cmLearn) return;
  window.__cmLearn = true;

  // 반 목록 (바꾸고 싶으면 여기만 고치면 됩니다)
  var CLASSES = ["초6 S반", "중1 S반", "중2 일등급반", "중2 사관반", "중3 일등급반"];
  var PASS_COVERAGE = 0.8;   // 이만큼 보면 '다 봤다'로 봄
  var QUIZ_TOTAL = 10;       // 확인 문제 총 문항 수 (강의 속 문제 + 부족하면 AI 출제)
  var MAX_ARRANGE = 3;       // 그중 '어구 배열(터치)' 문제 최대 개수
  var ARR_PICK = 2;          // 문제 은행이 있을 때 배열 문제 기본 개수
  var MIX = [["내용", 3], ["구문", 2], ["문법", 2], ["어휘", 1]]; // 영역별 기본 문항 수 (모자라면 다른 영역으로 채움)
  var AI_POOL = 20;          // 강의 속 문제가 모자랄 때 AI에게 한 번에 받아 둘 문제 수 (학생마다 이 중에서 골라 냄)
  // 다른 사이트(예: 1topmaker)에서 불러와도 이 학원 서버(cmacademy)로 기록이 모이도록, 이 파일이 있는 서버 주소를 씀
  var BASE = "";
  try {
    var me = document.currentScript && document.currentScript.src;
    if (me) { var o = new URL(me, location.href).origin; if (o !== location.origin) BASE = o; }
  } catch (e) {}
  var API = BASE + "/api/report";
  var LS_ME = "cm-learn-me";           // (예전 방식: 이름을 기기에 저장 → 공용 태블릿 문제로 더는 쓰지 않고 지움)
  var SS_SESS = "cm-learn-sess";       // 이번 접속 동안만 기억(탭을 닫으면 사라짐)
  var IDLE_MS = 10 * 60 * 1000;        // 이 시간 동안 손대지 않으면 자동으로 로그아웃
  var PROG_FRESH_MS = 60 * 60 * 1000;  // 시청 기록은 마지막 활동 후 이 시간이 지나면 새로 시작
  var LS_CODE = "cm-chat-code"; // AI 조교와 같은 입장 코드를 함께 씀
  var PATH = location.pathname;
  var LS_PROG = "cm-learn:" + PATH;

  function lsGet(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function jGet(k) { try { return JSON.parse(lsGet(k) || "null"); } catch (e) { return null; } }
  function jSet(k, v) { lsSet(k, JSON.stringify(v)); }
  try { localStorage.removeItem(LS_ME); } catch (e) {}
  function sess() {
    try {
      var o = JSON.parse(sessionStorage.getItem(SS_SESS) || "null");
      if (!o || !o.token || Date.now() - (o.at || 0) > 3 * 3600 * 1000) return null;
      return o;
    } catch (e) { return null; }
  }
  function setSess(o) { try { o.at = Date.now(); sessionStorage.setItem(SS_SESS, JSON.stringify(o)); } catch (e) {} }
  function clearSess() { try { sessionStorage.removeItem(SS_SESS); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // ================================================================
  // 1. 강의 자료 읽기 (스크립트 안의 슬라이드·자막 데이터)
  // ================================================================
  // 스크립트 글자에서 start 위치의 { 또는 [ 로 시작하는 JSON 덩어리를 통째로 잘라냄
  function sliceJson(s, start) {
    var open = s[start], close = open === "{" ? "}" : "]", depth = 0, inStr = false;
    for (var i = start; i < s.length; i++) {
      var c = s[i];
      if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") { depth--; if (depth === 0) return s.slice(start, i + 1); }
    }
    return "";
  }
  function lectureData() {
    var out = [];
    var scripts = document.querySelectorAll("script:not([src])");
    for (var k = 0; k < scripts.length; k++) {
      var s = scripts[k].textContent || "";
      if (s.length < 50) continue;
      s = s.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\/=]{60,}/gi, "");
      var marks = [/lecturePlayer\([^,]*,\s*\{/g, /var\s+D\s*=\s*\{/g, /var\s+A\s*=\s*\[/g];
      for (var m = 0; m < marks.length; m++) {
        var re = marks[m], hit;
        while ((hit = re.exec(s))) {
          var j = sliceJson(s, hit.index + hit[0].length - 1);
          if (!j) continue;
          try { out.push(JSON.parse(j)); } catch (e) {}
        }
      }
    }
    return out;
  }
  function collectStrings(o, key, acc) {
    if (typeof o === "string") { acc.push({ k: key, v: o }); return acc; }
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) collectStrings(o[i], key, acc); return acc; }
    if (o && typeof o === "object") for (var p in o) if (Object.prototype.hasOwnProperty.call(o, p)) collectStrings(o[p], p, acc);
    return acc;
  }
  var parser = window.DOMParser ? new DOMParser() : null;
  function htmlText(h) {
    if (!/[<&]/.test(h)) return clean(h);
    if (!parser) return clean(h.replace(/<[^>]+>/g, " "));
    // 칸(div·li·td 등) 사이 글자가 붙지 않도록 태그 앞에 띄어쓰기를 넣고 읽음
    var d = parser.parseFromString("<div>" + h.replace(/<(?!\/?(b|i|u|em|strong|span|small|sup|sub)\b)/gi, " <") + "</div>", "text/html");
    return clean(d.body.textContent);
  }

  var LECTURE_TEXT = "", LECTURE_Q = [];
  function readLecture() {
    var strs = [];
    lectureData().forEach(function (d) { collectStrings(d, "", strs); });
    var texts = [], seen = {}, slideHtml = [];
    strs.forEach(function (x) {
      if (x.k === "u" || x.k === "hl" || x.k === "brand" || x.k === "reveal") return;
      if (/^(audio|https?:|\.\/|\/)/.test(x.v) && x.v.length < 200) return;
      if (/<[a-z]/i.test(x.v)) slideHtml.push(x.v);
      var t = htmlText(x.v);
      if (t.length < 4 || seen[t]) return;
      seen[t] = 1; texts.push(t);
    });
    // 슬라이드가 HTML에 그대로 있는 강의(gl-item 형식)
    var stage = document.querySelector(".gl-stage, main");
    if (stage && texts.join("").length < 200) texts.push(clean(stage.textContent));
    LECTURE_TEXT = texts.join("\n").slice(0, 6000);
    LECTURE_Q = extractQuestions(slideHtml);
  }

  function normAns(s) {
    return String(s || "").toLowerCase()
      .replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+([,.!?;:])/g, "$1").replace(/[.!?。]+\s*$/, "")
      .replace(/\s+/g, " ").trim();
  }
  // 긴 문장을 의미 덩어리(chunk)로 나눔: 쉼표 뒤, 전치사·접속사·관계사 앞에서 끊고, 너무 짧은 덩어리는 이웃과 합침
  var BREAK_BEFORE = /^(in|on|at|of|to|with|without|by|for|from|as|into|onto|about|over|under|between|through|during|after|before|among|against|within|upon|toward|towards|that|which|who|whom|whose|when|where|while|because|since|if|although|though|unless|until|whether|and|but|or|than|so|yet)$/i;
  function chunkSentence(words) {
    var ch = [], cur = [];
    words.forEach(function (w, i) {
      var bare = w.replace(/[^A-Za-z']/g, "");
      if (cur.length && (BREAK_BEFORE.test(bare) || /[,;:]$/.test(words[i - 1]))) { ch.push(cur); cur = []; }
      cur.push(w);
    });
    if (cur.length) ch.push(cur);
    // 1단어 덩어리(to, When 등)는 뒤 덩어리와 합침 (마지막이면 앞과 합침)
    for (var i = 0; i < ch.length; i++) {
      if (ch[i].length === 1 && ch.length > 1) {
        if (i < ch.length - 1) { ch[i + 1] = ch[i].concat(ch[i + 1]); ch.splice(i, 1); i--; }
        else { ch[i - 1] = ch[i - 1].concat(ch[i]); ch.pop(); }
      }
    }
    // 덩어리가 너무 많으면(10개 초과) 가장 짧은 이웃끼리 합침, 너무 긴 덩어리(6단어 초과)는 절반으로
    while (ch.length > 10) {
      var best = 0, bl = 99;
      for (var j = 0; j < ch.length - 1; j++) { var l = ch[j].length + ch[j + 1].length; if (l < bl) { bl = l; best = j; } }
      ch.splice(best, 2, ch[best].concat(ch[best + 1]));
    }
    var out = [];
    ch.forEach(function (c) {
      if (c.length > 6) { var h = Math.ceil(c.length / 2); out.push(c.slice(0, h).join(" ")); out.push(c.slice(h).join(" ")); }
      else out.push(c.join(" "));
    });
    return out;
  }
  function extractQuestions(htmls) {
    if (!parser) return [];
    var qs = [];
    htmls.forEach(function (h) {
      if (h.indexOf("g-q") < 0) return;
      var d = parser.parseFromString("<div>" + h + "</div>", "text/html").body;
      var qEl = d.querySelector(".g-q");
      if (!qEl) return;
      var qs1 = d.querySelector(".g-qs");
      var kind = d.querySelector(".g-kind");
      var ansEl = d.querySelector(".g-ans .a");
      var expEl = d.querySelector(".g-exp");
      var answer = ansEl ? clean(ansEl.textContent) : "";
      var item = {
        kind: kind ? clean(kind.textContent) : "",
        q: clean(qEl.textContent), sub: qs1 ? qs1.textContent.replace(/[ \t]+/g, " ").trim() : "",
        exp: expEl ? clean(expEl.textContent) : "", answer: answer, src: "lecture",
      };
      var opts = d.querySelectorAll(".g-opt");
      if (opts.length >= 2) {
        var list = [], okIdx = -1;
        for (var i = 0; i < opts.length; i++) {
          var o = opts[i].cloneNode(true), b = o.querySelector("b");
          if (b) b.remove();
          var t = clean(o.textContent);
          list.push(t);
          if (opts[i].getAttribute("data-ok")) okIdx = i;
        }
        if (okIdx < 0 && answer) for (var x = 0; x < list.length; x++) if (normAns(list[x]) === normAns(answer)) okIdx = x;
        // '배열' 같은 조각 보기(정답이 보기 중에 없음)는 객관식으로 낼 수 없음
        if (okIdx < 0) return;
        item.type = "mc"; item.opts = list; item.ans = okIdx; item.answer = list[okIdx];
      } else {
        // 타자 입력 문제는 내지 않음 → 영어 문장이 정답이면 '어구 터치 배열' 문제로 바꿈
        // 오류 수정·배열 유형만 터치 배열로 바꿈 (영작·빈칸 등 다른 타자 문제는 내지 않음 → AI 객관식이 대신 채움)
        if (!/오류|배열|순서/.test(item.kind + " " + item.q)) return;
        if (!answer || /[가-힣]/.test(answer) || answer.length > 300) return;
        var one = answer.split(/\s+\/\s+|\s*\|\s*|\s+또는\s+/)[0];
        var words = one.trim().split(/\s+/);
        if (words.length < 3 || words.length > 45) return; // 단어·짧은 빈칸 답은 제외(객관식으로 AI가 보충)
        if (words.length >= 9) words = chunkSentence(words); // 긴 문장은 의미 덩어리(chunk) 단위로
        item.type = "arrange"; item.answer = one.trim(); item.words = words;
        item.sub = ""; // 틀린 문장·조각을 보여 주면 어순이 드러나므로 화면에 내지 않음
        if (/오류/.test(item.kind + item.q)) {
          item.fix = 1;
          item.q = "어구를 알맞은 순서로 터치하여 올바른 문장을 완성하세요.";
        } else {
          item.q = item.q.replace(/(영어로\s*)?(바르게\s*|알맞게\s*)?(다시\s*)?(쓰|써|배열하|나열하)(시오|세요|라)\.?/g, "완성하세요.");
        }
      }
      qs.push(item);
    });
    return qs;
  }

  // ---------- 메이커가 넣어 둔 확인 문제 은행 ----------
  function readBank() {
    var el = document.getElementById("cm-check");
    if (!el) return [];
    var t = null;
    try {
      t = JSON.parse(el.textContent || '""');
      if (typeof t === "string" && t.indexOf("cmq1:") === 0) t = JSON.parse(decodeURIComponent(escape(atob(t.slice(5)))));
    } catch (e) { return []; }
    if (!t || !Array.isArray(t.items)) return [];
    var out = [];
    t.items.forEach(function (x, i) {
      if (!x || !Array.isArray(x.opts) || x.opts.length < 2) return;
      var a = parseInt(x.ans, 10);
      if (!(a >= 0 && a < x.opts.length)) return;
      var opts = x.opts.map(clean);
      out.push({ id: "b:" + (x.id || "q" + i), type: "mc", src: "lecture", kind: clean(x.kind) || "확인 문제", focus: clean(x.focus),
        q: clean(x.q), sub: String(x.sub || "").replace(/[ \t]+/g, " ").trim(), opts: opts, ans: a, answer: opts[a], exp: clean(x.exp) });
    });
    (t.arrange || []).forEach(function (x, i) {
      var ans = clean(x && x.answer);
      if (!ans) return;
      var w = ans.split(/\s+/);
      if (w.length < 3 || w.length > 45) return;
      if (w.length >= 9) w = chunkSentence(w);
      out.push({ id: "b:" + (x.id || "a" + i), type: "arrange", src: "lecture", kind: "구문 · 배열", focus: clean(x.focus) || "arr" + x.n,
        q: "우리말 뜻에 맞게 어구를 터치하여 문장을 완성하세요.", sub: x.ko ? "뜻: " + clean(x.ko) : "", answer: ans, words: w });
    });
    return out;
  }
  function hashStr(s) { var h = 5381; s = String(s); for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function keyText(s) { return normAns(s).replace(/[^a-z0-9가-힣' ]+/g, " ").replace(/\s+/g, " ").trim(); }
  function withId(q, pre) { if (!q.id) q.id = pre + hashStr(keyText(q.q + " " + (q.sub || "") + " " + q.answer)); return q; }
  // 정답 보기가 문제·제시문에 그대로 들어 있고, 오답은 대부분 안 들어 있으면 '정답이 보이는 문제'로 보고 뺌
  function leaks(q) {
    if (q.type !== "mc") return false;
    var st = keyText(q.q + " " + (q.sub || "")), r = keyText(q.opts[q.ans]);
    if (r.length < 3 || st.indexOf(r) < 0) return false;
    var others = q.opts.filter(function (_, i) { return i !== q.ans; }).filter(function (o) { var x = keyText(o); return x.length >= 3 && st.indexOf(x) >= 0; }).length;
    return others < 2;
  }
  function badMC(q) {
    if (q.type !== "mc") return false;
    var u = {};
    return q.opts.some(function (o) { var k = keyText(o); if (!k || u[k]) return true; u[k] = 1; return false; });
  }
  // 같은 문제(문장·포인트·정답이 같은 것) 빼기
  function dedupe(list) {
    var sq = {}, sf = {}, sa = {}, out = [];
    list.forEach(function (q) {
      var kq = keyText(q.q + " " + (q.sub || "")), kf = q.focus ? keyText(q.focus) : "", ka = q.type === "arrange" ? keyText(q.answer) : "";
      if (sq[kq] || (kf && sf[kf]) || (ka && sa[ka])) return;
      sq[kq] = 1; if (kf) sf[kf] = 1; if (ka) sa[ka] = 1;
      out.push(q);
    });
    return out;
  }
  function areaOf(kind) { kind = String(kind || ""); return /^\s*문법/.test(kind) ? "문법" : /^\s*구문/.test(kind) ? "구문" : /^\s*어휘/.test(kind) ? "어휘" : "내용"; }
  // 이 학생이 이 강의에서 전에 받은 문제 (같은 문제를 되도록 다시 내지 않음)
  function seenKey() { var c = sess(); return LS_PROG + ":seen:" + ((c && c.sid) || "guest"); }
  function seenGet() { var a = jGet(seenKey()) || [], m = {}; a.forEach(function (id) { m[id] = 1; }); return m; }
  function seenAdd(list) { var a = (jGet(seenKey()) || []).concat(list.map(function (q) { return q.id; })); jSet(seenKey(), a.slice(-80)); }
  // 영역을 고르게, 안 본 문제부터 뽑기
  function pickQuiz(pool, seen, nArr) {
    function fresh(l) { return shuffle(l.filter(function (q) { return !seen[q.id]; })).concat(shuffle(l.filter(function (q) { return seen[q.id]; }))); }
    var out = [], usedF = {};
    function take(q) {
      if (out.length >= QUIZ_TOTAL || out.indexOf(q) >= 0) return false;
      var f = q.focus ? keyText(q.focus) : "";
      if (f && usedF[f]) return false;
      if (f) usedF[f] = 1;
      out.push(q); return true;
    }
    var ar = fresh(pool.filter(function (q) { return q.type === "arrange"; }));
    ar.sort(function (a, b) { return (b.fix || 0) - (a.fix || 0); });
    var mcAll = fresh(pool.filter(function (q) { return q.type === "mc"; })), G = {};
    mcAll.forEach(function (q) { var a = areaOf(q.kind); (G[a] = G[a] || []).push(q); });
    var k = 0;
    for (var i = 0; i < ar.length && k < nArr; i++) if (take(ar[i])) k++;
    MIX.forEach(function (m) { var l = G[m[0]] || [], n = 0; for (var j = 0; j < l.length && n < m[1]; j++) if (take(l[j])) n++; });
    for (var j2 = 0; j2 < mcAll.length && out.length < QUIZ_TOTAL; j2++) take(mcAll[j2]);
    for (var j3 = 0; j3 < ar.length && out.length < QUIZ_TOTAL && k < MAX_ARRANGE; j3++) if (take(ar[j3])) k++;
    // 그래도 모자라면 같은 포인트 문제라도 채움
    if (out.length < QUIZ_TOTAL) { usedF = {}; out.forEach(function (q) { if (q.focus) usedF[keyText(q.focus)] = 1; });
      mcAll.concat(ar).forEach(function (q) { if (out.length < QUIZ_TOTAL && out.indexOf(q) < 0 && (q.type === "mc" || k < MAX_ARRANGE)) { if (q.type !== "mc") k++; out.push(q); } }); }
    // 보기 순서 섞기(원본은 건드리지 않음), 객관식을 앞·배열을 뒤로
    var mc = [], arr2 = [];
    out.forEach(function (q) {
      var c = {}; for (var p in q) if (Object.prototype.hasOwnProperty.call(q, p)) c[p] = q[p];
      if (c.type === "mc") { var order = shuffle(c.opts.map(function (_, i) { return i; })), right = c.opts[c.ans]; c.opts = order.map(function (i) { return q.opts[i]; }); c.ans = c.opts.indexOf(right); mc.push(c); }
      else arr2.push(c);
    });
    return mc.concat(arr2);
  }

  // ================================================================
  // 2. 시청 기록
  // ================================================================
  var lastSlide = Date.now();
  var S = { seen: {}, total: 0, active: 0, away: 0, maxRate: 1, started: Date.now(), last: -1, owner: "" };
  (function restore() {
    var p = jGet(LS_PROG);
    if (p && Date.now() - (p.t || 0) < PROG_FRESH_MS) {
      S.seen = p.seen || {}; S.total = p.total || 0; S.active = p.active || 0; S.away = p.away || 0; S.maxRate = p.maxRate || 1; S.owner = p.owner || "";
    }
  })();
  function save() { jSet(LS_PROG, { seen: S.seen, total: S.total, active: S.active, away: S.away, maxRate: S.maxRate, owner: S.owner, t: Date.now() }); }
  // 다른 학생의 시청 기록이 이어지지 않도록 처음부터 다시 기록
  function resetProgress() {
    S.seen = {}; S.active = 0; S.away = 0; S.maxRate = 1; S.last = -1; S.owner = ""; lastSlide = Date.now();
    try { localStorage.removeItem(LS_PROG); localStorage.removeItem(LS_PROG + ":done"); } catch (e) {}
  }
  function coverage() {
    if (!S.total) return null;
    var n = 0; for (var k in S.seen) if (S.seen[k] && +k <= S.total) n++;
    return Math.min(1, n / S.total);
  }

  // 오디오 재생 여부 (강의 플레이어는 화면에 없는 Audio 객체를 씀)
  var playingMedia = [];
  var origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    var el = this;
    if (!el.__cmTracked) {
      el.__cmTracked = true;
      var off = function () { playingMedia = playingMedia.filter(function (x) { return x !== el; }); };
      el.addEventListener("pause", off); el.addEventListener("ended", off); el.addEventListener("emptied", off);
      el.addEventListener("ratechange", function () { if (el.playbackRate > S.maxRate) S.maxRate = el.playbackRate; });
    }
    if (playingMedia.indexOf(el) < 0) playingMedia.push(el);
    if (el.playbackRate > S.maxRate) S.maxRate = el.playbackRate;
    return origPlay.apply(this, arguments);
  };
  function mediaPlaying() { return playingMedia.some(function (m) { return !m.paused && !m.ended; }); }

  var lastAct = Date.now();
  lastSlide = Date.now();
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (ev) {
    document.addEventListener(ev, function () { lastAct = Date.now(); }, { passive: true, capture: true });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden" && (mediaPlaying() || Date.now() - lastAct < 15000)) { S.away++; save(); }
  });

  function readCounter() {
    var el = document.querySelector(".lp-cnt, .gl-cnt, .cnt, #cnt");
    if (!el) return null;
    var m = (el.textContent || "").match(/(\d+)\s*\/\s*(\d+)/);
    return m ? { i: +m[1], n: +m[2] } : null;
  }
  function readRate() {
    var r = document.querySelector(".lp-rate, #rate, select.rate");
    var v = r ? parseFloat(r.value) : NaN;
    if (isFinite(v) && v > S.maxRate && mediaPlaying()) S.maxRate = v;
  }

  var tickN = 0;
  function tick() {
    var c = readCounter();
    if (c) {
      if (c.n !== S.total) S.total = c.n;
      if (c.i !== S.last) {
        // 휙휙 넘기지 않고 3초 이상 머문 슬라이드만 '본 것'으로 기록
        if (S.last > 0 && Date.now() - lastSlide >= 3000) S.seen[S.last] = 1;
        S.last = c.i; lastSlide = Date.now();
      }
      if (!S.seen[c.i] && Date.now() - lastSlide >= 3000) {
        S.seen[c.i] = 1;
        if (c.i === c.n) nudge();
      }
    }
    readRate();
    if (document.visibilityState === "visible" && (mediaPlaying() || Date.now() - lastAct < 45000 || Date.now() - lastSlide < 45000)) S.active++;
    if (++tickN % 5 === 0) save();
    paintFab();
  }

  // ================================================================
  // 3. 화면 (Shadow DOM)
  // ================================================================
  var host = document.createElement("div");
  host.id = "cm-learn-host";
  host.style.cssText = "position:fixed;z-index:2147482999;left:0;bottom:0;width:0;height:0;";
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

  var CSS =
    ":host{all:initial}" +
    "*{box-sizing:border-box;font-family:'Pretendard','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif}" +
    ".fab{position:fixed;left:16px;bottom:96px;height:46px;padding:0 16px 0 12px;border:0;border-radius:999px;background:#fff;color:#0A5F61;font-size:15px;font-weight:700;display:flex;align-items:center;gap:8px;box-shadow:0 6px 20px rgba(10,60,62,.22),0 0 0 2px #0E8A8C inset;cursor:pointer;transition:transform .15s}" +
    ".fab:hover{transform:translateY(-2px)}.fab.hide{display:none}" +
    ".fab .ring{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:10px;font-weight:800;color:#0A5F61}" +
    ".fab.done{background:#0E8A8C;color:#fff}.fab.done .ring{color:#fff}" +
    ".tip{position:fixed;left:16px;bottom:152px;max-width:260px;background:#1B2733;color:#fff;font-size:13.5px;line-height:1.5;padding:10px 14px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);animation:up .3s ease;cursor:pointer}" +
    ".tip:after{content:'';position:absolute;left:26px;bottom:-6px;width:12px;height:12px;background:#1B2733;transform:rotate(45deg)}" +
    "@keyframes up{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
    ".dim{position:fixed;inset:0;background:rgba(15,30,40,.45);display:none;align-items:center;justify-content:center;padding:16px}" +
    ".dim.on{display:flex}" +
    ".pn{width:min(560px,100%);max-height:min(88vh,860px);background:#fff;border-radius:18px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);color:#1B2733}" +
    ".hd{padding:14px 16px;background:#0E8A8C;color:#fff;display:flex;align-items:center;gap:10px}" +
    ".hd b{font-size:16px}.hd small{display:block;font-size:12px;opacity:.85;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".x{margin-left:auto;background:rgba(255,255,255,.15);border:0;color:#fff;width:32px;height:32px;border-radius:10px;font-size:16px;cursor:pointer;flex:none}" +
    ".bd{overflow:auto;padding:16px;display:flex;flex-direction:column;gap:14px;background:#F6FAFA}" +
    ".card{background:#fff;border:1px solid #E1ECEC;border-radius:14px;padding:14px}" +
    ".card h4{margin:0 0 10px;font-size:14px;color:#0A5F61;display:flex;align-items:center;gap:6px}" +
    ".stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}" +
    ".st{background:#F3FAFA;border-radius:10px;padding:8px 10px}.st span{display:block;font-size:11.5px;color:#5F6E7C}.st b{font-size:18px;color:#1B2733}" +
    ".bar{height:8px;border-radius:99px;background:#E6EFEF;overflow:hidden;margin-top:10px}.bar i{display:block;height:100%;background:#0E8A8C;border-radius:99px}" +
    ".warn{margin-top:10px;font-size:13px;color:#9A5B00;background:#FFF5E3;border-radius:10px;padding:8px 10px;line-height:1.5}" +
    ".me{display:flex;align-items:center;gap:8px;font-size:14px}.me a{margin-left:auto;font-size:12.5px;color:#0E8A8C;cursor:pointer;text-decoration:underline}" +
    "label{display:block;font-size:13px;color:#5F6E7C;margin:0 0 6px}" +
    "input[type=text],input[type=password],select,textarea{width:100%;border:1px solid #CFE5E4;border-radius:10px;padding:10px 12px;font-size:15px;color:#1B2733;background:#fff;outline:none}" +
    "input:focus,select:focus,textarea:focus{border-color:#0E8A8C;box-shadow:0 0 0 3px #DDF2F1}" +
    "textarea{resize:vertical;min-height:64px;line-height:1.5}" +
    ".row{display:flex;gap:8px}.row>*{flex:1}" +
    ".q{padding:12px 0;border-top:1px dashed #DCE7E7}.q:first-of-type{border-top:0;padding-top:0}" +
    ".qn{font-size:12px;color:#0E8A8C;font-weight:700;margin-bottom:4px}.qt{font-size:15px;font-weight:600;line-height:1.5}" +
    ".qs{margin:6px 0 8px;padding:8px 10px;background:#F3F6F8;border-radius:8px;font-size:15px;line-height:1.55;white-space:pre-wrap}" +
    ".opts{display:flex;flex-direction:column;gap:6px;margin-top:8px}" +
    ".opt{text-align:left;border:1px solid #D6E4E4;background:#fff;border-radius:10px;padding:9px 12px;font-size:14.5px;cursor:pointer;color:#1B2733;line-height:1.45}" +
    ".opt:hover{background:#F0F8F8}.opt.on{border-color:#0E8A8C;background:#DDF2F1;font-weight:600}" +
    ".opt.ok{border-color:#2E9E5B;background:#E5F6EC}.opt.ng{border-color:#D9534F;background:#FBE9E8}" +
    ".tl3{display:inline-flex;gap:8px;background:#2B3440;border-radius:999px;padding:7px 12px;margin-bottom:6px}.tlb{width:22px;height:22px;border-radius:50%;opacity:.22;display:block}.tlb.on{opacity:1;box-shadow:0 0 12px 2px currentColor}" +
    ".tl-g{background:#22B573;color:#22B573}.tl-y{background:#F5B700;color:#F5B700}.tl-r{background:#E5484D;color:#E5484D}" +
    ".tlar{display:flex;flex-wrap:wrap;gap:6px 12px;justify-content:center;margin:6px 0 2px}.tla{font-size:13.5px;font-weight:600;color:#3D4B57;display:inline-flex;align-items:center;gap:5px}.tld{width:11px;height:11px;border-radius:50%;display:inline-block}" +
    ".res{margin-top:8px;font-size:13.5px;line-height:1.5;padding:8px 10px;border-radius:8px}.res.ok{background:#E5F6EC;color:#1F6E40}.res.ng{background:#FBE9E8;color:#9B2C28}" +
    ".arr-ans{min-height:48px;margin-top:8px;padding:8px;border:2px dashed #BFD9D8;border-radius:10px;background:#F9FDFD;display:flex;flex-wrap:wrap;gap:6px;align-items:center}.arr-ph{color:#8FA3A8;font-size:13.5px}" +
    ".arr-pool{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}" +
    ".chip{border:1px solid #BFD9D8;background:#fff;border-radius:10px;padding:10px 13px;min-height:44px;font-size:16px;color:#1B2733;cursor:pointer;touch-action:manipulation}.chip.in{background:#DDF2F1;border-color:#0E8A8C;font-weight:600}.chip.used{opacity:.25;pointer-events:none}" +
    ".arr-bar{display:flex;gap:8px;margin-top:8px}.arr-bar button{border:0;background:#EEF4F4;border-radius:8px;padding:8px 12px;font-size:13px;color:#4A5B66;cursor:pointer}" +
    ".pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}.pk{border:1px solid #BFD9D8;background:#fff;border-radius:12px;padding:14px 8px;font-size:16px;font-weight:600;color:#1B2733;cursor:pointer;min-height:52px;touch-action:manipulation}.pk:active{background:#DDF2F1;border-color:#0E8A8C}" +
    ".go.sub{background:#EAF3F3;color:#0A5F61}" +
    ".rate{display:flex;gap:6px}.rate button{flex:1;border:1px solid #D6E4E4;background:#fff;border-radius:10px;padding:8px 2px;font-size:12px;cursor:pointer;color:#1B2733;line-height:1.3}" +
    ".rate button b{display:block;font-size:18px}.rate button.on{border-color:#0E8A8C;background:#DDF2F1}" +
    ".ft{padding:12px 16px;border-top:1px solid #E6ECEF;background:#fff;display:flex;gap:8px;align-items:center}" +
    ".go{height:46px;flex:1;border:0;border-radius:12px;background:#0E8A8C;color:#fff;font-size:16px;font-weight:700;cursor:pointer}" +
    "a.go.nxt{display:flex;align-items:center;justify-content:center;text-decoration:none}.go.sub2{background:#E6EFEF;color:#0A5F61;flex:0 0 96px}" +
    ".tip.done2{background:#1E7A45;color:#fff}.tip.done2 a.nx{display:inline-block;margin-left:6px;padding:3px 10px;border-radius:8px;background:#fff;color:#1E7A45;font-weight:800;text-decoration:none}" +
    ".go:disabled{background:#B9CDD0;cursor:default}" +
    ".err{color:#C0392B;font-size:13px;flex:1}" +
    ".big{text-align:center;padding:6px 0 2px}.big .v{font-size:40px;font-weight:800;color:#0A5F61}.big .t{font-size:17px;font-weight:700;margin-top:4px}" +
    ".ai{background:#F1F0FF;border-color:#DEDAFB}.ai h4{color:#5146C7}" +
    ".hint{font-size:12.5px;color:#7A8896;margin-top:6px}" +
    ".spin{display:inline-block;width:14px;height:14px;border:2px solid #CFE5E4;border-top-color:#0E8A8C;border-radius:50%;animation:sp .8s linear infinite;vertical-align:-2px;margin-right:6px}" +
    "@keyframes sp{to{transform:rotate(360deg)}}" +
    "@media (max-width:680px){.fab{left:12px;bottom:92px;height:42px;font-size:14px}.tip{left:12px;bottom:142px}" +
    ".dim{padding:0;align-items:flex-end}.pn{width:100%;max-height:92vh;max-height:92dvh;border-radius:16px 16px 0 0}}" +
    "@media print{.fab,.dim,.tip{display:none!important}}";

  root.innerHTML =
    "<style>" + CSS + "</style>" +
    '<button class="fab" type="button" aria-label="학습 완료 인증"><span class="ring"></span><span class="lbl">학습 인증</span></button>' +
    '<div class="dim"><section class="pn" role="dialog" aria-label="학습 완료 인증">' +
    '<div class="hd"><div style="min-width:0"><b>학습 완료 인증</b><small class="sub"></small></div><button class="x" type="button" aria-label="닫기">✕</button></div>' +
    '<div class="bd"></div>' +
    '<div class="ft"></div>' +
    "</section></div>";

  var $ = function (s) { return root.querySelector(s); };
  var fab = $(".fab"), dim = $(".dim"), bd = $(".bd"), ft = $(".ft");
  // 강의 페이지의 단축키(스페이스·화살표)가 입력을 가로채지 않게
  ["keydown", "keyup", "keypress"].forEach(function (ev) { dim.addEventListener(ev, function (e) { e.stopPropagation(); if (e.key === "Escape") close(); }); });
  dim.addEventListener("click", function (e) { if (e.target === dim) close(); });
  $(".x").onclick = close;
  fab.onclick = open;

  var submitted = null, showingResult = false;
  // 이 강의에서 학생별 마지막 제출 (로그아웃해도 남겨서, 같은 학생이 모르고 또 제출하지 않게 알려 줘요)
  function histGet() { var h = jGet(LS_PROG + ":hist") || {}, now = Date.now(), out = {}; for (var k in h) if (h[k] && now - h[k].at < 7 * 864e5) out[k] = h[k]; return out; }
  function histSet(sid, v) { var h = histGet(); h[sid] = v; jSet(LS_PROG + ":hist", h); }
  // 다음 강의: 같은 폴더에서 이름 순서로 바로 다음 강의 (/lecture-times.json)
  var NEXT = null;
  (function findNext() {
    if (BASE) return;
    try {
      var cur = decodeURIComponent(location.pathname).replace(/^\/+/, ""), dir = cur.replace(/[^/]*$/, "");
      fetch("/lecture-times.json", { cache: "default" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        var L = Object.keys((j && j.t) || {}).filter(function (k) { return k.indexOf(dir) === 0 && k.slice(dir.length).indexOf("/") < 0; })
          .sort(function (a, b) { return a.localeCompare(b, "ko", { numeric: true }); });
        var i = L.indexOf(cur); if (i >= 0 && i < L.length - 1) NEXT = "/" + L[i + 1].split("/").map(encodeURIComponent).join("/");
      }).catch(function () {});
    } catch (e) {}
  })();
  function doneBanner(name, verdict) { // 결과 창을 닫은 뒤에도 잠깐 보이는 안내 + 다음 강의
    var b = document.createElement("div"); b.className = "tip done2";
    b.innerHTML = "✅ <b>" + esc(name || "") + "</b> 학습 인증 완료! " + (NEXT ? '<a class="nx" href="' + NEXT + '">다음 강의 ▶</a> ' : "") + '<a class="nx" href="/과제/">📋 과제 목록</a>';
    root.appendChild(b); setTimeout(function () { if (b.parentNode) b.remove(); }, 20000);
  }
  function refreshDone() { var d = jGet(LS_PROG + ":done"), c = sess(); submitted = d && c && d.sid === c.sid ? d : null; }
  refreshDone();
  function paintFab() {
    var c = coverage(), pct = c == null ? null : Math.round(c * 100);
    var ring = fab.querySelector(".ring");
    if (submitted) {
      fab.classList.add("done"); ring.textContent = "✓"; ring.style.background = "rgba(255,255,255,.2)";
      fab.querySelector(".lbl").textContent = "인증 완료";
      return;
    }
    fab.classList.remove("done"); fab.querySelector(".lbl").textContent = "학습 인증";
    var p = pct == null ? 0 : pct;
    ring.textContent = pct == null || pct >= 100 ? "✓" : pct + "%";
    ring.style.background = "conic-gradient(#0E8A8C " + p * 3.6 + "deg, #DDF2F1 0)";
    ring.style.color = "#0A5F61";
    ring.style.boxShadow = "inset 0 0 0 4px #fff";
  }

  var tipEl = null, nudged = false;
  function nudge() {
    if (nudged || submitted || dim.classList.contains("on")) return;
    nudged = true;
    tipEl = document.createElement("div");
    tipEl.className = "tip";
    tipEl.textContent = "강의 끝! 🎉 확인 문제 풀고 '학습 인증'으로 마무리해요.";
    tipEl.onclick = function () { tipEl.remove(); open(); };
    root.appendChild(tipEl);
    setTimeout(function () { if (tipEl) tipEl.remove(); }, 12000);
  }

  // ---------- 서버 상태 ----------
  var server = null;
  function loadServer() {
    if (server) return Promise.resolve(server);
    return fetch(API, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) { server = j || {}; return server; })
      .catch(function () { server = { ok: false }; return server; });
  }

  // ---------- 문제 준비 ----------
  var QUIZ = null, answers = {};
  function prepareQuiz() {
    if (QUIZ) return Promise.resolve(QUIZ);
    readLecture();
    var bank = readBank();
    var pool = dedupe(bank.concat(LECTURE_Q.map(function (q) { return withId(q, "l:"); })).filter(function (q) { return !leaks(q) && !badMC(q); }));
    var seen = seenGet(), nArr = bank.length ? ARR_PICK : MAX_ARRANGE;
    function done(p) { QUIZ = pickQuiz(p, seen, nArr); seenAdd(QUIZ); return QUIZ; }
    // 은행·강의 속 문제만으로 넉넉하면 그대로 (문항 수의 1.5배 이상이면 학생마다 다른 조합이 나옴)
    if (pool.length >= Math.ceil(QUIZ_TOTAL * 1.5) || (pool.length >= QUIZ_TOTAL && bank.length)) return Promise.resolve(done(pool));
    // 모자라면 AI가 객관식을 넉넉히 만들어 두고(같은 강의는 한 번만), 학생마다 그중에서 골라 냄
    return loadServer().then(function (sv) {
      if (!sv.ai) return done(pool);
      var want = Math.min(AI_POOL, Math.max(QUIZ_TOTAL - pool.length, 0) * 2 + 4);
      var cached = jGet(LS_PROG + ":aiq20");
      var get = cached && cached.items && cached.items.length >= Math.min(want, QUIZ_TOTAL - pool.length) ? Promise.resolve(cached) :
        fetch(API, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "quiz", n: want, code: lsGet(LS_CODE), ctx: { title: pageInfo().title, text: LECTURE_TEXT } }) })
          .then(function (r) { return r.ok ? r.json() : { items: [] }; })
          .then(function (j) { if (j.items && j.items.length) jSet(LS_PROG + ":aiq20", j); return j; })
          .catch(function () { return { items: [] }; });
      return get.then(function (j) {
        var add = (j.items || []).filter(function (x) { return x && Array.isArray(x.opts) && x.opts.length >= 2 && x.ans >= 0 && x.ans < x.opts.length; }).map(function (x) {
          var opts = x.opts.map(clean);
          return withId({ type: "mc", src: "ai", kind: x.kind ? clean(x.kind) : "내용 · 확인 문제", q: clean(x.q), sub: "", opts: opts, ans: +x.ans, answer: opts[+x.ans], exp: clean(x.exp || "") }, "a:");
        }).filter(function (q) { return !leaks(q) && !badMC(q); });
        return done(dedupe(pool.concat(add)));
      });
    });
  }
  // AI 조교(chat-widget.js)가 지금 푸는 문제의 답을 알려 주지 않도록 잠금 목록으로 넘김
  window.__cmLC = {
    locked: function () {
      if (!QUIZ || showingResult) return [];
      return QUIZ.map(function (q) {
        return q.type === "mc" ? { t: "mcq", q: q.q, ref: q.sub || "", opts: q.opts, ans: [q.ans + 1] } : { t: "order", q: q.q, ko: q.sub || "", chunks: q.words || [] };
      });
    }
  };

  function isPassage() { return pageInfo().area === "독해"; }
  function pageInfo() {
    var segs = PATH.split("/").filter(Boolean).map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    var area = segs[0] || "기타";
    // 1topmaker(고등) 사이트의 폴더 이름도 같은 영역으로 묶음
    var ALIAS = { "고등교과서": "교과서", "모의고사": "독해", "EBS자료": "독해", "고등부교재": "독해" };
    if (ALIAS[area]) area = ALIAS[area];
    if (["문법", "독해", "구문", "교과서"].indexOf(area) < 0) area = "기타";
    var title = (document.title || "").replace(/\s*[—-]\s*(AI ?강의|청명 classcare|청명학원 문화본원|일등급샘 고등영어 아카이브).*$/, "").trim();
    var t2 = title.split(/\s+—\s+/);
    if (t2.length === 2) title = t2[1] + " · " + t2[0];
    return { area: area, book: segs.slice(1, -1).join(" › "), title: title || segs[segs.length - 1] || "강의", url: location.href.split("#")[0] };
  }
  var bookName = null;
  function loadBookName() {
    if (bookName !== null) return Promise.resolve(bookName);
    var info = pageInfo();
    bookName = info.book;
    if (info.area === "교과서") return Promise.resolve(bookName); // 교과서는 경로(학년›출판사›과)가 더 알아보기 쉬움
    return fetch("./index.html", { cache: "force-cache" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (h) {
      var m = h.match(/<title>([^<]+)<\/title>/i);
      if (m) { var t = m[1].replace(/\s*[-—|]\s*(청명 classcare|청명학원 문화본원|일등급샘 고등영어 아카이브).*$/, "").trim(); if (t) bookName = t; }
      return bookName;
    }).catch(function () { return bookName; });
  }

  // ---------- 패널 열기 ----------
  function open() {
    if (tipEl) { tipEl.remove(); tipEl = null; }
    dim.classList.add("on"); fab.classList.add("hide");
    host.style.zIndex = "2147483001"; // 열려 있는 동안은 '질문하기' 버튼보다 위에
    $(".sub").textContent = pageInfo().title;
    if (Date.now() - lastAct > IDLE_MS) clearSess();
    if (!sess()) return renderLogin();
    renderMain();
  }
  function close() {
    dim.classList.remove("on"); fab.classList.remove("hide"); host.style.zIndex = "2147482999";
    if (showingResult) { var dn = submitted; QUIZ = null; logout(true); if (dn) doneBanner(dn.name, dn.verdict); } // 제출을 마치고 닫으면 이 학생의 정보·시청 기록을 지움
    else { QUIZ = null; answers = {}; } // 풀다가 닫으면(강의 화면을 다시 보러 가면) 다음에 열 때 새 문제로 바뀜
  }
  // 손대지 않고 오래 두면 자동 로그아웃 (공용 태블릿 보호)
  setInterval(function () {
    if (!sess() || Date.now() - lastAct < IDLE_MS) return;
    if (dim.classList.contains("on")) { var wasResult = showingResult; close(); if (!wasResult) logout(false); }
    else logout(false);
  }, 20000);

  // ---------- 로그인: 반 → 이름(명단에서 터치) → 본인번호 ----------
  function post(body) {
    body.code = lsGet(LS_CODE);
    return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._s = r.status; return j; }); })
      .catch(function () { return { _s: 0, msg: "인터넷 연결을 확인해 주세요." }; });
  }
  function logout(clearProgress) {
    clearSess(); showingResult = false;
    if (clearProgress) resetProgress();
    refreshDone(); paintFab();
  }
  function renderLogin(note) {
    var L = { cls: "", stu: null };
    ft.innerHTML = '<span class="err"></span>';
    function head(t) { return '<div class="card"><h4>👋 ' + t + "</h4>"; }
    function stepCls() {
      bd.innerHTML = head("먼저, 내 반을 골라요") + '<div class="hint"><span class="spin"></span>불러오는 중…</div></div>';
      if (note) showErr(note);
      post({ action: "classes" }).then(function (j) {
        if (!j.ok) { bd.innerHTML = head("반을 불러오지 못했어요") + '<div class="hint">' + esc(j.msg || "잠시 뒤 다시 해 주세요.") + '</div><button class="go" type="button" style="margin-top:10px;width:100%">다시 시도</button></div>'; bd.querySelector(".go").onclick = stepCls; return; }
        var list = (j.classes || []).filter(function (c) { return c !== "기타"; });
        bd.innerHTML = head("먼저, 내 반을 골라요") + '<div class="pick">' + list.map(function (c, i) { return '<button type="button" class="pk" data-i="' + i + '">' + esc(c) + "</button>"; }).join("") + "</div></div>";
        Array.prototype.forEach.call(bd.querySelectorAll(".pk"), function (b) { b.onclick = function () { L.cls = list[+b.getAttribute("data-i")]; stepName(); }; });
      });
    }
    function stepName() {
      bd.innerHTML = head(esc(L.cls) + " · 내 이름을 눌러요") + '<div class="hint"><span class="spin"></span>불러오는 중…</div></div>';
      showErr("");
      post({ action: "roster", cls: L.cls }).then(function (j) {
        if (!j.ok) { bd.innerHTML = head("명단을 불러오지 못했어요") + '<div class="hint">' + esc(j.msg || "") + '</div></div>'; return backBtn(stepCls); }
        var st = j.students || [];
        if (!st.length) { bd.innerHTML = head("이 반 명단이 비어 있어요") + '<div class="hint">선생님께 이름을 등록해 달라고 말씀드려 주세요.</div></div>'; return backBtn(stepCls); }
        bd.innerHTML = head(esc(L.cls) + " · 내 이름을 눌러요") + (st.length > 14 ? '<input type="text" class="flt" placeholder="이름 찾기" style="margin-bottom:10px">' : "") +
          '<div class="pick names">' + st.map(function (x, i) { return '<button type="button" class="pk" data-i="' + i + '">' + esc(x.name) + "</button>"; }).join("") + "</div></div>";
        Array.prototype.forEach.call(bd.querySelectorAll(".pk"), function (b) { b.onclick = function () { L.stu = st[+b.getAttribute("data-i")]; stepPin(); }; });
        var f = bd.querySelector(".flt");
        if (f) f.oninput = function () { var v = f.value.trim(); Array.prototype.forEach.call(bd.querySelectorAll(".pk"), function (b) { b.style.display = !v || b.textContent.indexOf(v) >= 0 ? "" : "none"; }); };
        backBtn(stepCls);
      });
    }
    function backBtn(fn) { ft.innerHTML = '<span class="err"></span><button class="go sub" type="button" style="flex:0 0 120px">← 뒤로</button>'; ft.querySelector(".go").onclick = fn; }
    function stepPin() {
      var first = !L.stu.hasPin;
      bd.innerHTML = head(esc(L.stu.name) + (first ? " 학생, 처음이에요!" : " 학생이 맞나요?")) +
        (first ? '<div class="hint" style="margin:0 0 10px">나만 아는 <b>숫자 4자리</b>를 정해요. 다음부터 이 번호로 내 기록을 지켜요. (생일·전화번호처럼 친구가 아는 번호는 피해요)</div>' : '<div class="hint" style="margin:0 0 10px">내가 정한 숫자 4자리 번호를 넣어요.</div>') +
        '<input type="password" class="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="숫자 4자리" style="text-align:center;font-size:22px;letter-spacing:8px">' +
        (first ? '<input type="password" class="pin2" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="한 번 더" style="text-align:center;font-size:22px;letter-spacing:8px;margin-top:8px">' : "") +
        '<div class="hint">번호를 잊으면 선생님께 말씀드리면 다시 정할 수 있어요.</div></div>';
      ft.innerHTML = '<span class="err"></span><button class="go sub" type="button" style="flex:0 0 100px">← 뒤로</button><button class="go ok" type="button" style="flex:1">' + (first ? "번호 정하고 시작" : "시작하기") + "</button>";
      var pin = bd.querySelector(".pin"), pin2 = bd.querySelector(".pin2"), go = ft.querySelector(".go.ok");
      Array.prototype.forEach.call(bd.querySelectorAll("input"), function (el) { el.oninput = function () { el.value = el.value.replace(/\D/g, "").slice(0, 4); }; });
      ft.querySelector(".go.sub").onclick = stepName;
      function doLogin() {
        showErr("");
        if (!/^\d{4}$/.test(pin.value)) return showErr("숫자 4자리를 넣어 주세요.");
        if (first && pin.value !== pin2.value) return showErr("두 번호가 달라요. 다시 확인해 주세요.");
        go.disabled = true; go.innerHTML = '<span class="spin"></span>확인 중…';
        post({ action: "login", id: L.stu.id, pin: pin.value, setPin: first }).then(function (j) {
          go.disabled = false; go.textContent = first ? "번호 정하고 시작" : "시작하기";
          if (!j.ok) { if (j.needSet) { L.stu.hasPin = false; return stepPin(); } pin.value = ""; if (pin2) pin2.value = ""; return showErr(j.msg || "로그인하지 못했어요."); }
          var prev = S.owner, sid = j.token && readSid(j.token);
          if (prev && sid && prev !== sid) resetProgress(); // 앞 학생의 시청 기록은 이어받지 않음
          S.owner = sid || S.owner; save();
          setSess({ token: j.token, name: j.name, cls: j.cls, sid: sid });
          QUIZ = null; answers = {};
          refreshDone(); paintFab(); renderMain();
        });
      }
      go.onclick = doLogin;
      [pin, pin2].forEach(function (el) { if (el) el.onkeydown = function (e) { if (e.key === "Enter") doLogin(); }; });
      setTimeout(function () { pin.focus(); }, 50);
    }
    stepCls();
  }
  function readSid(tok) { try { return JSON.parse(atob(String(tok).split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).sid || ""; } catch (e) { return ""; } }
  function showErr(t) { var e = ft.querySelector(".err"); if (e) e.textContent = t; }

  function statsHtml() {
    var c = coverage(), mins = Math.round(S.active / 60);
    var cov = c == null ? "—" : Math.round(c * 100) + "%";
    var seen = 0; for (var k in S.seen) if (S.seen[k] && +k <= S.total) seen++;
    var h = '<div class="card"><h4>📊 나의 시청 기록</h4><div class="stats">' +
      '<div class="st"><span>시청률</span><b>' + cov + "</b></div>" +
      '<div class="st"><span>집중 시간</span><b>' + mins + "분</b></div>" +
      '<div class="st"><span>자리비움</span><b>' + S.away + "회</b></div></div>";
    if (c != null) h += '<div class="bar"><i style="width:' + Math.round(c * 100) + '%"></i></div><div class="hint">' + seen + " / " + S.total + " 슬라이드를 봤어요.</div>";
    if (c != null && c < PASS_COVERAGE) h += '<div class="warn">아직 강의를 ' + Math.round(PASS_COVERAGE * 100) + "% 이상 보지 않았어요. 지금 제출해도 되지만, 시청률이 선생님께 그대로 전달돼요. 끝까지 보고 제출하는 걸 추천해요!</div>";
    return h + "</div>";
  }

  function renderMain() {
    var me = sess();
    if (!me) return renderLogin();
    var hs = histGet()[me.sid], hd = hs ? new Date(hs.at + 9 * 3600e3).toISOString() : "";
    bd.innerHTML = '<div class="card me">🙋 <b>' + esc(me.name) + "</b> · " + esc(me.cls) + '<a class="chg">내가 아니에요</a></div>' +
      (hs ? '<div class="card" style="background:#E9F8EF;border:1.5px solid #9AD9B1"><b>✅ 이 강의는 이미 인증했어요</b> (' + hd.slice(5, 10).replace("-", "/") + " " + hd.slice(11, 16) + " · " + esc(String(hs.verdict || "").replace(/^[^가-힣]+/, "")) + ')<div class="hint" style="margin-top:4px">다시 제출할 필요 없어요. 다시 제출하면 <b>지금 시청 기록으로 새로 기록</b>돼서, 강의를 안 보고 내면 「재수강 권장」이 될 수 있어요.</div>' +
        '<div style="display:flex;gap:8px;margin-top:8px">' + (NEXT ? '<a class="go nxt" style="height:40px;font-size:15px" href="' + NEXT + '">다음 강의 ▶</a>' : "") + '<a class="go nxt" style="height:40px;font-size:15px;background:#5F6E7C" href="/과제/">📋 과제 목록</a></div></div>' : "") +
      statsHtml() +
      '<div class="card qbox"><h4>📝 확인 문제</h4><div class="hint"><span class="spin"></span>문제를 준비하고 있어요…</div></div>' +
      (!isPassage() ? "" : '<div class="card"><h4>✍️ ' + (isPassage() ? "본문의 내용을 한 줄로 요약" : "오늘 배운 내용 한 줄 요약") + ' <small style="color:#C0392B;font-weight:400">(필수)</small></h4>' +
      '<textarea class="sum" maxlength="400" placeholder="' + (isPassage() ? "예: 본문의 중심 내용을 우리말로 한 문장으로 적어요." : "예: 주어가 I면 am, he/she/it이면 is, 여럿이면 are를 쓴다.") + '"></textarea>' +
      '<div class="hint">' + (isPassage() ? "글쓴이가 말하고 싶은 핵심을 한 문장으로 적어 보세요. 점수에는 포함되지 않고, AI가 읽고 한마디 해 줘요." : "강의를 안 본 친구에게 설명하듯 내 말로 적어 보세요. 점수에는 포함되지 않고, AI가 읽고 한마디 해 줘요.") + "</div></div>") + // 강의(문법 등)는 한 줄 요약 없이 바로 제출

      '<div class="card"><h4>🤔 얼마나 이해했나요?</h4><div class="rate">' +
      [["5", "완벽해요", "😎"], ["4", "거의 이해", "🙂"], ["3", "보통", "😐"], ["2", "헷갈려요", "😕"], ["1", "모르겠어요", "😵"]].map(function (r) {
        return '<button type="button" data-v="' + r[0] + " " + r[1] + '"><b>' + r[2] + "</b>" + r[1] + "</button>";
      }).join("") + "</div></div>" +
      '<div class="card"><h4>💬 선생님께 한마디 / 질문 <small style="color:#7A8896;font-weight:400">(선택)</small></h4>' +
      '<textarea class="msg" maxlength="1000" placeholder="헷갈린 부분, 궁금한 점, 하고 싶은 말을 자유롭게 적어요."></textarea></div>' +
      '<div class="card codecard" style="display:none"><h4>🔑 입장 코드</h4><input type="password" class="code" placeholder="선생님께 받은 입장 코드" autocomplete="off"></div>';
    bd.querySelector(".chg").onclick = function () { logout(true); renderLogin(); };
    var rate = "";
    Array.prototype.forEach.call(bd.querySelectorAll(".rate button"), function (b) {
      b.onclick = function () {
        Array.prototype.forEach.call(bd.querySelectorAll(".rate button"), function (x) { x.classList.remove("on"); });
        b.classList.add("on"); rate = b.getAttribute("data-v");
      };
    });
    ft.innerHTML = '<span class="err"></span><button class="go" type="button" style="flex:0 0 150px">제출하기</button>';
    var go = ft.querySelector(".go");
    go.onclick = function () { submit(rate); };

    loadServer().then(function (sv) {
      if (sv.needCode && !lsGet(LS_CODE)) bd.querySelector(".codecard").style.display = "";
      if (sv.ok && sv.ready === false) showErr("선생님이 아직 기록 장소를 연결하지 않았어요.");
    });
    prepareQuiz().then(renderQuiz, function () { renderQuiz([]); });
  }

  function renderQuiz(qs) {
    var box = bd.querySelector(".qbox");
    if (!box) return;
    answers = {};
    if (!qs.length) {
      box.innerHTML = '<h4>📝 확인 문제</h4><div class="hint">이 강의는 확인 문제가 없어요. 아래 요약을 정성껏 적어 주세요!</div>';
      return;
    }
    var h = '<h4>📝 확인 문제 <small style="color:#7A8896;font-weight:400">' + qs.length + "문항 · 강의에서 배운 그대로 풀어 보세요</small></h4>" +
      '<div class="hint" style="margin:-4px 0 8px">이 창을 닫으면 문제가 새로 바뀌어요. 강의를 다 본 뒤 한 번에 풀어요.</div>';
    qs.forEach(function (q, i) {
      h += '<div class="q" data-i="' + i + '"><div class="qn">Q' + (i + 1) + (q.kind ? " · " + esc(q.kind) : "") + "</div>" +
        '<div class="qt">' + esc(q.q) + "</div>" + (q.sub ? '<div class="qs">' + esc(q.sub) + "</div>" : "");
      if (q.type === "mc") {
        h += '<div class="opts">' + q.opts.map(function (o, k) {
          return '<button type="button" class="opt" data-k="' + k + '">' + "①②③④⑤⑥"[k] + " " + esc(o) + "</button>";
        }).join("") + "</div>";
      } else {
        h += '<div class="hint" style="margin-top:4px">👆 어구를 터치해서 알맞은 순서로 문장을 완성하세요</div><div class="arr-ans" aria-label="내가 만든 문장"></div><div class="arr-pool"></div>' +
          '<div class="arr-bar"><button type="button" class="arr-undo">↩ 마지막 취소</button><button type="button" class="arr-reset">처음부터</button></div>';
      }
      h += "</div>";
    });
    box.innerHTML = h;
    Array.prototype.forEach.call(box.querySelectorAll(".q"), function (qEl) {
      var i = +qEl.getAttribute("data-i");
      Array.prototype.forEach.call(qEl.querySelectorAll(".opt"), function (b) {
        b.onclick = function () {
          Array.prototype.forEach.call(qEl.querySelectorAll(".opt"), function (x) { x.classList.remove("on"); });
          b.classList.add("on"); answers[i] = +b.getAttribute("data-k");
        };
      });
      if (qEl.querySelector(".arr-pool")) initArrange(qEl, i);
    });
  }

  // 어구를 터치해서 순서대로 쌓는 문제
  function initArrange(qEl, i) {
    var q = QUIZ[i], ansBox = qEl.querySelector(".arr-ans"), pool = qEl.querySelector(".arr-pool");
    var chips = shuffle(q.words.map(function (w, k) { return { w: w, id: k }; }));
    if (chips.length > 1 && chips.every(function (c, k) { return c.id === k; })) chips.reverse(); // 처음부터 정답 순서면 뒤집기
    var chosen = [];
    function paint() {
      ansBox.innerHTML = chosen.length ? "" : '<span class="arr-ph">아래 어구를 순서대로 터치하세요</span>';
      chosen.forEach(function (c) {
        var b = document.createElement("button"); b.type = "button"; b.className = "chip in"; b.textContent = c.w;
        b.onclick = function () { chosen.splice(chosen.indexOf(c), 1); paint(); };
        ansBox.appendChild(b);
      });
      pool.innerHTML = "";
      chips.forEach(function (c) {
        var b = document.createElement("button"); b.type = "button"; b.className = "chip" + (chosen.indexOf(c) >= 0 ? " used" : ""); b.textContent = c.w;
        b.onclick = function () { if (chosen.indexOf(c) < 0) { chosen.push(c); paint(); } };
        pool.appendChild(b);
      });
      answers[i] = chosen.length === chips.length ? chosen.map(function (c) { return c.w; }).join(" ") : "";
    }
    qEl.querySelector(".arr-undo").onclick = function () { chosen.pop(); paint(); };
    qEl.querySelector(".arr-reset").onclick = function () { chosen = []; paint(); };
    paint();
  }

  function grade(q, a) {
    if (q.type === "mc") return { given: a == null ? "" : q.opts[a], ok: a === q.ans };
    var given = clean(a);
    if (q.type === "arrange") return { given: given, ok: !!given && normAns(given) === normAns(q.answer) };
    var alts = String(q.answer).split(/\s+\/\s+|\s*\|\s*|\s+또는\s+/).map(normAns);
    return { given: given, ok: !!given && alts.indexOf(normAns(given)) >= 0 };
  }

  var busy = false;
  function submit(rate) {
    if (busy) return;
    var me = sess();
    if (!me) return renderLogin("로그인이 풀렸어요. 다시 이름을 골라 주세요.");
    var sumEl = bd.querySelector(".sum"), sum = sumEl ? clean(sumEl.value) : "", msg = (bd.querySelector(".msg").value || "").trim();
    var qs = QUIZ || [];
    for (var i = 0; i < qs.length; i++) {
      if (answers[i] == null || answers[i] === "") return showErr("Q" + (i + 1) + "번을 아직 안 풀었어요.");
    }
    if (sumEl && sum.length < 10) { bd.querySelector(".sum").focus(); return showErr((isPassage() ? "본문 요약을" : "한줄요약을") + " 10자 이상 적어 주세요."); }
    if (!rate) return showErr("이해도를 골라 주세요.");
    var codeIn = bd.querySelector(".code");
    if (codeIn && codeIn.value.trim()) lsSet(LS_CODE, codeIn.value.trim());

    var items = qs.map(function (q, k) {
      var g = grade(q, answers[k]);
      return { q: q.q + (q.sub ? " | " + clean(q.sub) : ""), given: g.given, answer: q.answer, ok: g.ok, src: q.src, kind: q.kind || "" };
    });
    busy = true;
    var go = ft.querySelector(".go");
    go.disabled = true; go.innerHTML = '<span class="spin"></span>제출 중…';
    showErr("");
    save();
    loadBookName().then(function (book) {
      var info = pageInfo();
      return fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: lsGet(LS_CODE),
          token: me.token,
          page: { title: info.title, area: info.area, book: book || info.book, url: info.url },
          stats: { coverage: coverage(), activeSec: S.active, away: S.away, maxRate: S.maxRate, slidesSeen: Object.keys(S.seen).length, slidesTotal: S.total },
          quiz: { items: items },
          summary: sum, summaryKind: isPassage() ? "passage" : "lecture", understanding: rate, message: msg,
          lectureText: LECTURE_TEXT.slice(0, 5000),
        }),
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; });
    }).then(function (x) {
      busy = false;
      if (x.status === 401 && x.j && x.j.relogin) { clearSess(); return renderLogin("로그인이 풀렸어요. 다시 이름을 골라 주세요."); }
      if (x.status === 401) { lsSet(LS_CODE, ""); var cc = bd.querySelector(".codecard"); if (cc) cc.style.display = ""; }
      if (x.status !== 200 || !x.j.ok) {
        go.disabled = false; go.textContent = "다시 제출";
        return showErr((x.j && x.j.msg) || "제출하지 못했어요. 잠시 뒤 다시 해 주세요.");
      }
      submitted = { at: Date.now(), verdict: x.j.verdict, sid: me.sid, name: me.name };
      jSet(LS_PROG + ":done", submitted);
      histSet(me.sid, { at: Date.now(), verdict: x.j.verdict, cov: coverage() });
      paintFab();
      showingResult = true;
      renderResult(x.j, qs, items);
    }).catch(function () {
      busy = false; go.disabled = false; go.textContent = "다시 제출";
      showErr("인터넷 연결을 확인하고 다시 제출해 주세요.");
    });
  }

  // 신호등 (초록·노랑·빨강) — 판정 기준은 api/report.js 의 verdictOf / lightOfRate
  function bulbs(lt) { return ["빨강", "노랑", "초록"].map(function (c) { return '<i class="tlb tl-' + ({ 초록: "g", 노랑: "y", 빨강: "r" })[c] + (c === lt ? " on" : "") + '"></i>'; }).join(""); }
  function localAreas(qs, items) {
    if (!qs.some(function (q) { return /^\s*(문법|구문)/.test(q.kind || ""); })) return [];
    var m = {}, order = ["문법", "구문", "내용"];
    qs.forEach(function (q, i) { var a = /^\s*문법/.test(q.kind || "") ? "문법" : /^\s*구문/.test(q.kind || "") ? "구문" : "내용"; m[a] = m[a] || { area: a, right: 0, total: 0 }; m[a].total++; if (items[i] && items[i].ok) m[a].right++; });
    return order.filter(function (a) { return m[a]; }).map(function (a) { var e = m[a], r = e.right / e.total; e.light = r >= 0.8 ? "초록" : r < 0.5 ? "빨강" : "노랑"; return e; });
  }
  function renderResult(j, qs, items) {
    var pct = j.total ? Math.round(j.right / j.total * 100) : null;
    var msg = j.verdict && j.verdict.indexOf("통과") >= 0 ? "훌륭해요! 오늘 강의 완벽하게 끝!" :
      j.verdict && j.verdict.indexOf("재수강") >= 0 ? "틀린 부분을 다시 보고, 강의를 한 번 더 들어 보면 좋겠어요." : "잘했어요! 틀린 문제만 다시 확인해 봐요.";
    var lt = j.light || (j.verdict && j.verdict.indexOf("통과") >= 0 ? "초록" : j.verdict && j.verdict.indexOf("재수강") >= 0 ? "빨강" : "노랑");
    var areas = j.areas || localAreas(qs, items);
    var h = '<div class="card big"><div class="tl3">' + bulbs(lt) + '</div><div class="v">' + (pct == null ? "✓" : pct + "점") + '</div><div class="t">' + esc(lt + "불 · " + String(j.verdict || "").replace(/^[^가-힣]+/, "")) + "</div>" +
      (areas.length ? '<div class="tlar">' + areas.map(function (a) { return '<span class="tla"><i class="tld tl-' + ({ 초록: "g", 노랑: "y", 빨강: "r" })[a.light] + '"></i>' + esc(a.area) + " " + a.right + "/" + a.total + "</span>"; }).join("") + "</div>" : "") +
      '<div class="hint">' + esc(msg) + "<br>기록이 선생님과 부모님께 전달되었어요. 📬</div></div>";
    if (j.aiFeedback) h += '<div class="card ai"><h4>🤖 요약 AI 피드백 (참고용) · ' + esc(j.aiGrade) + "</h4><div style=\"font-size:14.5px;line-height:1.6\">" + esc(j.aiFeedback) + "</div></div>";
    if (qs.length) {
      h += '<div class="card"><h4>📝 채점 결과</h4>';
      qs.forEach(function (q, i) {
        var it = items[i];
        h += '<div class="q"><div class="qn">Q' + (i + 1) + "</div><div class=\"qt\">" + esc(q.q) + "</div>" + (q.sub ? '<div class="qs">' + esc(q.sub) + "</div>" : "") +
          '<div class="res ' + (it.ok ? "ok" : "ng") + '">' + (it.ok ? "⭕ 정답!" : "❌ 내 답: " + esc(it.given || "(없음)") + "<br>정답: <b>" + esc(q.answer) + "</b>") +
          (q.exp ? '<div style="margin-top:4px;color:#3D4B57">' + esc(q.exp) + "</div>" : "") + "</div></div>";
      });
      h += "</div>";
    }
    bd.innerHTML = h;
    bd.scrollTop = 0;
    ft.innerHTML = (NEXT ? '<a class="go nxt" href="' + NEXT + '">다음 강의 ▶</a>' : '<a class="go nxt" href="/과제/">📋 과제 목록으로</a>') + '<button class="go sub2" type="button">닫기</button>';
    ft.querySelector(".sub2").onclick = close;
  }

  // ================================================================
  // 4. 시작 — 슬라이드 번호(1 / 9 같은 표시)가 있는 강의 화면에서만 동작
  // ================================================================
  function start() {
    var tries = 0;
    (function wait() {
      if (readCounter() || document.querySelector(".gl-item")) {
        setInterval(tick, 1000);
        window.addEventListener("pagehide", save);
        // 선생님이 노션(또는 시트)을 연결해 둔 경우에만 버튼을 보여 줌
        loadServer().then(function (sv) {
          if (!sv || !sv.ready) return;
          document.body.appendChild(host);
          paintFab();
        });
        return;
      }
      if (++tries < 20) setTimeout(wait, 500); // 준비 중 페이지 등은 버튼을 띄우지 않음
    })();
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
