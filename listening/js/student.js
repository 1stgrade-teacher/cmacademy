'use strict';
/* ================================================================
   학생 화면 (student.js) — 로그인 · 세트 목록 · 받아쓰기 · 쉐도잉 · 제출
   ================================================================ */

/* 내 녹음 재생용 */
const RecAudio = new Audio();
let altTimer = null;
RecAudio.addEventListener('ended', () => {
  const id = state.mineId || (state.alt && state.alt.id);
  state.mineId = null; state.alt = null;
  if (id) refreshRecArea(id);
});

/* ---------- 상태 도우미 ---------- */
const studentId = (st = state.student) => st.sid || `${st.klass}|${st.name}`; // 서버 연결 후에는 학생 고유 번호(sid)
const emptyProgress = () => ({ answers: {}, results: {}, recordings: {}, submitted: null, test: { answers: {}, result: null, pos: 0 }, ui: { step: 1, itemIdx: 0 } });
const loadProgressFor = (setId) => {
  if (state.preview) return emptyProgress();
  const p = LS.get(KEY.progress(studentId(), setId)); return p ? Object.assign(emptyProgress(), p) : emptyProgress();
};
const saveProgress = () => { if (!state.preview && state.progress && state.student && state.setId) LS.set(KEY.progress(studentId(), state.setId), state.progress); };
const curItem = () => state.set.items[state.itemIdx];
const getItem = (id) => state.set && state.set.items.find((i) => i.id === id);
const itemKey = (it) => `${state.setId}:${it.id}`;
const shKey = (it) => `${state.setId}:${it.id}:sh`;
const recKey = (id, setId = state.setId) => `${studentId()}::${setId}::${id}`;
const getSet = (id) => (state.sets || []).find((s) => s.id === id);
/* 📸 과제 페이지에서 들어왔을 때 (/listening/?set=…&hw=…) — 이 탭에서만 기억 */
const HWC = {
  get() { const o = SS.get('ls-hw'); return o && o.set && o.hw && Date.now() - (o.at || 0) < 6 * 3600e3 ? o : null; },
  set(o) { SS.set('ls-hw', Object.assign({ at: Date.now() }, o)); },
  clear() { SS.del('ls-hw'); },
  is(setId) { const o = this.get(); return !!o && o.set === setId; },
};
function visibleSets() {
  const k = state.student && state.student.klass, hw = HWC.get();
  return (state.sets || []).filter((s) => (s.published !== false && (!s.classes || !s.classes.length || s.classes.includes(k))) || (hw && s.id === hw.set));
}
/* 로그인·세트 불러온 뒤: 과제로 들어왔으면 그 세트를 바로 열기 */
async function openHwSet() {
  const hw = HWC.get(); if (!hw || state.preview) return false;
  if (!getSet(hw.set)) { toast('선생님이 과제로 낸 듣기 세트를 찾지 못했어요. 선생님께 알려 주세요.', 4000); return false; }
  await openSet(hw.set); return true;
}
const hwBackBtn = (cls = 'btn btn-outline btn-sm') => (HWC.get() ? `<a class="${cls}" href="/과제/" data-act="hwBack">${ICON.chevL} 과제 목록</a>` : '');
async function loadSets() {
  try {
    state.sets = await Store.listSets();
    state.mySubs = state.student ? await Store.mySubmissions(state.student) : [];
    state.loadErr = '';
  } catch (e) {
    if (isRelogin(e)) { forceRelogin(); throw e; }
    state.sets = state.sets || []; state.loadErr = e.message || '학습 세트를 불러오지 못했어요.';
  }
}
/* 로그인이 풀렸을 때 */
function forceRelogin(msg) {
  stopAllAudio(); if (Store.mode === 'remote') Auth.clearStudent();
  Object.assign(state, { view: 'login', student: null, setId: null, set: null, progress: null });
  state.rl = null; saveSession(); render();
  toast(msg || '로그인 시간이 끝났어요. 다시 로그인해 주세요.', 3200);
}
const feedbackFor = (setId) => { const l = (state.mySubs || []).filter((s) => s.setId === setId && s.feedback).sort((a, b) => b.submittedAt - a.submittedAt); return l.length ? l[0] : null; };
const serverSubFor = (setId) => (state.mySubs || []).filter((s) => s.setId === setId).sort((a, b) => b.submittedAt - a.submittedAt)[0] || null;
/* ↺ 이어서 다시 하기: 이 제출 뒤로 다시 하는 중이면 서버 기록으로 '제출 완료'를 다시 덮지 않아요 */
function redoing(prog, srv) { return !!(prog && prog.redoAfter && srv && Number(srv.submittedAt) <= prog.redoAfter); }
function submittedFromServer(s) { return { at: s.submittedAt, no: s.id, avg: s.avgScore, recCount: s.recCount != null ? s.recCount : (s.recordings || []).length, reqDone: s.reqDone, reqTotal: s.reqTotal, test: s.test ? { c: s.test.c, t: s.test.t, sc: s.test.sc } : null }; }

function calcStats(set, P) {
  const items = set.items, req = items.filter((i) => i.shadowing);
  const checked = items.filter((i) => P.results[i.id]);
  const recReq = req.filter((i) => P.recordings[i.id]).length;
  const avg = checked.length ? Math.round(checked.reduce((a, i) => a + P.results[i.id].score, 0) / checked.length) : 0;
  const tq = testItemsOf(set), hasT = tq.length > 0, T0 = P.test || {}, ta = T0.answers || {};
  const tDone = !hasT || !!T0.result, tAns = tq.filter((i) => Number.isInteger(ta[i.id]) && ta[i.id] >= 0).length;
  const total = items.length + req.length + 1 + (hasT ? 1 : 0);
  const done = checked.length + recReq + (P.submitted ? 1 : 0) + (hasT && T0.result ? 1 : 0);
  return { items, req, checked: checked.length, recReq, reqTotal: req.length, recAll: items.filter((i) => P.recordings[i.id]).length, avg, pct: Math.round((done / total) * 100), s1: checked.length === items.length, s2: recReq === req.length,
    hasT, tDone, tN: tq.length, tAns, open1: tDone || !!P.submitted };
}
const stats = () => calcStats(state.set, state.progress);
function guardRec() { if (state.recordingId) { toast('녹음 중이에요. 먼저 <b>녹음 정지</b>를 눌러 주세요.'); return true; } return false; }

/* ---------- 로그인 ---------- */
function loginTop() {
  return `<header class="topbar"><div class="wrap topbar-row">
    <div class="brand"><span class="brand-mark">${ICON.headphones}</span><span class="brand-name">${esc(CONFIG.APP_NAME)}</span></div>
    <div class="spacer"></div>
    <button class="btn btn-outline btn-sm" data-act="teacher">${ICON.key}<span>선생님 관리</span></button>
  </div></header>`;
}
const inappNote = () => (IS_INAPP ? `<div class="notice">${ICON.info}<div><b>앱 안의 브라우저로 열려 있어요.</b><br>녹음이 잘 안 될 수 있어요. 크롬이나 사파리로 열어 주세요.
      ${IS_KAKAO ? '<br><button class="btn btn-sm btn-outline" data-act="openExternal">다른 브라우저로 열기</button>' : ''}</div></div>` : '');
