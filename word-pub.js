// word-pub.js — 📚 단어장·교재를 출판사(큰 묶음)로 나누기
//   교재 이름으로 출판사를 알아내요. 이름 맨 앞에 [출판사]를 쓰면 그 이름이 먼저예요. 예: "[다락원] 중등 필수 단어"
//   학생 단어 화면 · 스스로 단어시험 · 관리 화면 출제 범위가 같이 써요.
(function () {
  var RULES = [
    ["교과서", /교과서|22개정\s*중학\s*영어|\(동아출판\)|천재교육|비상교육|미래엔|지학사|YBM\s*중학/i],
    ["해커스", /해커스|hackers/i],
    ["이투스", /이투스|워드\s*마스터|워마|word\s*master|수능\s*2000|고등\s*basic/i],
    ["쎄듀", /쎄듀|cedu|어휘끝|천일문|첫단추|리딩\s*릴레이|그래머\s*존/i],
    ["능률", /능률|그래마\s*인사이드|grammar\s*inside|리딩\s*튜터|reading\s*expert|토마토/i],
    ["EBS", /EBS|수능\s*특강|수능\s*완성/i],
    ["마더텅", /마더텅/],
    ["다락원", /다락원/],
    ["YBM", /YBM|와이비엠/i],
    ["본문테스트", /본문테스트/],
    ["반배정", /반\s*배정|반\s*배치/],
  ];
  var ORDER = ["해커스", "이투스", "쎄듀", "능률", "EBS", "마더텅", "다락원", "YBM", "교과서", "본문테스트", "반배정"];
  var ICON = { "교과서": "🏫", "본문테스트": "📖", "반배정": "🧭", "기타": "🗂" };
  function pubOf(name) {
    var n = String(name || "").replace(/^📁\s*/, ""), m = n.match(/^\s*\[([^\]]{1,12})\]/);
    if (m) return m[1].trim();
    for (var i = 0; i < RULES.length; i++) if (RULES[i][1].test(n)) return RULES[i][0];
    return "기타";
  }
  // books → [{ pub, icon, items: [{ b, i }] }] (출판사 순서대로 · 기타는 맨 뒤)
  function groupByPub(books, nameOf) {
    var g = {}, keys = [];
    (books || []).forEach(function (b, i) { var p = pubOf(nameOf ? nameOf(b) : b.name); if (!g[p]) { g[p] = []; keys.push(p); } g[p].push({ b: b, i: i }); });
    keys.sort(function (a, b) { var x = ORDER.indexOf(a), y = ORDER.indexOf(b); if (a === "기타") x = 999; if (b === "기타") y = 999; if (x < 0) x = 500; if (y < 0) y = 500; return x - y || a.localeCompare(b, "ko"); });
    return keys.map(function (k) { return { pub: k, icon: ICON[k] || "📚", items: g[k] }; });
  }
  window.WordPub = { pubOf: pubOf, group: groupByPub };
})();
