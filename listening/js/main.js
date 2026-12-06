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
  if (t.id === 'inPin') t.value = t.value.replace(/\D/g, '').slice(0, 4);
  if ((t.id === 'inPin' || t.id === 'inName') && $('#loginErr')) $('#loginErr').textContent = '';
  if (state.view === 'teacher') {
    if (t.id === 'impText') { T.impText = t.value; return; }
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
  else if (t.dataset && t.dataset.time) { e.preventDefault(); t.blur(); }
  else if (t.id === 'fbText') { e.preventDefault(); const b = $('[data-act="tFb"]'); if (b) b.click(); }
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

  if (Store.init) { try { await Store.init(); } catch (e) { console.warn(e); } }
  const sess = SS.get(KEY.session);
  if (sess && sess.student && sess.student.name) state.student = sess.student;
  if (sess && sess.teacher) { state.teacher = true; await openTeacher(); return; }
  if (state.student) {
    await loadSets();
    if (sess.setId && getSet(sess.setId)) { await openSet(sess.setId); return; }
    state.view = 'sets';
  }
  render();
}
boot();
