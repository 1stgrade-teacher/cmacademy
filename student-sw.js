// student-sw.js — 🔔 청명 과제 알림(무료 웹 푸시) 받기 · 학생용
// 새 과제 · 마감 3시간 전 · 선생님 답글 · 공지 · 내일 시험 안내를 휴대폰 '진짜 알림'으로 띄워요.
// 누르면 과제 화면의 🔔 선생님 알림으로 가요. (학부모 앱 알림 parent-sw.js 와는 따로예요)
var BADGE_CACHE = "cm-student-badge";
function getCount() { return caches.open(BADGE_CACHE).then(function (c) { return c.match("/n"); }).then(function (r) { return r ? r.text() : "0"; }).then(function (t) { return parseInt(t, 10) || 0; }).catch(function () { return 0; }); }
function setCount(n) { return caches.open(BADGE_CACHE).then(function (c) { return c.put("/n", new Response(String(n))); }).catch(function () {}); }
function showBadge(n) { try { if (self.navigator && self.navigator.setAppBadge) return n > 0 ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge(); } catch (e) {} return Promise.resolve(); }
var HOME = "/%EA%B3%BC%EC%A0%9C/";

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "청명 과제", body: e.data ? e.data.text() : "" }; }
  var important = /마감/.test(d.title || ""); // 마감 임박 알림은 확인할 때까지 남겨 둬요
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "청명 과제", {
      body: d.body || "", icon: d.icon || "/icon-192.png", badge: "/badge-96.png",
      tag: d.tag || "cm-s-" + Date.now(), renotify: true, silent: false, vibrate: important ? [300, 120, 300, 120, 300] : [200, 100, 200],
      requireInteraction: important, timestamp: Date.now(), lang: "ko", dir: "ltr",
      data: { url: d.url || HOME + "#inbox" },
    }),
    getCount().then(function (n) { n++; return setCount(n).then(function () { return showBadge(n); }); }),
  ]));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || HOME + "#inbox";
  e.waitUntil(Promise.all([setCount(0), showBadge(0)]).then(function () { return self.clients.matchAll({ type: "window", includeUncontrolled: true }); }).then(function (list) {
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (c.url.indexOf(HOME) >= 0 && "focus" in c) { c.postMessage({ cm: "inbox" }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
self.addEventListener("message", function (e) { if (e.data && e.data.cm === "seen") e.waitUntil(Promise.all([setCount(0), showBadge(0)])); });
