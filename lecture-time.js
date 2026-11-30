/**
 * lecture-time.js — ⏱ 강의 런닝타임 표시
 * ------------------------------------------------------
 * /lecture-times.json (tools/lecture-times.mjs 가 mp3 길이를 더해서 만든 표)을 읽어서
 *  - 강의 화면: 재생 막대 옆에 「⏱ 23분」 (배속을 바꾸면 그 배속 시간도 함께)
 *  - 목록 화면(index.html): 강의 링크마다 「⏱ 23분」
 * 강의 HTML은 chat-widget.js 가 이 파일을 불러와요. 목록 화면은 아래 한 줄이 있으면 돼요.
 *   <script src="/lecture-time.js" defer></script>
 * ------------------------------------------------------
 */
(function () {
  if (window.__cmLT) return;
  window.__cmLT = true;

  function fmt(sec) {
    sec = Math.abs(sec); if (sec < 60) return "1분 미만";
    var m = Math.round(sec / 60); return m >= 60 ? Math.floor(m / 60) + "시간" + (m % 60 ? " " + (m % 60) + "분" : "") : m + "분";
  }
  function keyOf(href) {
    try { var u = new URL(href, location.href); if (u.origin !== location.origin) return ""; return decodeURIComponent(u.pathname).replace(/^\/+/, ""); } catch (e) { return ""; }
  }
  function css() {
    if (document.getElementById("cm-lt-css")) return;
    var st = document.createElement("style"); st.id = "cm-lt-css";
    st.textContent = ".cm-lt{display:inline-flex;align-items:center;gap:3px;margin-left:6px;padding:2px 8px;border-radius:99px;background:rgba(14,138,140,.1);color:#0B5F60;font-size:12px;font-weight:700;white-space:nowrap;vertical-align:middle;line-height:1.5}" +
      ".cm-lt.est{background:rgba(120,120,120,.12);color:#555}.cm-lt-fix{position:fixed;top:8px;right:8px;z-index:50;box-shadow:0 1px 4px rgba(0,0,0,.15);background:#fff}";
    (document.head || document.documentElement).appendChild(st);
  }
  function pill(sec, extra) {
    var s = document.createElement("span"); s.className = "cm-lt" + (sec < 0 ? " est" : "") + (extra ? " " + extra : "");
    s.textContent = "⏱ " + (sec < 0 ? "약 " : "") + fmt(sec);
    s.title = sec < 0 ? "음성 파일이 없어 자막 길이로 어림한 시간이에요." : "1.0배속으로 처음부터 끝까지 들으면 걸리는 시간 (문장 사이 쉬는 시간 포함)";
    return s;
  }

  // ---------- 강의 화면 ----------
  function onLecture(T) {
    var sec = T[keyOf(location.href)]; if (!sec) return false;
    css();
    var rateSel = document.querySelector(".lp-rate") || Array.prototype.filter.call(document.querySelectorAll("select"), function (s) { return /2(\.0)?x/.test(s.textContent) && /1(\.0)?x/.test(s.textContent); })[0];
    var top = document.querySelector(".lp-top .lp-name") || document.querySelector(".lp-top");
    var p = pill(sec);
    if (top) top.parentNode.insertBefore(p, top.nextSibling);
    else if (rateSel) rateSel.parentNode.insertBefore(p, rateSel);
    else { p.className += " cm-lt-fix"; document.body.appendChild(p); }
    if (rateSel) {
      var upd = function () { var r = parseFloat(rateSel.value) || 1; p.textContent = "⏱ " + (sec < 0 ? "약 " : "") + fmt(sec) + (Math.abs(r - 1) > 0.01 ? " · " + r + "배속 " + fmt(sec / r) : ""); };
      rateSel.addEventListener("change", upd); upd();
    }
    return true;
  }
  // ---------- 목록 화면: 강의 링크마다 ----------
  function mark(T) {
    var n = 0;
    Array.prototype.forEach.call(document.querySelectorAll("a[href]"), function (a) {
      if (a.getAttribute("data-cm-lt")) return;
      var h = a.getAttribute("href"); if (!/\.html?($|[?#])/i.test(h)) return;
      var sec = T[keyOf(a.href)]; a.setAttribute("data-cm-lt", "1"); if (!sec) return;
      css(); a.appendChild(pill(sec)); n++;
    });
    return n;
  }
  function start() {
    fetch("/lecture-times.json", { cache: "default" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var T = j && j.t; if (!T) return;
      window.cmLectureTimes = T;
      if (onLecture(T)) return;
      mark(T);
      // auto-list.js 처럼 나중에 그려지는 목록도
      if (window.MutationObserver) {
        var tm = null, mo = new MutationObserver(function () { clearTimeout(tm); tm = setTimeout(function () { mark(T); }, 200); });
        mo.observe(document.body, { childList: true, subtree: true });
        setTimeout(function () { mo.disconnect(); }, 15000);
      }
    }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