/* 서버 연결 후: cmacademy 학생 명단으로 로그인 (반 → 이름 → 본인번호) */
async function rlLoadClasses() {
  const rl = state.rl; rl.loading = true; rl.err = ''; render();
  try { rl.classes = await Store.classes(); } catch (e) { rl.err = e.message || '반 목록을 불러오지 못했어요.'; }
  rl.loading = false; if (state.view === 'login' && state.rl === rl) render();
}
function remoteLoginHTML() {
  const rl = state.rl || (state.rl = { step: 'cls' });
  if (!rl.classes && !rl.loading && !rl.err) setTimeout(rlLoadClasses, 0);
  const head = (n, t) => `<div class="field-label"><span class="n">${n}</span>${t}</div>`;
  let body;
  if (rl.loading) body = '<div class="center" style="padding:30px 0"><div class="spinner"></div><p class="muted">불러오는 중이에요…</p></div>';
  else if (rl.err) body = `<p class="err">${esc(rl.err)}</p><button class="btn btn-primary btn-block" data-act="rlRetry">다시 시도</button>`;
  else if (rl.step === 'cls') body = head(1, '먼저, 내 반을 골라요') + `<div class="class-grid">${(rl.classes || []).map((c, i) => `<button class="class-btn" data-act="rlCls" data-v="${i}">${esc(c)}</button>`).join('')}</div>`;
  else if (rl.step === 'name') {
    const st = rl.students || [];
    body = head(2, `${esc(rl.cls)} · 내 이름을 눌러요`) + (st.length > 14 ? '<input class="input" id="rlFilter" placeholder="이름 찾기" autocomplete="off" style="margin-bottom:12px">' : '') +
      (st.length ? `<div class="class-grid" id="rlNames">${st.map((x, i) => `<button class="class-btn" data-act="rlName" data-v="${i}">${esc(x.name)}</button>`).join('')}</div>` : '<p class="muted">이 반 명단이 비어 있어요. 선생님께 이름을 등록해 달라고 말씀드려 주세요.</p>') +
      `<button class="btn btn-outline btn-block mt16" data-act="rlBack" data-v="cls">${ICON.chevL} 반 다시 고르기</button>`;
  } else {
    const first = !rl.stu.hasPin;
    body = head(3, `${esc(rl.stu.name)} ${first ? '학생, 처음이에요!' : '학생이 맞나요?'}`) +
      `<p class="hint" style="margin:0 0 12px">${first ? '나만 아는 <b>숫자 4자리</b>를 정해요. 다음부터 이 번호로 들어와요. (생일·전화번호처럼 친구가 아는 번호는 피해요)' : '내가 정한 숫자 4자리 번호를 넣어요. (강의 학습 인증 때 쓰는 번호와 같아요)'}</p>
      <input class="input pin-input" id="rlPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="••••" autocomplete="off">
      ${first ? '<input class="input pin-input mt12" id="rlPin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="한 번 더" autocomplete="off">' : ''}
      <p class="err" id="loginErr"></p>
      <button class="btn btn-primary btn-lg btn-block" data-act="rlLogin" id="rlGo">${first ? '번호 정하고 시작하기' : '학습 시작하기'} ${ICON.chevR}</button>
      <button class="btn btn-outline btn-block mt12" data-act="rlBack" data-v="name">${ICON.chevL} 이름 다시 고르기</button>
      <p class="hint center">번호를 잊으면 선생님께 말씀드리면 다시 정할 수 있어요.</p>`;
  }
  return `${loginTop()}<main class="wrap login">
    <section class="hero"><div class="hero-icon">${ICON.headphones}</div><h1>오늘도 귀를 열어 볼까요?</h1><p>${esc(CONFIG.APP_SUB)}</p></section>
    ${inappNote()}<div class="card">${body}</div></main>`;
}
function loginHTML() {
  if (Store.mode === 'remote') return remoteLoginHTML();
  return `
  <header class="topbar"><div class="wrap topbar-row">
    <div class="brand"><span class="brand-mark">${ICON.headphones}</span><span class="brand-name">${esc(CONFIG.APP_NAME)}</span></div>
    <div class="spacer"></div>
    <button class="btn btn-outline btn-sm" data-act="teacher">${ICON.key}<span>선생님 관리</span></button>
  </div></header>
  <main class="wrap login">
    <section class="hero"><div class="hero-icon">${ICON.headphones}</div><h1>오늘도 귀를 열어 볼까요?</h1><p>${esc(CONFIG.APP_SUB)}</p></section>
    ${IS_INAPP ? `<div class="notice">${ICON.info}<div><b>앱 안의 브라우저로 열려 있어요.</b><br>녹음이 잘 안 될 수 있어요. 크롬이나 사파리로 열어 주세요.
      ${IS_KAKAO ? '<br><button class="btn btn-sm btn-outline" data-act="openExternal">다른 브라우저로 열기</button>' : ''}</div></div>` : ''}
    <div class="card">
      <div class="field">
        <div class="field-label"><span class="n">1</span>반 / 학년</div>
        <div class="class-grid">${CONFIG.CLASSES.map((c) => `<button class="class-btn ${state.login.klass === c ? 'on' : ''}" data-act="pickClass" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      </div>
      <div class="field">
        <label class="field-label" for="inName"><span class="n">2</span>이름</label>
        <input class="input" id="inName" maxlength="12" placeholder="예) 김하늘" autocomplete="off" autocorrect="off" spellcheck="false">
      </div>
      <div class="field">
        <label class="field-label" for="inPin"><span class="n">3</span>PIN 번호 4자리</label>
        <input class="input pin-input" id="inPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="••••" autocomplete="off">
        <p class="hint">처음 들어오면 이 번호가 내 PIN으로 등록돼요. 꼭 기억해 두세요!</p>
      </div>
      <p class="err" id="loginErr"></p>
      <button class="btn btn-primary btn-lg btn-block" data-act="enter">학습 시작하기 ${ICON.chevR}</button>
    </div>
    <p class="login-foot">${esc(Store.serverNote || '테스트 버전 · 기록은 이 기기에만 저장돼요')}</p>
  </main>`;
}

/* ---------- 세트 목록 ---------- */
function setsHTML() {
  const st = state.student;
  const list = visibleSets();
  const cards = list.map((s) => {
    const P = LS.get(KEY.progress(studentId(), s.id));
    let prog = P ? Object.assign(emptyProgress(), P) : null;
    const srv = serverSubFor(s.id);
    if (srv && !(prog && prog.submitted) && !redoing(prog, srv)) prog = Object.assign(prog || emptyProgress(), { submitted: submittedFromServer(srv) }); // 다른 기기에서 낸 과제도 '제출 완료'로
    const c = prog ? calcStats(s, prog) : null;
    const started = prog && (c.checked || c.recAll || c.tAns || prog.submitted);
    const fb = feedbackFor(s.id);
    let status;
    if (prog && prog.submitted) status = `<span class="badge badge-done">${ICON.check} 제출 완료 · 평균 ${prog.submitted.avg}%</span>`;
    else if (started) status = `<span class="badge badge-prog">진행 중 ${c.pct}%</span><div class="progress sm"><i style="width:${c.pct}%"></i></div>`;
    else status = '<span class="badge badge-gray">아직 시작 안 함</span>';
    const reqN = s.items.filter((i) => i.shadowing).length, tN = testItemsOf(s).length;
    return `<article class="card set-card ${prog && prog.submitted ? 'is-submitted' : ''}">
      <button class="set-main" data-act="openSet" data-id="${esc(s.id)}">
        <div class="set-icon">${prog && prog.submitted ? ICON.check : ICON.headphones}</div>
        <div class="set-info">
          <div class="set-title">${esc(s.title)}</div>
          ${s.description ? `<div class="set-desc">${esc(s.description)}</div>` : ''}
          <div class="set-meta"><span class="badge badge-type">${s.items.length}문항</span>${tN ? `<span class="badge badge-test">📝 실전 문제 ${tN}</span>` : ''}${reqN ? `<span class="badge badge-req">쉐도잉 필수 ${reqN}문장</span>` : ''}</div>
          <div class="set-status">${status}</div>
          ${fb ? `<div class="fb-box">${ICON.chat}<div><small>선생님 한마디</small>${esc(fb.feedback)}</div></div>` : ''}
        </div>
        <span class="set-go"><span class="hide-sm">${prog && prog.submitted ? '확인' : started ? '이어하기' : '시작'}</span>${ICON.chevR}</span>
      </button>
      ${CONFIG.TEST_MODE && started ? `<div class="set-foot"><button class="btn-text" data-act="resetSet" data-id="${esc(s.id)}">${ICON.redo} 처음부터 다시 (테스트용)</button></div>` : ''}
    </article>`;
  }).join('');
  return `
  <header class="topbar"><div class="wrap topbar-row">
    <div class="brand"><span class="brand-mark">${ICON.headphones}</span><span class="brand-name hide-sm">${esc(CONFIG.APP_NAME)}</span></div>
    <div class="spacer"></div>
    <span class="chip">${ICON.user}${esc(st.klass)} · ${esc(st.name)}</span>
    ${hwBackBtn()}
    <button class="btn btn-outline btn-sm" data-act="logout">나가기</button>
  </div></header>
  <main class="wrap page">
    <div class="greet"><h1>${esc(st.name)} 학생, 반가워요!</h1><p>오늘 공부할 학습 세트를 골라 주세요.</p></div>
    ${state.loadErr ? `<div class="notice">${ICON.alert}<div><b>${esc(state.loadErr)}</b><br><button class="btn btn-sm btn-outline" data-act="reloadSets">다시 불러오기</button></div></div>` : ''}
    <div class="set-list">${cards || `<div class="card empty">${ICON.book}<p>아직 ${esc(st.klass)}에 공개된 학습 세트가 없어요.<br>선생님이 세트를 올리면 여기에 나타나요.</p></div>`}</div>
    <div class="page-foot"><button class="btn-text" data-act="teacher">${ICON.key} 선생님 관리</button></div>
  </main>`;
}

/* ---------- 학습 화면 공통 ---------- */
function studyHTML() {
  const c = stats();
  return `
  <header class="topbar">${state.preview ? '<div class="preview-bar">선생님 미리보기 — 기록은 저장되지 않아요</div>' : ''}<div class="wrap">
    <div class="topbar-row">
      <button class="icon-btn" data-act="backToSets" aria-label="${state.preview ? '미리보기 끝내기' : '학습 목록으로'}">${ICON.chevL}</button>
      <div class="top-title"><div class="t1">${esc(state.set.title)}</div><div class="t2">${esc(state.student.klass)} · ${esc(state.student.name)}</div></div>
      ${state.preview ? `<button class="btn btn-navy btn-sm" data-act="backToSets">미리보기 끝내기</button>` : `<button class="btn btn-outline btn-sm" data-act="logout">나가기</button>`}
    </div>
    <div class="hdr-progress"><div class="progress"><i id="hdrBar" style="width:${c.pct}%"></i></div><span class="hdr-pct">진행률 <b id="hdrPct">${c.pct}%</b></span></div>
  </div></header>
  <main class="wrap study">
    ${!state.preview && HWC.is(state.setId) && !(state.progress && state.progress.submitted) ? `<div class="hw-banner"><div><b>📸 과제로 하는 중이에요.</b> ${testItemsOf(state.set).length ? '문제 풀기 → ' : ''}받아쓰기 → 쉐도잉 녹음 → <b>제출</b>까지 하면 과제에 저절로 기록돼요.</div>${hwBackBtn('btn btn-outline btn-sm')}</div>` : ''}
    <nav class="steps ${testItemsOf(state.set).length ? 'four' : ''}" id="steps">${stepsHTML()}</nav>
    <section id="stepBody">${stepBodyHTML()}</section>
  </main>`;
}
function stepsHTML() {
  const c = stats(), sub = !!state.progress.submitted, o = c.hasT ? 1 : 0;
  const tab = (n, label, sm, done, locked) => `<button class="step-tab ${state.step === n ? 'active' : ''} ${done ? 'done' : ''} ${locked ? 'locked' : ''}" data-act="goStep" data-v="${n}">
    <span class="num">${done ? ICON.check : locked ? ICON.lock : n + o}</span><span>${label}<small>${sm}</small></span></button>`;
  return (c.hasT ? tab(0, '문제 풀기', 'Test', !!(state.progress.test && state.progress.test.result), false) : '') +
    tab(1, '받아쓰기', 'Dictation', c.s1, !c.open1) + tab(2, '쉐도잉', 'Shadowing', c.s1 && c.s2, !c.s1 || !c.open1) + tab(3, '제출', '확인증', sub, !(c.s1 && c.s2));
}
function stepBodyHTML() { return state.step === 0 ? step0HTML() : state.step === 1 ? step1HTML() : state.step === 2 ? step2HTML() : step3HTML(); }
function renderStepBody() { $('#stepBody').innerHTML = stepBodyHTML(); afterStepRender(); updateAudioUI(); }
function refreshChrome() {
  const c = stats();
  const bar = $('#hdrBar'); if (bar) bar.style.width = c.pct + '%';
  const lab = $('#hdrPct'); if (lab) lab.textContent = c.pct + '%';
  const st = $('#steps'); if (st) st.innerHTML = stepsHTML();
}
function afterStepRender() {
  if (state.step === 1) { const it = curItem(); if (Player.key !== itemKey(it)) Player.load(itemKey(it), srcOf(it)); } // 음원을 미리 불러 둠
  if (state.step === 2) ensureRecUrls();
}

/* ---------- Step 1: 받아쓰기 ---------- */
function playerHTML(it) {
  return `<div class="player">
    <div class="player-top">${ICON.headphones}<span>원어민 음성</span>${srcOf(it).url ? '' : '<span class="badge badge-tts">임시 TTS 음성</span>'}<span class="player-time" id="pTime"></span></div>
    <div class="player-bar"><i id="pBar"></i></div>
    <div class="player-ctrls">
      <button class="pbtn" data-act="back" aria-label="${CONFIG.REWIND_SEC}초 뒤로">${ICON.back}<span>${CONFIG.REWIND_SEC}초 뒤로</span></button>
      <button class="pbtn-main" data-act="play" id="pMain" aria-label="재생">${ICON.play}</button>
      <button class="pbtn" data-act="loop" id="pLoop" aria-label="한 문항 반복">${ICON.loop}<span>무한 반복</span></button>
    </div>
    <div class="rate-row"><span class="rate-label">속도</span><div class="seg">${rateBtns()}</div></div>
  </div>`;
}
const rateBtns = () => CONFIG.RATES.map((r) => `<button data-act="rate" data-v="${r}" class="${r === Player.rate ? 'on' : ''}" aria-label="${r.toFixed(1)}배속">${r.toFixed(1)}x</button>`).join('');

/* ---------- Step 0: 📝 실전 문제 (시험지 + OMR 답안지 → 채점 → 받아쓰기) ---------- */
const testCfgOf = (set) => { const t = (set && set.test) || {}; const g = Number(t.gap); return { mode: t.mode === 'free' ? 'free' : 'exam', gap: Number.isFinite(g) ? Math.max(0, Math.min(30, g)) : 4 }; };
const TestRun = { on: false, i: 0, gapT: null, inGap: false, paused: false, saveRate: null, wd: null };
function tP() { const P = state.progress; if (!P.test) P.test = { answers: {}, result: null, pos: 0 }; if (!P.test.answers) P.test.answers = {}; return P.test; }
const tRow = (id) => { const r = tP().result; return r && r.rows ? r.rows.find((x) => x.itemId === id) : null; };
const tNo = (it) => state.set.items.indexOf(it) + 1;
const tLocalGrade = () => state.preview || Store.mode !== 'remote' || state.set.sample || /^sample-/.test(state.set.id);
function step0HTML() {
  const set = state.set, L = testItemsOf(set), T0 = tP(), cfg = testCfgOf(set), res = T0.result, c = stats();
  const head = res ? testResultHTML(res) : `<div class="card test-intro"><div class="ti-row"><div class="ti-icon">📝</div><div>
      <h2 class="h2" style="margin:0">실전 문제 풀기</h2>
      <p class="muted" style="margin:6px 0 0">${L.length}문항 · ${cfg.mode === 'exam' ? '시험처럼 음성을 <b>처음부터 끝까지 이어서</b> 들으며 답을 골라요. 다시 듣기는 답안을 낸 뒤에 할 수 있어요.' : '문항마다 <b>▶ 듣기</b>를 눌러 들으며 답을 골라요.'}<br>문제지에서 보기를 누르거나 아래 <b>OMR 답안지</b>에 체크하세요. 답안을 내면 바로 채점되고 <b>받아쓰기</b>가 열려요.</p>
    </div></div></div>`;
  return `${head}
  <div class="paper ${res ? 'graded' : ''}">
    <div class="paper-head"><b>${esc(set.title)}</b><span>${L.length}문항${res ? '' : ` · <span id="tLeft">${L.length - c.tAns}</span>문항 남음`}</span></div>
    <div class="paper-body">${L.map(tqHTML).join('')}</div>
  </div>
  ${omrHTML(L)}
  ${res ? `<div class="bottom-nav"><button class="btn btn-primary btn-lg" data-act="goStep" data-v="1">${ICON.edit} 받아쓰기 시작 ${ICON.chevR}</button></div>`
    : `<button class="btn btn-success btn-lg btn-block" data-act="tSubmitTest">${ICON.send} 답안 제출하고 채점하기</button><p class="hint center">제출하면 답을 바꿀 수 없어요. 처음 낸 답안이 기록돼요.</p>
       <div class="test-dock" id="tDock">${testDockInner()}</div>`}`;
}
function testResultHTML(r) {
  const wrong = (r.rows || []).filter((x) => x.keyed && !x.ok);
  const byId = new Map(state.set.items.map((it) => [it.id, it]));
  return `<div class="card test-result">
    <div class="tr-score"><div class="tr-big">${r.c}<small> / ${r.t}</small></div><div class="tr-lbl">맞힌 문항${r.max && r.max !== r.t ? ` · ${r.pts}/${r.max}점` : ''}</div></div>
    <div class="tr-info"><div class="tr-sc">${r.sc}<small>점</small></div>
      ${wrong.length ? `<div class="tr-wrong">틀린 문항 ${wrong.map((x) => `<button class="chip-mini no" data-act="tJump" data-id="${esc(x.itemId)}">${x.no}</button>`).join('')}</div>` : '<div class="tr-wrong ok">모두 맞혔어요! 🎉</div>'}
      ${r.n > r.t ? `<div class="muted small">채점 제외 ${r.n - r.t}문항 (선생님이 정답을 아직 안 넣었어요)</div>` : ''}
      <p class="muted small" style="margin:6px 0 0">이제 각 문제를 다시 들어 볼 수 있어요. 받아쓰기로 정확히 들어 봐요!</p></div>
  </div>`;
}
function tqHTML(it) {
  const q = it.q, no = tNo(it), T0 = tP(), a = T0.answers[it.id], row = tRow(it.id), locked = !!T0.result;
  const n = q.n || 5, opts = q.opts || [], hasText = opts.some(Boolean), cfg = testCfgOf(state.set), canPlay = locked || cfg.mode === 'free';
  const mark = row ? (row.keyed ? `<span class="tq-mark ${row.ok ? 'ok' : 'no'}">${row.ok ? '○' : '✕'}</span>` : '<span class="tq-mark na">채점 제외</span>') : '';
  const cls = (k) => (a === k ? ' sel' : '') + (row && row.keyed ? (k === row.ans ? ' right' : a === k ? ' wrong' : '') : '');
  const body = hasText
    ? `<div class="tq-opts list">${Array.from({ length: n }, (_, k) => `<button class="tq-opt${cls(k)}" data-act="tAns" data-id="${esc(it.id)}" data-v="${k}" ${locked ? 'disabled' : ''}><span class="bub">${CIRCLED[k]}</span><span class="ot">${esc(opts[k] || '')}</span>${row && row.keyed && k === row.ans ? '<span class="ans-tag">정답</span>' : ''}</button>`).join('')}</div>`
    : `<div class="tq-opts row">${Array.from({ length: n }, (_, k) => `<button class="tq-bub${cls(k)}" data-act="tAns" data-id="${esc(it.id)}" data-v="${k}" ${locked ? 'disabled' : ''} aria-label="${k + 1}번">${CIRCLED[k]}</button>`).join('')}${row && row.keyed ? `<span class="ans-tag">정답 ${CIRCLED[row.ans]}</span>` : ''}</div>`;
  return `<article class="tq${Number.isInteger(a) && a >= 0 ? ' answered' : ''}" id="tq-${esc(it.id)}">
    <div class="tq-head"><span class="tq-no">${no}.</span><div class="tq-text">${q.text ? esc(q.text).replace(/\n/g, '<br>') : '<span class="muted">음성을 듣고 알맞은 답을 고르세요.</span>'}${q.pt != null && +q.pt !== 1 ? ` <span class="tq-pt">[${q.pt}점]</span>` : ''}</div>${mark}</div>
    ${it._img ? `<button class="tq-img" data-act="tZoom" data-id="${esc(it.id)}" aria-label="그림 크게 보기"><img src="${esc(it._img)}" alt="${no}번 문제 그림" loading="lazy"></button>` : ''}
    ${body}
    ${canPlay ? `<div class="tq-foot"><button class="btn btn-sm btn-soft" data-act="tqPlay" data-id="${esc(it.id)}">${ICON.play} ${no}번 듣기</button></div>` : ''}
    ${row && row.exp ? `<div class="tq-exp"><b>해설</b> ${esc(row.exp)}</div>` : ''}
  </article>`;
}
function omrHTML(L) {
  const T0 = tP(), res = T0.result, miss = res ? [] : L.filter((it) => !(T0.answers[it.id] >= 0)).map(tNo);
  return `<div class="card omr">
    <div class="omr-head"><span class="omr-title">OMR 답안지</span><span class="omr-sub">${esc(state.student.name)} · ${esc(state.student.klass)}</span></div>
    <div class="omr-grid"><div class="omr-cols">${L.map(omrRowHTML).join('')}</div></div>
    ${res ? '' : `<p class="omr-miss" id="omrMiss">${miss.length ? `아직 안 고른 문항: <b>${miss.join(', ')}</b>` : '모든 문항에 답을 골랐어요 ✔'}</p>`}
  </div>`;
}
function omrRowHTML(it) {
  const no = tNo(it), T0 = tP(), a = T0.answers[it.id], row = tRow(it.id), n = it.q.n || 5, locked = !!T0.result;
  return `<div class="omr-row${row && row.keyed ? (row.ok ? ' ok' : ' no') : ''}" id="omr-${esc(it.id)}">
    <button class="omr-no" data-act="tJump" data-id="${esc(it.id)}" aria-label="${no}번 문제로">${no}</button>
    ${Array.from({ length: 5 }, (_, k) => (k < n ? `<button class="omr-b${a === k ? ' on' : ''}${row && row.keyed && row.ans === k ? ' ans' : ''}" data-act="tAns" data-id="${esc(it.id)}" data-v="${k}" ${locked ? 'disabled' : ''} aria-label="${no}번 ${k + 1}">${k + 1}</button>` : '<span class="omr-b off"></span>')).join('')}
  </div>`;
}
function testDockInner() {
  const L = testItemsOf(state.set), T0 = tP(), cfg = testCfgOf(state.set), i = TestRun.on ? TestRun.i : Math.min(T0.pos || 0, Math.max(0, L.length - 1));
  const no = L[i] ? tNo(L[i]) : '';
  let label, btn = ICON.play, act = 'trStart', big = '';
  if (TestRun.on && !TestRun.paused) { label = TestRun.inGap ? `${no}번 끝 · 다음 문제 준비 중…` : `🔊 <b>${no}번</b> 문제를 듣고 있어요`; btn = ICON.pause; act = 'trPause'; }
  else if (TestRun.on) { label = `⏸ <b>${no}번</b>에서 멈췄어요`; act = 'trResume'; }
  else if (T0.heard) { label = cfg.mode === 'exam' ? '음성이 모두 끝났어요. 답을 확인하고 <b>제출</b>하세요.' : '음성이 끝났어요. 다시 들으려면 ▶를 누르세요.'; if (cfg.mode === 'exam') act = ''; else btn = ICON.redo; }
  else if (T0.pos > 0) label = `<b>${no}번</b>부터 이어서 들을 수 있어요`;
  else { label = cfg.mode === 'exam' ? '준비되면 ▶ <b>시험 시작</b>' : '▶ 처음부터 이어서 들을 수 있어요'; big = cfg.mode === 'exam' ? '<span class="td-start">시험 시작</span>' : ''; }
  const done = TestRun.on ? i : T0.heard ? L.length : (T0.pos || 0), pct = L.length ? Math.round((done / L.length) * 100) : 0;
  return `<button class="td-main" ${act ? `data-act="${act}"` : 'disabled'} aria-label="${act === 'trPause' ? '일시정지' : '재생'}">${btn}</button>
    <div class="td-info"><div class="td-label">${label}</div><div class="td-bar"><i style="width:${pct}%"></i></div></div>${big}`;
}
function testUI() {
  if (state.step !== 0) return;
  const d = $('#tDock'); if (d) d.innerHTML = testDockInner();
  const L = testItemsOf(state.set), cur = TestRun.on ? L[TestRun.i] : null;
  $$('.tq').forEach((el) => el.classList.toggle('now', !!cur && el.id === 'tq-' + cur.id));
  $$('[data-act="tqPlay"]').forEach((b) => { const on = Player.playing && Player.key === 'tq:' + b.dataset.id; if (b.dataset.on !== String(on)) { b.dataset.on = String(on); const it = getItem(b.dataset.id); b.innerHTML = on ? `${ICON.stop} 정지` : `${ICON.play} ${it ? tNo(it) : ''}번 듣기`; b.classList.toggle('on', on); } });
  // 소리가 중간에 멈췄으면(오류·이어폰 버튼) 「멈춤」으로 바꿔서 이어 듣기를 누를 수 있게
  if (TestRun.on && !TestRun.inGap && !TestRun.paused && !Player.playing) {
    clearTimeout(TestRun.wd); TestRun.wd = setTimeout(() => { if (TestRun.on && !TestRun.inGap && !TestRun.paused && !Player.playing) { TestRun.paused = true; testUI(); } }, 250);
  }
}
function trForce1x() { if (TestRun.saveRate == null) TestRun.saveRate = Player.rate; Player.rate = 1; }
function trRestoreRate() { if (TestRun.saveRate != null) { Player.rate = TestRun.saveRate; TestRun.saveRate = null; } }
function trSame(a, b) { const x = a.audio || {}, y = b.audio || {}; return x.src === 'master' && y.src === 'master' && a._url && a._url === b._url && Number.isFinite(x.end) && Number.isFinite(y.start) && y.start - x.end < 2.5 && y.start >= x.end - 0.5; }
function trPlay(i) {
  const L = testItemsOf(state.set); if (i >= L.length) return trFinish();
  clearTimeout(TestRun.gapT); Object.assign(TestRun, { on: true, i, inGap: false, paused: false });
  const T0 = tP(); T0.pos = i; saveProgress();
  const it = L[i]; trForce1x();
  Player.load('test:' + it.id, srcOf(it));
  Player.playFromStart({ once: true, onEnd: () => trAfter(i) });
  testUI();
}
function trAfter(i) {
  if (!TestRun.on || TestRun.i !== i) return;
  const L = testItemsOf(state.set), nx = L[i + 1];
  if (!nx) return trFinish();
  TestRun.paused = false; TestRun.inGap = true; testUI();
  const g = trSame(L[i], nx) ? 0.2 : testCfgOf(state.set).gap;
  TestRun.gapT = setTimeout(() => { if (TestRun.on && TestRun.i === i && !TestRun.paused) trPlay(i + 1); }, g * 1000);
}
function trStop() { clearTimeout(TestRun.gapT); clearTimeout(TestRun.wd); Object.assign(TestRun, { on: false, paused: false, inGap: false }); trRestoreRate(); }
function trFinish() { trStop(); const T0 = tP(); T0.heard = true; T0.pos = 0; saveProgress(); testUI(); toast('음성이 모두 끝났어요. 답을 확인하고 <b>답안 제출</b>을 눌러 주세요.', 3200); }
function tRefreshQ(it) {
  const el = $('#tq-' + it.id); if (el) el.outerHTML = tqHTML(it);
  const r = $('#omr-' + it.id); if (r) r.outerHTML = omrRowHTML(it);
  const L = testItemsOf(state.set), T0 = tP(), miss = L.filter((x) => !(T0.answers[x.id] >= 0)).map(tNo);
  const m = $('#omrMiss'); if (m) m.innerHTML = miss.length ? `아직 안 고른 문항: <b>${miss.join(', ')}</b>` : '모든 문항에 답을 골랐어요 ✔';
  const left = $('#tLeft'); if (left) left.textContent = String(miss.length);
  testUI();
}

function step1HTML() {
  const P = state.progress, items = state.set.items, idx = state.itemIdx, it = items[idx];
  const type = itemType(it), res = P.results[it.id], ans = P.answers[it.id] || {}, c = stats();
  const multi = isMultiLine(it.script);
  const dots = items.map((x, i) => { const r = P.results[x.id]; return `<button class="qdot ${i === idx ? 'cur' : ''} ${r ? 'done' : ''}" data-act="goItem" data-v="${i}" aria-label="문항 ${i + 1}"><b>${i + 1}</b>${r ? `<small>${r.score}%</small>` : ''}</button>`; }).join('');
  let input = '';
  if (!res) {
    if (type === 'full') {
      input = `<label class="ans-label" for="dictText">${multi ? '들리는 대화를 그대로 써 보세요' : '들리는 문장을 그대로 써 보세요'}</label>
        <textarea id="dictText" class="dict-input" data-dict="full" rows="${multi ? Math.min(8, scriptLines(it.script).length * 2 + 1) : 3}" placeholder="${multi ? '한 사람이 말한 내용을 한 줄에 써도 좋아요' : '여기에 영어 문장을 입력하세요'}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">${esc(ans.text || '')}</textarea>`;
    } else {
      const vals = ans.blanks || [];
      input = `<div class="ans-label">빈칸에 들어갈 말을 써 보세요</div><div class="blank-sentence">${Grader.parseBlanks(markLabels(it.script)).map((s) => s.k === 'text' ? fmtSeg(s.v)
        : `<input class="blank-input" data-dict="blank" data-i="${s.i}" value="${esc(vals[s.i] || '')}" style="width:${Math.max(5, s.v.length + 2)}ch" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="빈칸 ${s.i + 1}">`).join('')}</div>`;
    }
    input += `<div class="save-hint" id="saveHint">${ICON.info} 입력한 내용은 자동으로 저장돼요</div>
      <button class="btn btn-primary btn-lg btn-block" data-act="check">${ICON.check} 정답 확인</button>
      <p class="hint center">정답을 확인하면 답을 고칠 수 없어요. 충분히 듣고 눌러 주세요.</p>`;
  }
  const last = idx === items.length - 1;
  const firstUn = items.findIndex((i) => !P.results[i.id]);
  const instr = type === 'full'
    ? (multi ? '대화를 듣고 전체를 받아써 보세요. <span class="muted">(M:, W: 같은 표시와 대문자·문장부호는 채점하지 않아요)</span>' : '음성을 듣고 문장 전체를 받아써 보세요. <span class="muted">(대문자·문장부호는 채점하지 않아요)</span>')
    : '음성을 듣고 빈칸에 들어갈 단어를 써 보세요.';
  return `
  <div class="s1-head">
    <div class="qnav">${dots}</div>
    <div class="avg-box">${c.checked ? `평균 정확도 <b>${c.avg}%</b> · ${c.checked}/${items.length} 채점` : '아직 채점한 문항이 없어요'}</div>
  </div>
  <article class="card">
    <div class="qcard-head"><span class="qno">문항 ${idx + 1}<small> / ${items.length}</small></span>
      <span class="badge badge-type">${type === 'full' ? '유형 A · 전체 받아쓰기' : '유형 B · 빈칸 채우기'}</span>
      ${res ? `<span class="badge badge-done">${ICON.check} 채점 완료</span>` : ''}</div>
    <p class="instr">${instr}</p>
    ${playerHTML(it)}
    <div class="ans-area">${res ? resultHTML(it, res) : input}</div>
  </article>
  ${c.s1 ? `<div class="done-banner"><div class="txt"><b>받아쓰기 완료!</b>평균 정확도 ${c.avg}% · 이제 따라 읽기(쉐도잉)를 해 볼까요?</div>
     <button class="btn btn-success btn-lg" data-act="goStep" data-v="2">${ICON.mic} 쉐도잉 시작</button></div>` : ''}
  <div class="bottom-nav">
    <button class="btn btn-outline btn-lg" data-act="prevItem" ${idx === 0 ? 'disabled' : ''}>${ICON.chevL} 이전</button>
    ${!last ? `<button class="btn btn-navy btn-lg" data-act="nextItem">다음 문항 ${ICON.chevR}</button>`
      : firstUn >= 0 ? `<button class="btn btn-navy btn-lg" data-act="goItem" data-v="${firstUn}">안 푼 문항으로 ${ICON.chevR}</button>` : ''}
  </div>`;
}
function renderOps(ops, mode) {
  return ops.map((o) => {
    const pre = (o.br ? '<br>' : '') + (o.label ? `<b class="spk">${esc(o.label)}:</b> ` : '');
    if (o.t === 'ok') return pre + `<span class="${mode === 'blank' ? 'w-blank-ok' : 'w-ok'}">${esc(o.a)}</span>`;
    if (o.t === 'sub') return pre + `<span class="w-wrong" title="틀린 단어">${esc(o.s)}</span> <span class="w-miss" title="정답">${esc(o.a)}</span>`;
    if (o.t === 'miss') return pre + `<span class="w-miss" title="빠뜨린 정답">${esc(o.a)}</span>`;
    return `<span class="w-wrong" title="필요 없는 단어">${esc(o.s)}</span>`;
  }).join(' ');
}
/* 채점 결과 비교 표시 (선생님 화면에서도 같이 씀) */
function diffHTML(script, type, res) {
  if (type === 'full') return renderOps(res.ops || [], 'full');
  if (!script) return (res.blanks || []).map((b) => renderOps(b.ops, 'blank')).join(' / ');
  return Grader.parseBlanks(markLabels(script)).map((s) => s.k === 'text' ? fmtSeg(s.v) : renderOps(((res.blanks || [])[s.i] || { ops: [] }).ops, 'blank')).join('');
}
function resultHTML(it, res) {
  const type = itemType(it);
  const cls = res.score >= 90 ? 'good' : res.score >= 60 ? 'mid' : 'low';
  const msg = res.score === 100 ? '완벽해요! 모든 단어를 정확히 들었어요.' : res.score >= 90 ? '아주 좋아요! 거의 다 맞았어요.'
    : res.score >= 60 ? '좋아요! 표시된 부분을 다시 들어 보세요.' : '괜찮아요. 음성을 다시 들으며 정답을 확인해 보세요.';
  return `<div class="result" id="result">
    <div class="score ${cls}"><div class="score-ring" style="--p:${res.score}"><span><b>${res.score}<small>%</small></b></span></div>
      <div><div class="score-title">정확도</div><div class="score-msg">${msg}</div><div class="muted small">${type === 'full' ? '정답' : '빈칸'} ${res.total}단어 중 틀린 곳 ${res.errors}개</div></div></div>
    <div class="result-head"><b>채점 결과</b><span class="legend"><span class="w-wrong">틀린 단어</span><span class="w-miss">빠뜨린 정답</span></span></div>
    <div class="diff">${diffHTML(it.script, type, res)}</div>
    ${type === 'full' ? `<div class="info-line"><span class="lbl">내 답</span><span style="white-space:pre-line">${res.text.trim() ? esc(res.text) : '<span class="muted">(입력 없음)</span>'}</span></div>` : ''}
    ${it.korean ? `<div class="info-line"><span class="lbl">해석</span><span style="white-space:pre-line">${esc(it.korean)}</span></div>` : ''}
  </div>`;
}

/* ---------- Step 2: 쉐도잉 ---------- */
function step2HTML() {
  const items = state.set.items;
  const ordered = [...items.filter((i) => i.shadowing), ...items.filter((i) => !i.shadowing)];
  return `
  <div class="card">
    <div class="intro-top">
      <div><h2 class="h2">따라 읽기 · 쉐도잉</h2><p class="muted">① 원어민 음성 듣기 → ② 똑같이 따라 읽어 녹음 → ③ 번갈아 들으며 비교하기</p></div>
      <div id="reqCounter">${reqCounterHTML()}</div>
    </div>
    <div class="rate-row left"><span class="rate-label">원어민 음성 속도</span><div class="seg">${rateBtns()}</div></div>
  </div>
  <div class="sh-list">${ordered.map(shCardHTML).join('')}</div>
  <div class="card cta-card" id="s2cta">${s2ctaHTML()}</div>`;
}
function reqCounterHTML() { const c = stats(); return `<div class="req-counter ${c.s2 ? 'ok' : ''}"><div class="big">${c.recReq}/${c.reqTotal}</div><div class="lbl">필수 녹음 완료</div></div>`; }
function s2ctaHTML() {
  const c = stats();
  if (state.progress.submitted) return `<p>이미 제출한 과제예요.</p><button class="btn btn-navy btn-lg btn-block" data-act="goStep" data-v="3">제출 완료 확인증 보기 ${ICON.chevR}</button>`;
  if (!c.s2) return `<p>필수 녹음이 <b style="color:var(--coral-600)">${c.reqTotal - c.recReq}개</b> 남았어요. 모두 녹음하면 제출할 수 있어요.</p>
    <button class="btn btn-success btn-lg btn-block" disabled>${ICON.send} 최종 제출하러 가기</button>`;
  return `<p>${c.reqTotal ? '필수 녹음을 모두 마쳤어요! 이제 선생님께 제출해요.' : '이제 선생님께 제출해요.'}</p><button class="btn btn-success btn-lg btn-block" data-act="goStep" data-v="3">${ICON.send} 최종 제출하러 가기</button>`;
}
function korOf(it) {
  if (!it.korean) return '';
  if (!(it.shadowLine >= 0)) return it.korean;
  const ks = it.korean.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return ks.length === scriptLines(it.script).length ? ks[it.shadowLine] : it.korean; // 줄 수가 같으면 그 줄의 해석만
}
function korHTML(it) {
  const show = !!state.showKor[it.id], k = korOf(it);
  return `<button class="kor-toggle" data-act="toggleKor" data-id="${it.id}">${show ? ICON.eyeOff + ' 해석 가리기' : ICON.eye + ' 해석 보기'}</button>
    <div class="sh-kor ${show ? '' : 'masked'}" data-act="toggleKor" data-id="${it.id}" style="white-space:pre-line" ${show ? '' : 'aria-hidden="true"'}>${esc(k || '(해석 없음)')}</div>`;
}
function shCardHTML(it) {
  const done = !!state.progress.recordings[it.id], idx = state.set.items.indexOf(it);
  return `<article class="card sh-card ${done ? 'is-done' : ''}" id="sh-${it.id}">
    <div class="sh-head"><span class="qno">문항 ${idx + 1}</span>${it.shadowing ? '<span class="badge badge-req">필수</span>' : '<span class="badge badge-opt">선택</span>'}</div>
    <p class="sh-sentence">${fmtSeg(markLabels(shadowTextOf(it)))}</p>
    <div class="kor-wrap" id="kor-${it.id}">${korHTML(it)}</div>
    <button class="btn btn-soft btn-block native-btn" data-act="native" data-id="${it.id}">${ICON.headphones} 원어민 음성 듣기</button>
    <div class="rec-area" id="rec-${it.id}">${recAreaHTML(it)}</div>
  </article>`;
}
function recAreaHTML(it) {
  const id = it.id, P = state.progress, rec = P.recordings[id], submitted = !!P.submitted;
  if (state.recordingId === id) {
    return `<div class="rec-live"><span class="rec-dot"></span><canvas class="wave" id="wave-${id}"></canvas><span class="rec-time" id="rt-${id}">연결 중</span></div>
      <div class="notice mt12 hidden" id="rw-${id}">${ICON.info}<div><b>마이크 허용을 기다리고 있어요.</b><br>
        ${IS_IOS || IS_ANDROID ? '화면에 뜬 <b>마이크 사용</b> 창에서 <b>허용</b>을 눌러 주세요.'
          : '화면 위쪽(주소창 근처)에 뜬 창에서 <b>허용</b>을 눌러 주세요.<br>창이 안 보이면 주소창 <b>오른쪽 끝의 마이크 아이콘</b>을 눌러 <b>허용</b>을 고르세요.'}</div></div>
      <button class="btn btn-navy btn-lg btn-block mt12" data-act="recStop" data-id="${id}" id="rs-${id}">${ICON.stop} 마이크 연결 중… (누르면 취소)</button>`;
  }
  const busyRec = !!state.recordingId;
  if (!rec) {
    if (submitted) return '<p class="muted small">녹음하지 않은 문장이에요.</p>';
    return `<button class="btn btn-record btn-lg btn-block" data-act="recStart" data-id="${id}" ${busyRec ? 'disabled' : ''}>${ICON.mic} 녹음 시작</button>
      <p class="hint center">버튼을 누르고 문장을 따라 읽은 뒤 <b>녹음 정지</b>를 눌러요.</p>`;
  }
  const mineOn = state.mineId === id, altOn = !!(state.alt && state.alt.id === id);
  return `<div class="rec-ok"><span class="badge badge-done">${ICON.check} 녹음 완료</span><span class="muted">길이 ${Number(rec.duration).toFixed(1)}초</span></div>
    <div class="rec-btns">
      <button class="btn btn-outline ${mineOn ? 'on' : ''}" data-act="mine" data-id="${id}" ${busyRec ? 'disabled' : ''}>${mineOn ? ICON.stop + ' 그만 듣기' : ICON.play + ' 내 녹음 다시 듣기'}</button>
      <button class="btn btn-soft ${altOn ? 'on' : ''}" data-act="alt" data-id="${id}" ${busyRec ? 'disabled' : ''}>${altOn ? ICON.stop + (state.alt.phase === 'native' ? ' 원어민 재생 중…' : ' 내 목소리 재생 중…') : ICON.swap + ' 원어민과 번갈아 듣기'}</button>
      ${submitted ? '' : `<button class="btn btn-outline" data-act="recStart" data-id="${id}" ${busyRec ? 'disabled' : ''}>${ICON.redo} 다시 녹음하기</button>`}
    </div>`;
}
function refreshRecArea(id) {
  if (state.view !== 'study' || state.step !== 2) return;
  const el = $('#rec-' + id), it = getItem(id);
  if (el && it) el.innerHTML = recAreaHTML(it);
  const card = $('#sh-' + id); if (card) card.classList.toggle('is-done', !!state.progress.recordings[id]);
}
function refreshAllRecAreas() { state.set.items.forEach((it) => refreshRecArea(it.id)); }
function refreshStep2Meta() {
  const rc = $('#reqCounter'); if (rc) rc.innerHTML = reqCounterHTML();
  const cta = $('#s2cta'); if (cta) cta.innerHTML = s2ctaHTML();
  refreshChrome();
}
async function ensureRecUrls() {
  const P = state.progress, setId = state.setId;
  for (const it of state.set.items) {
    if (!P.recordings[it.id]) continue;
    const k = recKey(it.id); if (Store.cachedUrl(k)) continue;
    const u = await Store.recordingUrl(k);
    if (state.progress !== P || state.setId !== setId) return;
    if (!u && !P.submitted) { delete P.recordings[it.id]; saveProgress(); refreshRecArea(it.id); refreshStep2Meta(); }
  }
}
async function saveRecording(id, res) {
  const k = recKey(id), savedAt = Date.now();
  const persisted = await Store.putRecording(k, { blob: res.blob, duration: res.duration, mime: res.mime, savedAt });
  state.progress.recordings[id] = { duration: Math.round(res.duration * 10) / 10, mime: res.mime, size: res.blob.size, savedAt };
  saveProgress();
  return persisted;
}

/* ---------- Step 3: 제출 ---------- */
function step3HTML() {
  const P = state.progress;
  if (P.submitted) return receiptHTML();
  const c = stats(), ready = c.s1 && c.s2;
  return `<div class="card">
    <h2 class="h2">최종 제출</h2><p class="muted" style="margin:0">아래 내용을 확인하고 선생님께 제출하세요.</p>
    <ul class="checklist">
      ${c.hasT ? `<li class="${c.tDone ? 'ok' : ''}"><span class="ck">${c.tDone ? ICON.check : ''}</span><span>실전 문제 답안 제출</span><b>${P.test && P.test.result ? `${P.test.result.c}/${P.test.result.t} 맞음 · ${P.test.result.sc}점` : '-'}</b></li>` : ''}
      <li class="${c.s1 ? 'ok' : ''}"><span class="ck">${c.s1 ? ICON.check : ''}</span><span>받아쓰기 정답 확인</span><b>${c.checked}/${c.items.length} 문항</b></li>
      <li class="${c.s2 ? 'ok' : ''}"><span class="ck">${c.s2 ? ICON.check : ''}</span><span>필수 쉐도잉 녹음</span><b>${c.recReq}/${c.reqTotal} 문장</b></li>
    </ul>
    <div class="final-stats">
      <div class="stat"><div class="stat-num">${c.avg}<small>%</small></div><div class="stat-label">받아쓰기 평균 정확도</div></div>
      <div class="stat"><div class="stat-num">${c.recAll}<small>개</small></div><div class="stat-label">녹음 완료 문장</div></div>
    </div>
    <div class="score-table">${c.items.map((i, n) => { const r = P.results[i.id]; const s = r ? r.score : 0; return `<div class="st-row"><span>문항 ${n + 1}</span><div class="mini-bar"><i style="width:${s}%"></i></div><b>${r ? s + '%' : '-'}</b><span class="badge badge-done ${P.recordings[i.id] ? '' : 'empty'}">녹음</span></div>`; }).join('')}</div>
    <button class="btn btn-success btn-lg btn-block" data-act="submit" ${ready ? '' : 'disabled'}>${ICON.send} 선생님께 과제 제출하기</button>
    <p class="hint center">제출하면 받아쓰기 답과 녹음을 더 이상 바꿀 수 없어요.</p>
  </div>`;
}
function receiptHTML() {
  const s = state.progress.submitted, st = state.student, fb = feedbackFor(state.setId);
  return `<div class="receipt-wrap">
    <div class="receipt">
      <div class="receipt-head"><div class="receipt-check">${ICON.check}</div><div class="receipt-title">제출 완료 확인증</div><div class="receipt-sub">과제가 선생님께 잘 제출됐어요</div></div>
      <div class="receipt-body">
        <div class="receipt-row"><span>학생 이름</span><b>${esc(st.name)}</b></div>
        <div class="receipt-row"><span>반 / 학년</span><b>${esc(st.klass)}</b></div>
        <div class="receipt-row"><span>학습 세트</span><b>${esc(state.set.title)}</b></div>
        <div class="receipt-row"><span>제출 일시</span><b>${fmtDate(s.at)}</b></div>
        ${s.test ? `<div class="receipt-row big"><span>📝 실전 문제</span><b>${s.test.c}/${s.test.t} <span class="muted small">(${s.test.sc}점)</span></b></div>` : ''}
        <div class="receipt-row big"><span>받아쓰기 평균 점수</span><b>${s.avg}점</b></div>
        <div class="receipt-row"><span>녹음 완료 문항 수</span><b>${s.recCount}개 <span class="muted small">(필수 ${s.reqDone}/${s.reqTotal})</span></b></div>
        <div class="receipt-no">접수번호 ${esc(s.no)}</div>
        ${fb ? `<div class="fb-box">${ICON.chat}<div><small>선생님 한마디</small>${esc(fb.feedback)}</div></div>` : ''}
        ${hwRecordHTML(s.hw)}
      </div>
    </div>
    <div class="receipt-actions">
      <button class="btn btn-outline btn-lg" data-act="goStep" data-v="1">제출 내용 보기</button>
      ${state.preview ? '' : `<button class="btn btn-outline btn-lg" data-act="redoSet">${ICON.redo} 이어서 다시 하기</button>`}
      ${HWC.is(state.setId) ? `<a class="btn btn-primary btn-lg" href="/과제/" data-act="hwBack">📸 과제 목록으로</a>` : `<button class="btn btn-primary btn-lg" data-act="backToSets">학습 목록으로</button>`}
    </div>
    ${Store.mode === 'local' ? '<p class="hint center">[테스트 버전] 지금은 이 기기에만 저장돼요.</p>' : ''}
  </div>`;
}
function hwRecordHTML(hw) {
  if (!hw) return '';
  const parts = hw.parts && hw.parts.length ? `<div class="hw-rec ok">${ICON.check}<div><small>📸 과제 기록</small>${hw.parts.map((t) => `「${esc(t)}」`).join(', ')}의 <b>듣기 앱 과제</b>가 체크됐어요. 사진 과제가 있으면 그것도 잊지 말고 내요!</div></div>` : '';
  return hwRecordMain(hw) + parts;
}
function hwRecordMain(hw) {
  if (hw.linked) return `<div class="hw-rec ok">${ICON.check}<div><small>📸 과제 기록</small>${hw.titles.map((t) => `「${esc(t)}」`).join(', ')} — <b>${hw.late ? '늦게 제출' : '제출'}</b>로 기록됐어요.</div></div>`;
  if (hw.kept && hw.kept.length) return `<div class="hw-rec">${ICON.info}<div><small>📸 과제 기록</small>${hw.kept.map((t) => `「${esc(t)}」`).join(', ')}은(는) 이미 낸 기록이 있어서 처음 기록을 그대로 뒀어요.</div></div>`;
  if (hw.error) return `<div class="hw-rec warn">${ICON.alert}<div><small>📸 과제 기록</small>과제 기록을 남기지 못했어요. 제출은 잘 됐으니 선생님께 알려 주세요.</div></div>`;
  return '';
}
function buildSubmission() {
  const set = state.set, P = state.progress, st = state.student, now = Date.now(), c = stats();
  const d = new Date(now);
  const no = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  return {
    id: no, no, student: { klass: st.klass, name: st.name }, setId: set.id, setTitle: set.title, submittedAt: now,
    avgScore: c.avg, reqTotal: c.reqTotal, reqDone: c.recReq,
    items: set.items.map((it, n) => ({ itemId: it.id, no: n + 1, type: itemType(it), script: it.script, answer: Grader.plain(it.script), result: P.results[it.id] || null })),
    recordings: set.items.map((it, n) => ({ it, n })).filter((x) => P.recordings[x.it.id]).map(({ it, n }) => ({ itemId: it.id, no: n + 1, required: !!it.shadowing, key: recKey(it.id), text: shadowTextOf(it), ...P.recordings[it.id] })),
    test: P.test && P.test.result ? Object.assign({ answers: Object.assign({}, P.test.answers), a: Object.assign({}, P.test.answers) }, P.test.result) : null,
  };
}

/* ---------- 오디오 버튼 모양 ---------- */
function updateAudioUI() {
  if (state.view !== 'study') return;
  const main = $('#pMain');
  if (main) {
    const k = itemKey(curItem()), mine = Player.key === k, on = mine && Player.playing;
    if (main.dataset.on !== String(on)) { main.dataset.on = String(on); main.innerHTML = on ? ICON.pause : ICON.play; main.classList.toggle('playing', on); main.setAttribute('aria-label', on ? '일시정지' : '재생'); }
    const bar = $('#pBar'); if (bar) bar.style.width = (mine ? Player.progress() * 100 : 0).toFixed(1) + '%';
    const lp = $('#pLoop'); if (lp) lp.classList.toggle('on', Player.loop);
    const tl = $('#pTime'); if (tl) tl.textContent = mine ? Player.timeLabel() : '';
  }
  $$('.seg [data-act="rate"]').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === Player.rate));
  if (state.step === 0) testUI();
  $$('[data-act="native"]').forEach((b) => {
    const it = getItem(b.dataset.id); const on = !!it && !state.alt && Player.playing && Player.key === shKey(it);
    if (b.dataset.on !== String(on)) { b.dataset.on = String(on); b.innerHTML = on ? `${ICON.stop} 정지` : `${ICON.headphones} 원어민 음성 듣기`; b.classList.toggle('on', on); }
  });
}
function stopAllAudio() {
  trStop(); Player.stop(); clearTimeout(altTimer);
  try { RecAudio.pause(); } catch (e) { /* ignore */ }
  const ids = [state.mineId, state.alt && state.alt.id].filter(Boolean);
  state.mineId = null; state.alt = null;
  ids.forEach(refreshRecArea);
}
function primeRecAudio(url) {
  if (RecAudio.src !== url) RecAudio.src = url;
  RecAudio.muted = true;
  const p = RecAudio.play();
  if (p && p.then) p.then(() => { if (state.alt && state.alt.phase === 'native') RecAudio.pause(); RecAudio.currentTime = 0; RecAudio.muted = false; }).catch(() => { RecAudio.muted = false; });
  else RecAudio.muted = false;
}

/* ---------- 이동 ---------- */
let saveT = null;
function flushSave() { if (saveT) { clearTimeout(saveT); saveT = null; saveProgress(); } }
function goItem(i) {
  const items = state.set.items;
  if (i < 0 || i >= items.length || i === state.itemIdx) return;
  flushSave(); Player.stop();
  state.itemIdx = i; state.progress.ui.itemIdx = i; saveProgress();
  renderStepBody();
  const head = $('.s1-head'); if (head && head.getBoundingClientRect().top < 0) head.scrollIntoView({ behavior: 'smooth' });
}
/* 세트 열기 — id(학생) 또는 세트 객체(선생님 미리보기) */
async function openSet(idOrSet) {
  const raw = typeof idOrSet === 'string' ? getSet(idOrSet) : idOrSet;
  if (!raw) return;
  stopAllAudio();
  const set = await prepareSet(raw);
  state.setId = set.id; state.set = set; state.progress = loadProgressFor(set.id); state.showKor = {};
  const srv = !state.preview && serverSubFor(set.id);
  if (srv && !state.progress.submitted && !redoing(state.progress, srv)) { state.progress.submitted = submittedFromServer(srv); saveProgress(); }
  const c = stats(), P = state.progress;
  let step = P.submitted ? 3 : (Number.isInteger(P.ui.step) ? P.ui.step : 1);
  if (c.hasT && !c.open1) step = 0; // 📝 실전 문제를 먼저
  if (!c.hasT && step === 0) step = 1;
  if (step >= 2 && !c.s1) step = c.open1 ? 1 : 0;
  if (step === 3 && !c.s2 && !P.submitted) step = 2;
  state.step = step;
  state.itemIdx = Math.min(Math.max(0, P.ui.itemIdx || 0), set.items.length - 1);
  state.view = 'study'; saveSession(); render();
  // 📝 다른 기기에서 낸 답안·바뀐 정답으로 다시 매긴 점수 가져오기
  if (c.hasT && !state.preview && Store.mode === 'remote' && !set.sample && !/^sample-/.test(set.id) && Store.testPeek) {
    Store.testPeek(set.id).then((r) => {
      if (!r || state.setId !== set.id) return;
      const T0 = tP(); T0.result = r; T0.answers = Object.assign({}, r.answers || T0.answers); saveProgress();
      refreshChrome(); if (state.step === 0) renderStepBody();
    }).catch(() => {});
  }
  // 📸 과제로 들어왔는데 이 세트를 이미 냈다면 (과제가 나오기 전에 미리 했어도) 그 제출로 과제 기록을 남겨요
  const hw = HWC.get();
  if (srv && hw && hw.set === set.id && !hw.linked && Store.hwLink) {
    HWC.set(Object.assign({}, hw, { linked: true }));
    Store.hwLink(srv.id).then((r) => {
      if (!r) return;
      if (state.setId === set.id && state.progress && state.progress.submitted) { state.progress.submitted.hw = r; saveProgress(); if (state.step === 3) renderStepBody(); }
      if (r.linked) toast(`📸 과제 「${esc(r.titles[0])}」을(를) 이 제출로 <b>${r.late ? '늦게 제출' : '제출'}</b> 처리했어요.`, 3500);
      else if (r.parts && r.parts.length) toast(`📸 과제 「${esc(r.parts[0])}」의 듣기 앱 과제가 이 제출로 체크돼 있어요.`, 3500);
    }).catch(() => { HWC.set(Object.assign({}, hw, { linked: false })); });
  }
}

/* ---------- 학생 버튼 동작 ---------- */
Object.assign(ACTIONS, {
  pickClass(el) { state.login.klass = el.dataset.v; $$('.class-btn').forEach((b) => b.classList.toggle('on', b.dataset.v === state.login.klass)); $('#loginErr').textContent = ''; },
  async enter() {
    const err = (m) => { $('#loginErr').textContent = m; };
    const klass = state.login.klass;
    const name = ($('#inName').value || '').replace(/[|:]/g, '').trim().replace(/\s+/g, ' ');
    const pin = ($('#inPin').value || '').trim();
    if (!klass || !CONFIG.CLASSES.includes(klass)) return err('반/학년을 먼저 골라 주세요.');
    if (name.length < 2) return err('이름을 2글자 이상 입력해 주세요.');
    if (!/^\d{4}$/.test(pin)) return err('PIN 번호는 숫자 4자리예요.');
    const roster = LS.get(KEY.roster, {}), rk = `${klass}|${name}`, h = hashPin(pin);
    if (roster[rk] && roster[rk] !== h) { $('#inPin').value = ''; return err('PIN 번호가 맞지 않아요. 기억나지 않으면 선생님께 말씀해 주세요.'); }
    const first = !roster[rk];
    if (first) { roster[rk] = h; LS.set(KEY.roster, roster); }
    LS.set(KEY.lastClass, klass);
    state.student = { klass, name };
    await loadSets();
    state.view = 'sets'; saveSession(); render();
    toast(first ? `<b>${esc(name)}</b> 학생 등록 완료! PIN 번호를 꼭 기억해 주세요.` : `<b>${esc(name)}</b> 학생, 어서 와요!`);
  },
  openExternal() { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href); },
  async logout() {
    if (guardRec()) return;
    const ok = await confirmModal('학습을 마칠까요?', '지금까지 한 내용은 자동으로 저장되어 있어요. 다음에 같은 이름과 PIN으로 들어오면 이어서 할 수 있어요.', '나가기');
    if (!ok) return;
    flushSave(); stopAllAudio();
    if (Store.mode === 'remote') Auth.clearStudent();
    Object.assign(state, { view: 'login', student: null, setId: null, set: null, progress: null, rl: null });
    saveSession(); render();
  },
  openSet(el, id) { openSet(id); },
  async redoSet() {
    const P = state.progress; if (!P || !P.submitted) return;
    const ok = await confirmModal('이어서 다시 할까요?', '지금까지 쓴 받아쓰기 답과 녹음은 그대로 남아요.<br>빠진 문항·녹음을 채우거나 고친 뒤 <b>다시 제출</b>하면 선생님께 새 제출로 보여요.<br><small>(과제 현황에는 마감 전에 낸 것 중 마지막 제출이 반영돼요)</small>', '다시 하기');
    if (!ok) return;
    P.redoAfter = Math.max(Number(P.submitted.at) || 0, Date.now()); P.submitted = null; P.ui.step = 1; P.ui.itemIdx = 0;
    saveProgress(); state.step = 1; state.itemIdx = 0; render();
    toast('다시 하는 중이에요. 끝나면 3단계에서 <b>다시 제출</b>하세요.', 2600);
  },
  hwBack(el, id, e) { if (guardRec()) { if (e) e.preventDefault(); return; } flushSave(); stopAllAudio(); HWC.clear(); location.href = '/과제/'; },
  async reloadSets() { await loadSets().catch(() => {}); render(); },
  /* 서버 로그인 단계 */
  rlRetry() { state.rl = { step: 'cls' }; render(); },
  async rlCls(el) {
    const rl = state.rl; rl.cls = rl.classes[+el.dataset.v]; rl.loading = true; render();
    try { rl.students = await Store.roster(rl.cls); rl.step = 'name'; } catch (e) { rl.err = e.message || '명단을 불러오지 못했어요.'; }
    rl.loading = false; render();
  },
  rlName(el) { const rl = state.rl; rl.stu = rl.students[+el.dataset.v]; rl.step = 'pin'; render(); setTimeout(() => { const p = $('#rlPin'); if (p) p.focus(); }, 60); },
  rlBack(el) { state.rl.step = el.dataset.v; render(); },
  async rlLogin() {
    const rl = state.rl, err = (m) => { const e = $('#loginErr'); if (e) e.textContent = m; };
    const pin = ($('#rlPin') || {}).value || '', first = !rl.stu.hasPin;
    if (!/^\d{4}$/.test(pin)) return err('숫자 4자리를 넣어 주세요.');
    if (first && pin !== (($('#rlPin2') || {}).value || '')) return err('두 번호가 달라요. 다시 확인해 주세요.');
    const go = $('#rlGo'); if (go) { go.disabled = true; go.textContent = '확인 중…'; }
    try {
      const j = await Store.login(rl.stu.id, pin, first);
      const sid = sidOf(j.token);
      Auth.setStudent({ token: j.token, name: j.name, cls: j.cls, sid });
      state.student = { klass: j.cls, name: j.name, sid }; state.rl = null;
      await loadSets().catch(() => {});
      if (await openHwSet()) return;
      state.view = 'sets'; saveSession(); render();
      toast(`<b>${esc(j.name)}</b> 학생, 어서 와요!`);
    } catch (e) {
      if (e.data && e.data.needSet) { rl.stu.hasPin = false; render(); return; }
      if (go) { go.disabled = false; go.innerHTML = `${first ? '번호 정하고 시작하기' : '학습 시작하기'} ${ICON.chevR}`; }
      $('#rlPin').value = ''; if ($('#rlPin2')) $('#rlPin2').value = '';
      err(e.message || '로그인하지 못했어요.');
    }
  },
  async resetSet(el, id) {
    const ok = await confirmModal('처음부터 다시 할까요?', '이 세트의 받아쓰기 답, 채점 결과, 녹음이 모두 지워져요. (테스트용 기능)', '지우기', 'danger');
    if (!ok) return;
    LS.del(KEY.progress(studentId(), id)); await Store.deleteRecordings(`${studentId()}::${id}::`);
    render(); toast('기록을 지웠어요. 처음부터 다시 해 보세요.');
  },
  async backToSets() {
    if (guardRec()) return;
    flushSave(); stopAllAudio();
    if (state.preview) { endPreview(); return; }
    state.view = 'sets'; state.setId = null; state.set = null; state.progress = null;
    try { await loadSets(); } catch (e) { return; } // 로그인이 풀렸으면 로그인 화면으로 이미 이동함
    saveSession(); render();
  },
  goStep(el) {
    const n = +el.dataset.v; if (n === state.step) return; if (guardRec()) return;
    const c = stats();
    if (n === 0 && !c.hasT) return;
    if (n >= 1 && !c.open1) return toast('먼저 <b>실전 문제</b>를 풀고 답안을 제출해 주세요.');
    if (n >= 2 && !c.s1) return toast(`받아쓰기 <b>${c.items.length - c.checked}문항</b>을 먼저 채점해 주세요.`);
    if (n === 3 && !c.s2) return toast(`필수 쉐도잉 녹음 <b>${c.reqTotal - c.recReq}개</b>를 먼저 완료해 주세요.`);
    flushSave(); stopAllAudio();
    state.step = n; state.progress.ui.step = n; saveProgress();
    refreshChrome(); renderStepBody(); window.scrollTo(0, 0);
  },
  /* 📝 실전 문제 */
  tAns(el) {
    const T0 = tP(); if (T0.result) return;
    const it = getItem(el.dataset.id), v = +el.dataset.v; if (!it || !it.q) return;
    if (T0.answers[it.id] === v) delete T0.answers[it.id]; else T0.answers[it.id] = v; // 같은 번호를 다시 누르면 지워져요
    saveProgress(); tRefreshQ(it); refreshChrome();
  },
  trStart() {
    const T0 = tP(), cfg = testCfgOf(state.set); if (T0.result) return;
    if (T0.heard && cfg.mode === 'exam') return toast('시험처럼 한 번만 들을 수 있어요. 답안을 낸 뒤에 문제마다 다시 들을 수 있어요.');
    stopAllAudio(); if (T0.heard) { T0.heard = false; T0.pos = 0; }
    trPlay(T0.pos || 0);
  },
  trPause() { if (!TestRun.on || TestRun.paused) return; clearTimeout(TestRun.gapT); if (!TestRun.inGap) Player.pause(); TestRun.paused = true; testUI(); },
  trResume() {
    if (!TestRun.on) return ACTIONS.trStart();
    TestRun.paused = false;
    if (TestRun.inGap) { trPlay(TestRun.i + 1); return; }
    const i = TestRun.i, it = testItemsOf(state.set)[i]; trForce1x();
    if (Player.key !== 'test:' + it.id) { trPlay(i); return; }
    Player.play({ once: true, onEnd: () => trAfter(i) }); testUI();
  },
  tqPlay(el, id) {
    const it = getItem(id); if (!it) return; const k = 'tq:' + it.id, T0 = tP();
    if (!T0.result && testCfgOf(state.set).mode === 'exam') return toast('답안을 낸 뒤에 문제마다 다시 들을 수 있어요.');
    if (Player.playing && Player.key === k) { Player.stop(); return; }
    stopAllAudio(); if (!T0.result) trForce1x();
    Player.load(k, srcOf(it)); Player.playFromStart({ once: true });
  },
  tJump(el, id) { const e = $('#tq-' + id); if (!e) return; e.scrollIntoView({ behavior: 'smooth', block: 'center' }); e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash'); },
  tZoom(el, id) { const it = getItem(id); if (!it || !it._img) return; showModal({ title: `${tNo(it)}번 문제 그림`, html: `<img src="${esc(it._img)}" alt="" style="width:100%;height:auto;border-radius:12px;display:block">` }); },
  async tSubmitTest() {
    const T0 = tP(); if (T0.result) return;
    const L = testItemsOf(state.set), miss = L.filter((it) => !(T0.answers[it.id] >= 0)).map(tNo);
    const ok = await confirmModal('답안을 제출할까요?', `${miss.length ? `<b style="color:var(--coral-600)">아직 안 고른 문항: ${miss.join(', ')}</b><br>` : ''}제출하면 바로 채점되고, 답을 바꿀 수 없어요.`, '제출하고 채점하기', 'success');
    if (!ok) return;
    stopAllAudio();
    let res;
    if (tLocalGrade()) res = gradeTestLocal(state.set, T0.answers);
    else {
      const done = busy('채점하는 중이에요…');
      try { res = await Store.testSubmit(state.set.id, T0.answers); }
      catch (e) {
        done();
        if (isRelogin(e)) { forceRelogin('로그인 시간이 끝났어요. 다시 로그인한 뒤 제출해 주세요. (고른 답은 그대로 남아 있어요)'); return; }
        toast(esc(e.message || '채점하지 못했어요.') + '<br>잠시 뒤 다시 제출해 주세요.', 4000); return;
      }
      done();
    }
    T0.result = res; if (res.answers) T0.answers = Object.assign({}, res.answers); saveProgress();
    refreshChrome(); renderStepBody(); window.scrollTo(0, 0);
    toast(`채점 완료! <b>${res.c}/${res.t}</b> 맞았어요. 이제 받아쓰기를 해 봐요.`, 3400);
  },
  goItem(el) { goItem(+el.dataset.v); },
  prevItem() { goItem(state.itemIdx - 1); },
  nextItem() { goItem(state.itemIdx + 1); },
  play() { const it = curItem(); Player.load(itemKey(it), srcOf(it)); Player.toggle(); },
  back() { const it = curItem(); if (Player.key !== itemKey(it)) Player.load(itemKey(it), srcOf(it)); Player.back(); },
  loop() { Player.setLoop(!Player.loop); toast(Player.loop ? '무한 반복 켜짐 — 끝나면 처음부터 다시 들려줘요.' : '무한 반복 꺼짐', 1600); },
  rate(el) { Player.setRate(Number(el.dataset.v)); },
  async check() {
    const it = curItem(), P = state.progress;
    if (P.results[it.id]) return;
    const ans = P.answers[it.id] || {}, type = itemType(it);
    let warn = '';
    if (type === 'full') { if (!(ans.text || '').trim()) warn = '아직 아무것도 쓰지 않았어요.'; }
    else { const n = blankCount(it), filled = (ans.blanks || []).filter((v) => v && v.trim()).length; if (filled < n) warn = `빈칸 ${n - filled}개가 비어 있어요.`; }
    if (warn) { const ok = await confirmModal('그래도 채점할까요?', `${warn}<br>채점하면 답을 고칠 수 없어요.`, '채점하기'); if (!ok) return; }
    const res = type === 'full' ? Grader.gradeFull(Grader.plain(it.script), ans.text || '') : Grader.gradeBlanks(it.script, ans.blanks || []);
    res.at = Date.now();
    P.results[it.id] = res; saveProgress();
    refreshChrome(); renderStepBody();
    if (stats().s1) toast('받아쓰기를 모두 마쳤어요! 이제 쉐도잉을 해 볼까요?', 3200);
    const r = $('#result'); if (r) setTimeout(() => r.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  },
  toggleKor(el, id) { state.showKor[id] = !state.showKor[id]; const w = $('#kor-' + id); if (w) w.innerHTML = korHTML(getItem(id)); },
  native(el, id) {
    const it = getItem(id); const k = shKey(it);
    if (Player.playing && Player.key === k && !state.alt) { Player.stop(); return; }
    stopAllAudio(); Player.load(k, shadowSrcOf(it)); Player.playFromStart({ once: true });
  },
  async recStart(el, id) {
    if (state.recordingId || state.progress.submitted) return;
    if (!Recorder.isSupported()) return showRecUnsupported();
    stopAllAudio();
    try { RecAudio.removeAttribute('src'); RecAudio.load(); } catch (e) { /* ignore */ }
    state.recordingId = id; refreshAllRecAreas();
    const waiting = () => state.recordingId === id && !Recorder.isLive();
    const hintT = setTimeout(() => {
      if (!waiting()) return;
      const w = $('#rw-' + id); if (w) w.classList.remove('hidden');
      const t = $('#rt-' + id); if (t) t.textContent = '허용 대기';
    }, 2000);
    const giveUpT = setTimeout(async () => {
      if (!waiting()) return;
      await ACTIONS.recStop(null, id, { silent: true });
      handleMicError({ name: 'MicTimeout' }, id);
    }, CONFIG.MIC_WAIT_SEC * 1000);
    try {
      await Recorder.start({
        canvas: $('#wave-' + id),
        onTick: (s) => { const t = $('#rt-' + id); if (t) t.textContent = fmtTime(s); },
        onLimit: () => { toast(`최대 ${CONFIG.MAX_RECORD_SEC}초까지 녹음할 수 있어요. 자동으로 정지했어요.`); ACTIONS.recStop(null, id); },
        onReady: () => {
          clearTimeout(hintT); clearTimeout(giveUpT);
          const w = $('#rw-' + id); if (w) w.classList.add('hidden');
          const t = $('#rt-' + id); if (t) t.textContent = '0:00';
          const b = $('#rs-' + id); if (b) b.innerHTML = `${ICON.stop} 녹음 정지`;
        },
      });
    } catch (err) {
      clearTimeout(hintT); clearTimeout(giveUpT);
      if (err && err.name === 'RecCancelled') return;
      console.warn('mic error', err);
      if (state.recordingId === id) state.recordingId = null;
      refreshAllRecAreas();
      handleMicError(err, id);
    }
  },
  async recStop(el, id, opts = {}) {
    id = id || state.recordingId;
    if (!id || state.recordingId !== id || ACTIONS._stopping) return;
    ACTIONS._stopping = true;
    try {
      const res = await Recorder.stop();
      state.recordingId = null;
      if (!res) { refreshAllRecAreas(); if (!opts.silent) toast('마이크가 켜지기 전이라 녹음을 취소했어요. 이전 녹음은 그대로 있어요.'); return; }
      if (!res.blob.size || res.duration < CONFIG.MIN_RECORD_SEC) { refreshAllRecAreas(); toast('녹음이 너무 짧아요. 다시 녹음해 주세요.'); return; }
      const persisted = await saveRecording(id, res);
      refreshAllRecAreas(); refreshStep2Meta();
      toast(persisted ? '녹음이 저장됐어요. 내 녹음을 들어 보세요!' : '녹음은 됐지만 이 기기에 오래 저장되지 않을 수 있어요. 새로고침하지 마세요.');
    } finally { ACTIONS._stopping = false; }
  },
  mine(el, id) {
    if (state.mineId === id) { stopAllAudio(); return; }
    const url = Store.cachedUrl(recKey(id));
    if (!url) { toast('녹음을 불러오는 중이에요. 잠시 후 다시 눌러 주세요.'); ensureRecUrls(); return; }
    stopAllAudio();
    RecAudio.muted = false; RecAudio.src = url;
    state.mineId = id; refreshRecArea(id);
    RecAudio.play().catch(() => { state.mineId = null; refreshRecArea(id); toast('녹음을 재생하지 못했어요. 다시 눌러 주세요.'); });
  },
  alt(el, id) {
    if (state.alt && state.alt.id === id) { stopAllAudio(); return; }
    const url = Store.cachedUrl(recKey(id));
    if (!url) { toast('녹음을 불러오는 중이에요. 잠시 후 다시 눌러 주세요.'); ensureRecUrls(); return; }
    stopAllAudio();
    const it = getItem(id);
    state.alt = { id, phase: 'native' }; refreshRecArea(id);
    primeRecAudio(url);
    Player.load(shKey(it), shadowSrcOf(it));
    Player.playFromStart({ once: true, onEnd: () => {
      if (!state.alt || state.alt.id !== id) return;
      state.alt.phase = 'mine'; refreshRecArea(id);
      altTimer = setTimeout(() => {
        if (!state.alt || state.alt.id !== id) return;
        RecAudio.muted = false;
        if (RecAudio.src !== url) RecAudio.src = url;
        try { RecAudio.currentTime = 0; } catch (e) { /* ignore */ }
        RecAudio.play().catch(() => { state.alt = null; refreshRecArea(id); toast('내 녹음을 이어서 재생하지 못했어요. [내 녹음 다시 듣기]를 눌러 주세요.'); });
      }, 450);
    } });
    updateAudioUI();
  },
  async submit() {
    const c = stats();
    if (!(c.s1 && c.s2) || state.progress.submitted) return;
    if (state.preview) { toast('미리보기에서는 제출되지 않아요. 학생 화면 흐름만 확인해 보세요.'); return; }
    const ok = await confirmModal('선생님께 제출할까요?', '제출하면 받아쓰기 답과 녹음을 더 이상 바꿀 수 없어요.', '제출하기', 'success');
    if (!ok) return;
    stopAllAudio(); flushSave();
    const done = busy('과제를 제출하는 중이에요…');
    try {
      const payload = buildSubmission();
      const r = await Store.submit(payload, (m) => done.update(m)) || {};
      state.progress.submitted = {
        at: r.submittedAt || payload.submittedAt, no: r.no || payload.no, avg: r.avgScore != null ? r.avgScore : payload.avgScore,
        recCount: r.recCount != null ? r.recCount : payload.recordings.length, reqDone: r.reqDone != null ? r.reqDone : payload.reqDone, reqTotal: r.reqTotal != null ? r.reqTotal : payload.reqTotal,
        hw: r.hw || null,
        test: r.test || (payload.test ? { c: payload.test.c, t: payload.test.t, sc: payload.test.sc } : null),
      };
      if (r.hw && r.hw.linked && HWC.is(state.setId)) HWC.set(Object.assign({}, HWC.get(), { linked: true }));
      state.progress.ui.step = 3; saveProgress();
      if (Store.mode === 'remote') state.mySubs = await Store.mySubmissions().catch(() => state.mySubs);
    } catch (e) {
      console.error(e); done();
      if (isRelogin(e)) { forceRelogin('로그인 시간이 끝났어요. 다시 로그인한 뒤 제출해 주세요. (푼 내용은 그대로 남아 있어요)'); return; }
      toast(esc(e.message || '제출하지 못했어요.') + '<br>잠시 뒤 다시 제출해 주세요.', 4000); return;
    }
    done(); state.step = 3; refreshChrome(); renderStepBody(); window.scrollTo(0, 0);
  },
});
