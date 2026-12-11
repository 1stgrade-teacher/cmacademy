'use strict';
/* ================================================================
   시작 · 화면 전환 · 이벤트 연결 (main.js)
   ================================================================ */
const state = {
  view: 'login', student: null, teacher: false, preview: null,
  sets: [], mySubs: [],
  setId: null, set: null, progress: null,
  step: 1, itemIdx: 0,
  login: { klass: LS.get(KEY.lastClass, '') },
  recordingId: null, mineId: null, alt: null,
  showKor: {},
};
function saveSession() {
  if (state.preview) return;
  if (!state.student && !state.teacher) { SS.del(KEY.session); return; }
  SS.set(KEY.session, { student: state.student, teacher: state.teacher && state.view === 'teacher', setId: state.view === 'study' ? state.setId : null });
}
function render() {
  const app = $('#app');
  if (state.view === 'login') app.innerHTML = loginHTML();
  else if (state.view === 'sets') app.innerHTML = setsHTML();
  else if (state.view === 'teacher') { app.innerHTML = teacherHTML(); afterTeacherRender(); }
  else { app.innerHTML = studyHTML(); afterStepRender(); }
  updateAudioUI();
  window.scrollTo(0, 0);
}

/* ---------- 이벤트 ---------- */
function onAction(e) {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) fn(el, el.dataset.id, e);
}
function onInput(e) {
  const t = e.target;
  if (t.id === 'inPin' || t.id === 'rlPin' || t.id === 'rlPin2') t.value = t.value.replace(/\D/g, '').slice(0, 4);
  if (t.id === 'rlFilter') { const v = t.value.trim(); $$('#rlNames .class-btn').forEach((b) => { b.style.display = !v || b.textContent.includes(v) ? '' : 'none'; }); return; }
  if (['inPin', 'inName', 'rlPin', 'rlPin2'].includes(t.id) && $('#loginErr')) $('#loginErr').textContent = '';
  if (state.view === 'teacher') {
    if (t.id === 'impText') { T.impText = t.value; return; }
    if (t.id === 'qImpText') { T.qImpText = t.value; return; }
    if (t.id === 'qKeys') { T.qKeys = t.value; return; }
    if (t.id === 'mpRange') { const du = MasterAudio.duration; if (isFinite(du) && du) MasterAudio.currentTime = (t.value / 1000) * du; return; }
    if (t.dataset.f && !t.dataset.time && t.type !== 'checkbox' && t.tagName !== 'SELECT' && t.type !== 'date') tField(t);
    return;
  }
  if (!t.dataset.dict || !state.progress) return;
  const it = curItem(), P = state.progress;
  if (P.results[it.id]) return;
  const a = P.answers[it.id] || (P.answers[it.id] = {});
  if (t.dataset.dict === 'full') a.text = t.value;
  else { if (!Array.isArray(a.blanks)) a.blanks = []; a.blanks[+t.dataset.i] = t.value; }
  const h = $('#saveHint'); if (h) { h.classList.remove('saved'); h.innerHTML = `${ICON.info} 저장 중…`; }
  clearTimeout(saveT);
  saveT = setTimeout(() => { saveT = null; saveProgress(); const hh = $('#saveHint'); if (hh) { hh.classList.add('saved'); hh.innerHTML = `${ICON.check} 자동 저장됨`; } }, 400);
}
function onChange(e) {
  const t = e.target;
  if (t.dataset.chg && ACTIONS[t.dataset.chg]) { ACTIONS[t.dataset.chg](t, e); return; }
  if (state.view === 'teacher' && t.dataset.f && (t.dataset.time || t.type === 'checkbox' || t.tagName === 'SELECT' || t.type === 'date')) tField(t);
}
function onKeydown(e) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  const t = e.target;
  if (t.matches('textarea[data-dict]')) { if (!isMultiLine(curItem().script)) e.preventDefault(); } // 한 문장이면 줄바꿈 막기
  else if (t.matches('input.blank-input')) { e.preventDefault(); const ins = $$('input.blank-input'); const i = ins.indexOf(t); if (i < ins.length - 1) ins[i + 1].focus(); else t.blur(); }
  else if (t.id === 'inName') { e.preventDefault(); $('#inPin').focus(); }
  else if (t.id === 'inPin') { e.preventDefault(); ACTIONS.enter(); }
  else if (t.id === 'rlPin' || t.id === 'rlPin2') { e.preventDefault(); if (t.id === 'rlPin' && $('#rlPin2')) $('#rlPin2').focus(); else ACTIONS.rlLogin(); }
  else if (t.dataset && t.dataset.time) { e.preventDefault(); t.blur(); }
  else if (t.id === 'fbText') { e.preventDefault(); const b = $('[data-act="tFb"]'); if (b) b.click(); }
}

/* 관리 페이지 과제 현황의 「▶ 녹음·답 보기」: 선생님 코드로 들어가 그 제출을 바로 열기 */
async function openDeepSub(id) {
  if (!(Store.mode === 'remote' || Store.serverAuth)) return false;
  if (state.view !== 'teacher') await ACTIONS.teacher();
  if (state.view === 'teacher') { T.tab = 'subs'; await ACTIONS.tOpenSub(null, id); } else render();
  return true;
}
/* 선생님 바로가기: /listening/#teacher (또는 /listening/teacher) — 관리 페이지에 로그인해 둔 기기면 바로 선생님 관리 */
async function openDeepTeacher() {
  if (state.view === 'teacher') return true;
  await ACTIONS.teacher();
  if (state.view !== 'teacher') render();
  return true;
}
async function boot() {
  Player.init();
  Player.on(updateAudioUI);
  const app = $('#app');
  app.addEventListener('click', onAction);
  app.addEventListener('input', onInput);
  app.addEventListener('change', onChange);
  app.addEventListener('keydown', onKeydown);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { flushSave(); if (Player.playing) Player.pause(); } });
  window.addEventListener('pagehide', () => { flushSave(); if ('speechSynthesis' in window) speechSynthesis.cancel(); });
  window.addEventListener('beforeunload', (e) => { flushSave(); if (state.recordingId || (state.view === 'teacher' && T.dirty)) { e.preventDefault(); e.returnValue = ''; } });

  /* 공용 태블릿: 15분 동안 손대지 않으면 자동 로그아웃 (서버 연결 때만) */
  let last = Date.now();
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { last = Date.now(); }, { passive: true }));
  setInterval(() => {
    if (Store.mode !== 'remote' || !state.student || state.preview || state.recordingId || state.view === 'login' || state.view === 'teacher') return;
    if (Date.now() - last > 15 * 60 * 1000) { flushSave(); last = Date.now(); forceRelogin('15분 동안 사용하지 않아서 자동으로 로그아웃했어요.'); }
  }, 30000);
  /* 바로가기 주소: /listening/?set=…&hw=… (📸 과제 페이지에서) · /listening/#sub=… (관리 페이지 과제 현황에서 녹음 보기) */
  const qs = new URLSearchParams(location.search), deepTeacher = location.hash === '#teacher', deepSub = (/^#sub=([0-9A-Za-z-]{6,40})$/.exec(location.hash || '') || [])[1] || '';
  if (qs.get('set') && qs.get('hw')) HWC.set({ set: qs.get('set').slice(0, 80), hw: qs.get('hw').slice(0, 60) });
  if (location.search || deepSub || deepTeacher) try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
  if (Store.init) { try { await Store.init(); } catch (e) { console.warn(e); } }
  window.addEventListener('hashchange', () => { if (location.hash === '#teacher' && !state.recordingId) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } openDeepTeacher(); return; } const id = (/^#sub=([0-9A-Za-z-]{6,40})$/.exec(location.hash || '') || [])[1]; if (id && !state.recordingId) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } openDeepSub(id); } });
  if (deepSub && (await openDeepSub(deepSub))) return;
  if (deepTeacher && (await openDeepTeacher())) return;
  const sess = SS.get(KEY.session) || {};
  if (Store.mode === 'remote') {
    const a = Auth.student(); // cmacademy 강의 페이지에서 이미 로그인했으면 그대로 이어서
    if (a && a.token) state.student = { klass: a.cls, name: a.name, sid: a.sid };
    if (sess.teacher && Auth.code()) { state.teacher = true; await openTeacher(); return; }
  } else {
    if (sess.student && sess.student.name) state.student = sess.student;
    if (sess.teacher) { state.teacher = true; await openTeacher(); return; }
  }
  if (state.student) {
    try { await loadSets(); } catch (e) { return; }
    if (qs.get('hw') && (await openHwSet())) return;
    if (sess.setId && getSet(sess.setId)) { await openSet(sess.setId); return; }
    state.view = 'sets';
  }
  render();
}
boot();
