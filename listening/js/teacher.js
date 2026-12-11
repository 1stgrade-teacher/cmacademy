'use strict';
/* ================================================================
   선생님 대시보드 (teacher.js) — 학습 세트 만들기 · 제출 현황
   ================================================================ */
const T = {
  tab: 'sets', mode: 'list', draft: null, dirty: false, subId: null, impText: '', impItems: null,
  filter: { cls: '', set: '', period: 'all', date: '' },
  sets: [], subs: [], masterUrl: '',
};
const MasterAudio = new Audio(); MasterAudio.preload = 'auto';
const SegAudio = new Audio();
let segWatch = null, mpRaf = 0;

/* ---------- 들어가기 · 나가기 ---------- */
async function tLoad() {
  try {
    T.sets = await Store.listSets({ teacher: true }); T.subs = await Store.listSubmissions();
    if (!T.classes) T.classes = await Store.classes().catch(() => CONFIG.CLASSES);
    T.err = '';
  } catch (e) {
    if (e.status === 401) { Auth.clearTeacher(); T.err = '선생님 코드가 더 이상 맞지 않아요. 다시 로그인해 주세요.'; }
    else T.err = e.message || '불러오지 못했어요.';
    T.sets = T.sets || []; T.subs = T.subs || [];
  }
}
const recCountOf = (s) => (s.recordings ? s.recordings.length : s.recCount || 0);
async function openTeacher() {
  stopAllAudio();
  state.view = 'teacher'; T.mode = T.mode === 'edit' && T.draft ? 'edit' : 'list';
  await tLoad(); saveSession(); render();
}
function tStopAudio() { try { MasterAudio.pause(); SegAudio.pause(); } catch (e) { /* ignore */ } clearInterval(segWatch); }
async function tConfirmLeave() {
  if (!T.dirty) return true;
  return confirmModal('저장하지 않고 나갈까요?', '고친 내용이 아직 저장되지 않았어요.', '저장 안 하고 나가기', 'danger');
}
function tRender(keepScroll = true) {
  const y = window.scrollY; $('#app').innerHTML = teacherHTML(); afterTeacherRender();
  if (keepScroll) window.scrollTo(0, y);
}
function markDirty() { T.dirty = true; const s = $('#edState'); if (s) s.textContent = '저장하지 않은 변경 사항이 있어요'; }

/* ---------- 화면 ---------- */
function teacherHTML() {
  let body;
  if (T.mode === 'edit') body = tEditorHTML();
  else if (T.mode === 'detail') body = tSubDetailHTML();
  else body = `<div class="t-tabs">
      <button class="t-tab ${T.tab === 'sets' ? 'on' : ''}" data-act="tTab" data-v="sets">${ICON.book} 학습 세트</button>
      <button class="t-tab ${T.tab === 'subs' ? 'on' : ''}" data-act="tTab" data-v="subs">${ICON.list} 제출 현황 <span class="badge badge-prog">${T.subs.length}</span></button>
    </div>${T.tab === 'sets' ? tSetsHTML() : tSubsHTML()}`;
  return `<header class="topbar"><div class="wrap wide topbar-row">
      <div class="brand"><span class="brand-mark">${ICON.key}</span><span class="brand-name">선생님 대시보드</span></div>
      <div class="spacer"></div>
      ${Store.mode === 'remote' || Store.serverAuth ? `<span class="chip hide-sm">${ICON.user}${esc((T.me && T.me.name) || Auth.teacherName() || '선생님')}</span><button class="btn btn-outline btn-sm hide-sm" data-act="tLogout">로그아웃</button>` : ''}
      <button class="btn btn-outline btn-sm" data-act="tExit">${ICON.chevL} 학생 화면으로</button>
    </div></header>
    <main class="wrap wide tpage">${body}</main>`;
}
function afterTeacherRender() {
  if (T.mode === 'edit') tEditorAfter();
  if (T.mode === 'detail') tDetailAfter();
}

/* ---------- 학습 세트 목록 ---------- */
function tSetsHTML() {
  const rows = T.sets.map((s) => {
    const req = s.items.filter((i) => i.shadowing).length;
    const cls = s.classes && s.classes.length ? s.classes.join(' · ') : '전체 반';
    const pub = s.published !== false;
    const subN = T.subs.filter((x) => x.setId === s.id).length;
    const audioN = s.items.filter((i) => i.audio && i.audio.src && i.audio.src !== 'tts').length;
    return `<article class="card tset">
      <div class="tset-main">
        <div class="tset-title">${esc(s.title)} ${s.sample ? '<span class="badge badge-gray">샘플</span>' : ''}</div>
        <div class="set-meta"><span class="badge badge-type">${s.items.length}문항</span>${testItemsOf(s).length ? `<span class="badge badge-test">📝 실전 문제 ${testItemsOf(s).length}</span>` : ''}<span class="badge badge-req">쉐도잉 필수 ${req}</span>
          <span class="badge badge-gray">${esc(cls)}</span>${audioN ? `<span class="badge badge-gray">MP3 ${audioN}문항</span>` : '<span class="badge badge-tts">TTS 음성</span>'}
          ${pub ? '<span class="badge badge-done">학생에게 공개</span>' : '<span class="badge badge-opt">숨김</span>'}<span class="badge badge-prog">제출 ${subN}건</span></div>
        ${s.updatedAt ? `<div class="muted small" style="margin-top:6px">마지막 수정 ${fmtDate(s.updatedAt)}</div>` : ''}
      </div>
      <div class="tset-acts">
        ${s.sample ? `<button class="btn btn-sm btn-soft" data-act="tCopy" data-id="${esc(s.id)}">${ICON.copy} 복사해서 수정</button>`
          : `<button class="btn btn-sm btn-soft" data-act="tEdit" data-id="${esc(s.id)}">${ICON.edit} 수정</button><button class="btn btn-sm btn-outline" data-act="tCopy" data-id="${esc(s.id)}">${ICON.copy} 복제</button>`}
        <button class="btn btn-sm btn-outline" data-act="tPub" data-id="${esc(s.id)}">${pub ? ICON.eyeOff + ' 숨기기' : ICON.eye + ' 공개하기'}</button>
        ${s.sample ? '' : `<button class="btn btn-sm btn-danger" data-act="tDel" data-id="${esc(s.id)}">${ICON.trash} 삭제</button>`}
      </div>
    </article>`;
  }).join('');
  return `<div class="t-head"><div><h1 class="h1">학습 세트</h1><p class="muted">세트를 만들고, 학생에게 보일 반과 공개 여부를 정해요.</p></div>
    <div class="up-row" style="margin:0">${Store.mode === 'remote' ? `<button class="btn btn-outline" data-act="tCheck">${ICON.info} 연결 점검</button>` : ''}<button class="btn btn-primary btn-lg" data-act="tNew">${ICON.plus} 새 세트 만들기</button></div></div>
    ${T.err ? `<div class="notice">${ICON.alert}<div><b>${esc(T.err)}</b></div></div>` : ''}
    ${Store.mode === 'local' ? `<div class="notice"${Store.offline ? ' style="background:#FFF1EE;border-color:#F8C9BE;color:#9A3412"' : ''}>${Store.offline ? ICON.alert : ICON.info}<div><b>${Store.offline ? '서버에 연결되지 않았어요 — 지금은 세트를 저장할 수 없어요.' : '지금은 이 기기에만 저장돼요.'}</b> ${esc(Store.serverNote || '')}</div></div>` : `<div class="notice" style="background:var(--emerald-50);border-color:var(--emerald-100);color:#0B5F44">${ICON.check}<div><b>서버에 저장돼요.</b> 저장한 세트는 공개한 반의 모든 학생 기기에 보여요.</div></div>`}
    ${tPendingHTML()}
    <div class="tset-list">${rows || '<div class="card empty">아직 세트가 없어요. [새 세트 만들기]를 눌러 시작하세요.</div>'}</div>
    ${CONFIG.TEST_MODE && Store.mode === 'local' ? `<div class="page-foot"><button class="btn-text" data-act="tWipe">${ICON.trash} 이 기기의 테스트 기록 전체 삭제</button></div>` : ''}`;
}

/* ---------- 세트 편집기 ---------- */
/* ---------- 이 기기에만 저장된 세트 → 서버로 옮기기 (서버 저장소 연결 전·연결이 끊겼을 때 만든 세트) ---------- */
const MIGRATED = 'lss:migrated';
function tPending() {
  if (Store.mode !== 'remote') return [];
  const onServer = new Set((T.sets || []).map((s) => s.id)), done = new Set(LS.get(MIGRATED, []));
  return LS.get(KEY.sets, []).filter((s) => s && s.id && !onServer.has(s.id) && !done.has(s.id));
}
function tPendingHTML() {
  const L = tPending(); if (!L.length) return '';
  return `<div class="notice" style="background:#FFF8EC;border-color:#F3D9A8;color:#6B4600">${ICON.alert}<div><b>이 기기에만 저장된 세트가 ${L.length}개 있어요.</b> 서버 연결 전에 만들어서 학생들에게 안 보이는 세트예요.
    <div style="margin:6px 0">${L.map((s) => `「${esc(s.title || '(제목 없음)')}」 ${(s.items || []).length}문항`).join(' · ')}</div>
    <button class="btn btn-primary btn-sm" data-act="tMigrate">서버로 옮기기</button> <button class="btn-text" data-act="tMigrateSkip">이 기기 목록에서 숨기기</button></div></div>`;
}
async function tUpLocalAudio(key, setId) {
  if (!key || !/^aud::/.test(key)) return null;
  const r = await BlobDB.get(key); if (!r || !r.blob) return null;
  const f = new File([r.blob], r.name || 'audio.mp3', { type: r.type || r.blob.type || 'audio/mpeg' });
  return Store.putAudio(f, setId);
}
/* 문항별 MP3 파일 이름 → 문항 번호
   ① 「3번」·「No.3」·「Q3」처럼 번호 표시가 있으면 그 숫자
   ② 아니면 회차(11회)·연도(2024)·음질(128k) 같은 숫자는 빼고, 여러 파일에서 서로 달라지는 자리의 숫자
   ③ 그래도 모르면 남은 숫자 중 마지막 */
function mp3Numbers(names) {
  const toks = names.map((nm) => {
    const b = nm.replace(/\.[^.]+$/, '').normalize('NFC');
    const m = /(\d{1,3})\s*번/.exec(b) || /(?:no|num|q|문항|문제)\.?\s*[_-]?\s*(\d{1,3})(?!\d)/i.exec(b);
    if (m) return { pick: +m[1], nums: [] };
    const nums = []; const re = /\d+/g; let x;
    while ((x = re.exec(b))) {
      const after = b.slice(x.index + x[0].length, x.index + x[0].length + 4), before = b.slice(Math.max(0, x.index - 1), x.index);
      if (/^\s*(회|차|년|학년|월|일|강|과|단원|k|kb|kbps|hz|bit)/i.test(after) || x[0].length >= 4 || /[a-z]$/i.test(before) && /^\s*k/i.test(after)) continue;
      nums.push(+x[0]);
    }
    return { pick: null, nums };
  });
  const same = toks.filter((t) => t.pick == null);
  let col = -1;
  if (same.length >= 2 && same.every((t) => t.nums.length === same[0].nums.length) && same[0].nums.length) {
    const vary = same[0].nums.map((_, c) => new Set(same.map((t) => t.nums[c])).size > 1);
    if (vary.filter(Boolean).length === 1) col = vary.indexOf(true);
  }
  return toks.map((t) => (t.pick != null ? t.pick : t.nums.length ? (col >= 0 ? t.nums[col] : t.nums[t.nums.length - 1]) : NaN));
}
function newItem(extra = {}) { return Object.assign({ id: uid(), type: 'full', script: '', korean: '', shadowing: false, audio: { src: 'tts' }, shadowLine: -1 }, extra); }
function tNewDraft() { return { id: 'set-' + uid(), title: '', description: '', classes: [], published: true, master: null, items: [newItem()], test: { mode: 'exam', gap: 4 }, _new: true }; }
const newQ = () => ({ text: '', img: null, n: 5, opts: [], ans: -1, pt: 1, ty: '', exp: '' });
function normalizeItem(it) {
  const x = Object.assign(newItem(), JSON.parse(JSON.stringify(it)));
  if (!x.audio) x.audio = { src: 'tts' };
  if (!(x.shadowLine >= 0)) x.shadowLine = -1;
  delete x._url; delete x.audioUrl; delete x.no;
  return x;
}
function tEditorHTML() {
  const d = T.draft;
  return `
  <div class="t-head"><div><button class="btn-text" data-act="tBack">${ICON.chevL} 세트 목록</button><h1 class="h1">${d._new ? '새 세트 만들기' : '세트 수정'}</h1></div></div>
  <section class="card ed-sec">
    <h2 class="h3">1. 기본 정보</h2>
    <label class="f-label" for="edTitle">세트 제목 *</label>
    <input class="input" id="edTitle" data-f="title" value="${esc(d.title)}" placeholder="예) 중2 듣기 모의고사 1회" maxlength="60">
    <label class="f-label" for="edDesc">설명 <span class="muted small">(선택)</span></label>
    <input class="input" id="edDesc" data-f="description" value="${esc(d.description || '')}" placeholder="예) 3월 영어듣기능력평가" maxlength="80">
    <label class="f-label">공개할 반</label>
    <div class="chips" id="edClasses">${tClassChips()}</div>
    <label class="check-row"><input type="checkbox" data-f="published" ${d.published !== false ? 'checked' : ''}> 저장하면 학생에게 공개하기</label>
  </section>
  <section class="card ed-sec" id="edImport">${tImportHTML()}</section>
  <section class="card ed-sec" id="edAudio">${tAudioSecHTML()}</section>
  <section class="card ed-sec" id="edTest">${tTestSecHTML()}</section>
  <datalist id="qTypes">${['그림 정보', '목적', '심정', '장소', '관계', '직업', '할 일', '부탁한 일', '이유', '숫자 정보', '언급되지 않은 것', '내용 일치', '주제', '의도', '적절한 응답', '상황에 맞는 말', '어색한 대화', '세부 정보'].map((x) => `<option value="${x}">`).join('')}</datalist>
  ${d.master ? tMasterBarHTML() : ''}
  <div id="edItems">${d.items.map(tItemHTML).join('')}</div>
  <button class="btn btn-outline btn-lg btn-block" data-act="tAddItem">${ICON.plus} 문항 추가</button>
  <div class="ed-savebar"><div class="wrap wide ed-savebar-in">
    <span class="ed-state" id="edState">${T.dirty ? '저장하지 않은 변경 사항이 있어요' : ''}</span><div class="spacer"></div>
    <button class="btn btn-outline" data-act="tPreview">${ICON.eye} 학생 화면으로 미리보기</button>
    <button class="btn btn-primary" data-act="tSave">${ICON.check} 저장</button>
  </div></div>`;
}
function tClassChips() {
  const d = T.draft, all = !d.classes || !d.classes.length;
  return `<button class="chip-btn ${all ? 'on' : ''}" data-act="tCls" data-v="">전체 반</button>` +
    [...new Set([...(T.classes || CONFIG.CLASSES), ...(d.classes || [])])].map((c) => `<button class="chip-btn ${!all && d.classes.includes(c) ? 'on' : ''}" data-act="tCls" data-v="${esc(c)}">${esc(c)}</button>`).join('');
}
function tImportHTML() {
  const list = T.impItems;
  return `<h2 class="h3">2. 스크립트 한꺼번에 넣기 <span class="muted small">(선택)</span></h2>
    <p class="muted small" style="margin:0">한글 파일 내용을 복사해 붙여넣거나 PDF를 불러오면, 번호(1. 2. 3. …)를 기준으로 문항을 나눠 드려요. 한글 줄은 해석 칸으로 들어가요.</p>
    <textarea class="input ta" id="impText" rows="5" placeholder="여기에 스크립트를 붙여넣으세요&#10;예)&#10;1.&#10;M: Hi, Jane. What are you doing?&#10;W: I'm making a card for my mom.">${esc(T.impText)}</textarea>
    <div class="up-row">
      <label class="btn btn-outline">${ICON.file} PDF 불러오기<input type="file" accept="application/pdf,.pdf" hidden data-chg="tPdf"></label>
      <button class="btn btn-soft" data-act="tParse">${ICON.wand} 문항으로 나눠 보기</button>
    </div>
    ${list ? (list.length ? `<div class="imp-list">${list.map((x) => `<div class="imp-item"><b>${x.no}번</b><div><div class="eng">${fmtScript(x.script)}</div>${x.korean ? `<div class="kor">${esc(x.korean)}</div>` : ''}</div></div>`).join('')}</div>
      <p class="hint">${list.length}개 문항을 찾았어요. 잘 나뉘었는지 확인한 뒤 아래 버튼을 누르세요.</p>
      <div class="up-row">${T.draft.items.some((i) => i.script.trim()) ? `<button class="btn btn-primary" data-act="tImport" data-v="append">${ICON.plus} 기존 문항 뒤에 추가</button><button class="btn btn-outline" data-act="tImport" data-v="replace">기존 문항을 이걸로 바꾸기</button>` : `<button class="btn btn-primary" data-act="tImport" data-v="replace">${ICON.check} 이대로 문항 만들기</button>`}</div>`
      : `<p class="hint" style="color:var(--coral-600)">문항 번호를 찾지 못했어요. 각 문항 앞에 1. 2. 3. 처럼 번호가 있는지 확인해 주세요.</p>`) : ''}`;
}
function tAudioSecHTML() {
  const d = T.draft;
  return `<h2 class="h3">3. 음성 파일 <span class="muted small">(없으면 브라우저 음성 TTS로 대신 읽어요)</span></h2>
    <div class="up-row">
      <label class="btn btn-outline">${ICON.upload} 문항별 MP3 여러 개 올리기<input type="file" multiple accept="audio/*,.mp3,.m4a,.wav" hidden data-chg="tBulk"></label>
      <label class="btn btn-outline">${ICON.upload} 1회분 MP3 하나 올리기<input type="file" accept="audio/*,.mp3,.m4a,.wav" hidden data-chg="tMaster"></label>
    </div>
    <p class="hint">문항별 MP3는 파일 이름의 마지막 번호(01.mp3, 3번.mp3 …)를 보고 같은 번호 문항에 연결해요.</p>
    ${d.master ? `<div class="master-info">${ICON.headphones}<span>1회분 파일: <b>${esc(d.master.name)}</b></span><div class="spacer"></div>
        <button class="btn btn-sm btn-primary" data-act="tAuto">${ICON.wand} 쉬는 구간으로 자동 나누기</button>
        <button class="btn btn-sm btn-outline" data-act="tMasterDel">파일 빼기</button></div>
      <p class="hint">아래 재생 막대로 들으면서, 각 문항의 <b>[← 지금 위치]</b> 버튼으로 시작·끝을 맞추면 돼요.</p>` : ''}`;
}
function tMasterBarHTML() {
  return `<div class="master-bar" id="masterBar">
    <span class="lbl">1회분</span>
    <button class="mp-btn" data-act="tMP" id="mpBtn" aria-label="재생">${ICON.play}</button>
    <button class="btn btn-sm btn-outline" data-act="tMSeek" data-v="-3">-3초</button>
    <input type="range" id="mpRange" min="0" max="1000" value="0" aria-label="재생 위치">
    <button class="btn btn-sm btn-outline" data-act="tMSeek" data-v="3">+3초</button>
    <span class="tnum" id="mpTime">0:00.0</span>
  </div>`;
}
function tItemHTML(it, i) {
  const n = T.draft.items.length, type = it.type || 'full', lines = scriptLines(it.script), a = it.audio || { src: 'tts' };
  const modes = [['tts', 'TTS'], ['file', '문항별 MP3'], ['master', '1회분 구간']];
  return `<article class="card ed-item" id="ei-${i}">
    <div class="ei-head"><span class="qno">문항 ${i + 1}</span>
      <div class="seg seg-sm">${['full', 'blank'].map((t) => `<button data-act="tType" data-i="${i}" data-v="${t}" class="${type === t ? 'on' : ''}">${t === 'full' ? 'A 전체 받아쓰기' : 'B 빈칸 채우기'}</button>`).join('')}</div>
      <div class="spacer"></div>
      <button class="icon-btn sm" data-act="tMove" data-i="${i}" data-v="-1" ${i === 0 ? 'disabled' : ''} aria-label="위로">${ICON.up}</button>
      <button class="icon-btn sm" data-act="tMove" data-i="${i}" data-v="1" ${i === n - 1 ? 'disabled' : ''} aria-label="아래로">${ICON.down}</button>
      <button class="icon-btn sm danger" data-act="tDelItem" data-i="${i}" aria-label="문항 삭제">${ICON.trash}</button>
    </div>
    <label class="f-label">영어 스크립트 * <span class="muted small">대화문은 한 줄에 한 사람씩 (예: M: Hello.)</span></label>
    <textarea class="input ta" data-f="item.script" data-i="${i}" rows="${Math.min(10, Math.max(2, lines.length + 1))}" placeholder="예) Excuse me, could you tell me where the station is?">${esc(it.script)}</textarea>
    <div id="eb-${i}">${type === 'blank' ? tBlankPickHTML(it, i) : ''}</div>
    <label class="f-label">한글 해석 <span class="muted small">(대화문은 줄마다 쓰면 쉐도잉 문장의 해석만 따로 보여 줘요)</span></label>
    <textarea class="input ta" data-f="item.korean" data-i="${i}" rows="${Math.min(8, Math.max(2, (it.korean || '').split('\n').length + 1))}">${esc(it.korean || '')}</textarea>
    <div class="ei-sub"><div class="ei-sub-title">${ICON.headphones} 음성</div>
      <div class="seg seg-sm">${modes.map(([m, l]) => `<button data-act="tAMode" data-i="${i}" data-v="${m}" class="${a.src === m ? 'on' : ''}" ${m === 'master' && !T.draft.master ? 'disabled' : ''}>${l}</button>`).join('')}</div>
      <div id="ea-${i}">${tItemAudioHTML(it, i)}</div>
    </div>
    <div id="eq-${i}">${tQHTML(it, i)}</div>
    <div class="ei-sub"><label class="check-row" style="margin-top:0"><input type="checkbox" data-f="item.shadowing" data-i="${i}" ${it.shadowing ? 'checked' : ''}> <b>쉐도잉 필수 문장</b> <span class="muted small">(체크하면 학생이 꼭 녹음해야 제출할 수 있어요)</span></label>
      <div id="es-${i}">${tShadowHTML(it, i)}</div>
    </div>
  </article>`;
}
/* ---------- 📝 실전 문제 (문항마다 발문 · 그림 · 보기 · 정답) ---------- */
function tQHTML(it, i) {
  const q = it.q;
  if (!q) return `<div class="ei-sub ei-q"><div class="ei-q-off"><span class="ei-sub-title" style="margin:0">📝 실전 문제</span><button class="btn btn-sm btn-outline" data-act="tQOn" data-i="${i}">${ICON.plus} 객관식 문제 넣기</button><span class="muted small">받아쓰기 전에 시험지처럼 풀어요 (발문 · 그림 · 보기 · 정답)</span></div></div>`;
  const n = q.n || 5;
  return `<div class="ei-sub ei-q"><div class="ei-sub-title">📝 실전 문제 <span class="muted small">(받아쓰기 전에 시험지처럼 풀어요)</span><span class="spacer"></span><button class="btn-text" data-act="tQOff" data-i="${i}">문제 빼기</button></div>
    <label class="f-label" style="margin-top:4px">발문</label>
    <textarea class="input ta" data-f="item.q.text" data-i="${i}" rows="2" placeholder="예) 대화를 듣고, 여자가 장래에 되고 싶은 직업으로 가장 적절한 것을 고르시오.">${esc(q.text || '')}</textarea>
    <div class="q-img-zone" tabindex="0" data-qimg="${i}">${tQImgInner(it, i)}</div>
    <div class="q-meta"><span class="f-label" style="margin:0">보기 수</span><div class="seg seg-sm">${[4, 5].map((k) => `<button data-act="tQN" data-i="${i}" data-v="${k}" class="${n === k ? 'on' : ''}">${k}개</button>`).join('')}</div>
      <label class="q-lab">배점 <input class="input sm tnum" data-f="item.q.pt" data-i="${i}" value="${esc(String(q.pt ?? 1))}" inputmode="decimal" style="width:64px"> 점</label>
      <label class="q-lab">유형 <input class="input sm" data-f="item.q.ty" data-i="${i}" value="${esc(q.ty || '')}" list="qTypes" placeholder="(선택)" style="width:140px"></label></div>
    <div class="f-label">보기와 정답 <span class="muted small">(그림으로 된 보기면 글은 비워 두세요 · <b>정답은 동그라미</b>를 눌러요)</span></div>
    <div class="q-opts">${Array.from({ length: n }, (_, k) => `<div class="q-opt"><button class="q-ans ${q.ans === k ? 'on' : ''}" data-act="tQAns" data-i="${i}" data-v="${k}" aria-label="${k + 1}번을 정답으로">${CIRCLED[k]}</button><input class="input sm" data-f="item.q.opt.${k}" data-i="${i}" value="${esc((q.opts || [])[k] || '')}" placeholder="보기 ${k + 1} (비워 두면 번호만)"></div>`).join('')}</div>
    <p class="hint" style="margin:4px 0 0" id="qah-${i}">${tQAnsHint(q)}</p>
    <label class="f-label">해설 <span class="muted small">(선택 · 채점 뒤 학생에게 보여요)</span></label>
    <textarea class="input ta" data-f="item.q.exp" data-i="${i}" rows="2">${esc(q.exp || '')}</textarea>
  </div>`;
}
const tQAnsHint = (q) => (q.ans >= 0 ? `정답 <b>${CIRCLED[q.ans]}</b>` : '<span style="color:var(--coral-600)">아직 정답을 안 골랐어요 — 정답이 없는 문제는 채점에서 빠져요</span>');
function tQImgInner(it, i) {
  const q = it.q || {};
  if (q.img && q.img.key) return `<div class="q-img-has"><img id="qimg-${i}" data-key="${esc(q.img.key)}" alt="문제 그림"><div class="q-img-act"><label class="btn btn-sm btn-outline">${ICON.upload} 바꾸기<input type="file" accept="image/*" hidden data-chg="tQImg" data-i="${i}"></label><button class="btn btn-sm btn-outline" data-act="tQImgDel" data-i="${i}">${ICON.trash} 빼기</button><span class="muted small">여기를 누르고 Ctrl+V로 바꿔도 돼요</span></div></div>`;
  return `<label class="q-img-empty">🖼 <b>그림 넣기</b> <span class="muted small">(선택) — 눌러서 고르기 · 여기를 누른 뒤 <b>Ctrl+V</b>로 붙여넣기 · 끌어다 놓기</span><input type="file" accept="image/*" hidden data-chg="tQImg" data-i="${i}"></label>`;
}
async function tFillQImg(i) { const el = $('#qimg-' + i); if (!el || !el.dataset.key) return; const u = await Store.audioUrl(el.dataset.key); if (u && el.isConnected) el.src = u; }
function tRenderQ(i) { const e = $('#eq-' + i); if (!e) return; e.innerHTML = tQHTML(T.draft.items[i], i); tFillQImg(i); }
/* 큰 그림은 1600px · 1.5MB 안으로 줄여서 올려요 */
async function shrinkImage(file) {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type || '')) return file;
  try {
    const bmp = await createImageBitmap(file), m = Math.max(bmp.width, bmp.height), sc = Math.min(1, 1600 / m);
    if (sc === 1 && file.size < 1.5e6) return file;
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const png = /png/i.test(file.type) && c.width * c.height < 1.2e6, blob = await new Promise((ok) => c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.88));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name || 'image').replace(/\.[^.]+$/, '') + (png ? '.png' : '.jpg'), { type: blob.type });
  } catch (e) { return file; }
}
async function tQUpload(i, file) {
  const d = T.draft, it = d && d.items[i]; if (!it) return;
  if (!file || !/^image\//.test(file.type || '')) return toast('그림 파일(PNG · JPG)만 넣을 수 있어요.');
  if (!it.q) it.q = newQ();
  const done = busy('그림을 올리는 중이에요…');
  try { const r = await Store.putImage(await shrinkImage(file), d.id); it.q.img = { key: r.key, name: r.name }; }
  catch (e) { console.error(e); done(); return toast(esc(e.message || '그림을 올리지 못했어요.')); }
  done(); markDirty(); tRenderQ(i); tRefreshTestSec();
}
/* 붙여넣기(Ctrl+V) · 끌어다 놓기: 마지막으로 누른 그림 칸에 */
let qImgTarget = -1;
document.addEventListener('focusin', (e) => { const z = e.target.closest && e.target.closest('[data-qimg]'); if (z) qImgTarget = +z.dataset.qimg; });
document.addEventListener('paste', (e) => {
  if (state.view !== 'teacher' || T.mode !== 'edit' || !T.draft) return;
  const z = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-qimg]');
  if (!z) return;
  const f = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
  if (!f) return toast('복사한 그림이 없어요. 그림을 복사(Ctrl+C)한 뒤 다시 붙여넣어 주세요.');
  e.preventDefault(); tQUpload(+z.dataset.qimg, f.getAsFile());
});
document.addEventListener('dragover', (e) => { if (e.target.closest && e.target.closest('[data-qimg]')) { e.preventDefault(); e.target.closest('[data-qimg]').classList.add('drag'); } });
document.addEventListener('dragleave', (e) => { const z = e.target.closest && e.target.closest('[data-qimg]'); if (z) z.classList.remove('drag'); });
document.addEventListener('drop', (e) => { const z = e.target.closest && e.target.closest('[data-qimg]'); if (!z) return; e.preventDefault(); z.classList.remove('drag'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) tQUpload(+z.dataset.qimg, f); });

/* 세트 단위: 듣기 방식 · 문제지 한꺼번에 · 정답 한꺼번에 · OMR 정답표 줄 */
function tTestSecHTML() {
  const d = T.draft, L = d.items.filter((it) => it.q), cfg = Object.assign({ mode: 'exam', gap: 4 }, d.test || {}), keyed = L.filter((it) => it.q.ans >= 0).length;
  return `<h2 class="h3">4. 실전 문제 <span class="muted small">(선택 · 객관식 OMR — 넣으면 학생은 받아쓰기 전에 시험지처럼 먼저 풀어요)</span></h2>
    <div class="t-q-sum" id="tqSum">${tTestSumHTML()}</div>
    <div class="f-label">듣기 방식</div>
    <div class="seg seg-sm">${[['exam', '시험처럼 이어서 듣기'], ['free', '문항마다 다시 듣기']].map(([m, l]) => `<button data-act="tTestMode" data-v="${m}" class="${cfg.mode === m ? 'on' : ''}">${l}</button>`).join('')}</div>
    <p class="hint" style="margin:6px 0 0">${cfg.mode === 'exam' ? '학생은 ▶ 시험 시작을 누르면 1번부터 끝까지 이어서 들어요. (일시정지만 되고, 다시 듣기는 답안을 낸 뒤에)' : '학생이 문항마다 ▶ 듣기를 눌러 몇 번이든 들을 수 있어요.'}</p>
    <label class="check-row">문항 사이 쉬는 시간 <input class="input sm tnum" data-f="test.gap" value="${esc(String(cfg.gap))}" inputmode="numeric" style="width:60px;margin:0 4px"> 초 <span class="muted small">(1회분 MP3 구간이 바로 이어지면 쉬지 않아요)</span></label>
    <details class="t-q-imp" ${L.length ? '' : 'open'}><summary><b>📄 문제지 한꺼번에 넣기</b> <span class="muted small">— 문제지(한글·PDF) 내용을 붙여넣으면 번호대로 발문·보기·배점을 채워요</span></summary>
      <textarea class="input ta" id="qImpText" rows="5" placeholder="예)&#10;1. 대화를 듣고, 여자가 장래에 되고 싶은 직업으로 가장 적절한 것을 고르시오.&#10;① 수의사 ② 의사 ③ 간호사 ④ 사육사 ⑤ 조련사&#10;2. 대화를 듣고, 남자가 구입할 물건으로 가장 적절한 것을 고르시오. [3점]">${esc(T.qImpText || '')}</textarea>
      <div class="up-row"><label class="btn btn-outline">${ICON.file} PDF 불러오기<input type="file" accept="application/pdf,.pdf" hidden data-chg="tQPdf"></label><button class="btn btn-soft" data-act="tQParse">${ICON.wand} 문제로 나눠 보기</button></div>
      <div id="qImpPrev">${tQImpPrevHTML()}</div>
    </details>
    <div class="t-q-row"><label class="f-label" for="qKeys" style="margin:0;white-space:nowrap">✔ 정답 한꺼번에</label><input class="input" id="qKeys" placeholder="예) 3 1 4 2 5 …  ·  1-③ 2-①  ·  31425" value="${esc(T.qKeys || '')}"><button class="btn btn-outline" data-act="tQKeys">정답 넣기</button></div>
    <div class="t-q-row"><span class="f-label" style="margin:0">배점 한꺼번에</span><input class="input sm tnum" id="qPtAll" value="1" inputmode="decimal" style="width:70px"> 점 <button class="btn btn-sm btn-outline" data-act="tQPtAll">모든 문제에 적용</button></div>
    <div id="tqOmr">${tQOmrHTML()}</div>`;
}
function tTestSumHTML() {
  const L = T.draft.items.filter((it) => it.q), keyed = L.filter((it) => it.q.ans >= 0).length;
  if (!L.length) return '아직 문제가 없어요. 아래 <b>문제지 한꺼번에 넣기</b>를 쓰거나, 문항 카드마다 <b>[객관식 문제 넣기]</b>를 누르세요.';
  const miss = L.filter((it) => !(it.q.ans >= 0)).map((it) => T.draft.items.indexOf(it) + 1);
  return `지금 <b>${L.length}문제</b> · 정답 넣은 문제 <b>${keyed}</b>${miss.length ? ` <span style="color:var(--coral-600)">· 정답 없음: ${miss.join(', ')}번 (채점에서 빠져요)</span>` : ' ✔'}`;
}
function tOmrLine() {
  const lines = []; let cur = null;
  T.draft.items.filter((it) => it.q).forEach((it) => { const q = it.q, head = '듣기 ' + (Number.isFinite(+q.pt) && q.pt !== '' ? +q.pt : 1); if (!cur || cur.head !== head) { cur = { head, toks: [] }; lines.push(cur); } cur.toks.push((q.ans >= 0 ? String(q.ans + 1) : '0') + (q.ty ? '{' + q.ty + '}' : '')); });
  return lines.map((l) => l.head + ': ' + l.toks.join(' ')).join('\n');
}
function tQOmrHTML() {
  const L = T.draft.items.filter((it) => it.q); if (!L.length) return '';
  return `<div class="t-q-omr"><div class="f-label" style="margin:0">📤 TEST 관리 OMR 정답표용 줄 <span class="muted small">(TEST 관리 → 시험지 → 「📝 종이 시험지 + OMR」 정답표에 붙여넣거나, 거기서 「🎧 듣기 앱 세트에서 불러오기」를 눌러요 · 저장한 세트만)</span></div>
    <div class="omr-line"><pre id="omrLine">${esc(tOmrLine())}</pre><button class="btn btn-sm btn-outline" data-act="tQCopyOmr">${ICON.copy} 복사</button></div></div>`;
}
function tRefreshTestSec() { const a = $('#tqSum'); if (a) a.innerHTML = tTestSumHTML(); const b = $('#tqOmr'); if (b) b.innerHTML = tQOmrHTML(); }
/* 문제지 글 → 번호마다 { 발문, 보기, 배점 } */
function parseQuestionSheet(text) {
  const t = String(text || '').replace(/\r/g, '').replace(/\u00a0/g, ' ');
  const re = /(^|\n)[ \t]*(\d{1,2})[ \t]*[.．)][ \t]*/g, marks = []; let m;
  while ((m = re.exec(t))) marks.push({ no: +m[2], at: m.index + m[1].length, body: m.index + m[0].length });
  const out = new Map();
  marks.forEach((mk, k) => {
    let body = t.slice(mk.body, k + 1 < marks.length ? marks[k + 1].at : t.length), pt = null;
    const pm = body.match(/[\[(［（]\s*(\d+(?:\.\d+)?)\s*점\s*[\])］）]/); if (pm) { pt = +pm[1]; body = body.replace(pm[0], ' '); }
    const ci = body.search(/[①②③④⑤]/);
    const text2 = (ci >= 0 ? body.slice(0, ci) : body).replace(/\s+/g, ' ').trim();
    const opts = ci >= 0 ? body.slice(ci).split(/[①②③④⑤]/).slice(1, 6).map((x) => x.replace(/\s+/g, ' ').trim()) : [];
    if (!text2 && !opts.length) return;
    if (mk.no < 1 || mk.no > 80 || out.has(mk.no)) return;
    out.set(mk.no, { no: mk.no, text: text2, opts, n: opts.length >= 2 ? Math.min(5, opts.length) : 5, pt });
  });
  return [...out.values()].sort((a, b) => a.no - b.no);
}
/* 정답 → [0~4] (1번 문항부터). 「3 1 4」「31425」「①③」「1-③ 2-①」 */
function parseAnswerKey(s) {
  s = String(s || '').trim(); if (!s) return [];
  const C = '①②③④⑤', val = (x) => (C.indexOf(x) >= 0 ? C.indexOf(x) : +x - 1);
  const pairs = [...s.matchAll(/(\d{1,2})\s*(?:번)?\s*[-.:)=]\s*([①②③④⑤]|[1-5])/g)];
  if (pairs.length >= 2) { const out = []; pairs.forEach((x) => { out[+x[1] - 1] = val(x[2]); }); return out; }
  return (s.match(/[①②③④⑤]|[1-5]/g) || []).map(val);
}
function tQImpPrevHTML() {
  const L = T.qImp; if (!L) return '';
  if (!L.length) return '<p class="hint" style="color:var(--coral-600)">문제 번호(1. 2. …)를 찾지 못했어요. 문제마다 줄 처음에 번호가 있는지 확인해 주세요.</p>';
  return `<div class="imp-list">${L.map((x) => `<div class="imp-item"><b>${x.no}번</b><div><div>${esc(x.text) || '<span class="muted">(발문 없음)</span>'}${x.pt != null ? ` <span class="muted">[${x.pt}점]</span>` : ''}</div><div class="kor">${x.opts.length ? x.opts.map((o, k) => CIRCLED[k] + ' ' + esc(o)).join('  ') : '보기 글 없음 (그림 보기 · 번호만)'}</div></div></div>`).join('')}</div>
    <p class="hint">${L.length}문제를 찾았어요. 같은 번호 문항에 넣어요. (이미 넣은 정답·그림·해설은 그대로)</p>
    <button class="btn btn-primary" data-act="tQImport">${ICON.check} 이대로 문제 넣기</button>`;
}
/* 빈칸 단어 고르기 */
function scriptWords(script) {
  const lines = String(script || '').split('\n'), labels = [], words = []; let inB = false;
  lines.forEach((line, li) => {
    const m = line.match(SPK_RE); labels[li] = m ? m[1] : null; if (m) line = line.slice(m[0].length);
    line.split(/\s+/).filter(Boolean).forEach((tok) => {
      const hasOpen = tok.includes('['), hasClose = tok.includes(']');
      const blank = inB || hasOpen; if (hasOpen) inB = true; if (hasClose) inB = false;
      const w = tok.replace(/[\[\]]/g, ''); if (w) words.push({ w, blank, line: li });
    });
  });
  return { words, labels, lineCount: lines.length };
}
function buildScript({ words, labels, lineCount }) {
  const out = [];
  for (let li = 0; li < lineCount; li++) {
    const ws = words.filter((w) => w.line === li); const parts = []; let k = 0;
    while (k < ws.length) {
      if (!ws[k].blank) { parts.push(ws[k].w); k++; continue; }
      let j = k; while (j < ws.length && ws[j].blank) j++;
      const run = ws.slice(k, j).map((x) => x.w);
      const lead = run[0].match(/^[^\p{L}\p{N}]*/u)[0]; run[0] = run[0].slice(lead.length);
      const L = run.length - 1, trail = run[L].match(/[^\p{L}\p{N}]*$/u)[0]; run[L] = run[L].slice(0, run[L].length - trail.length);
      const core = run.join(' ').trim();
      parts.push(core ? `${lead}[${core}]${trail}` : lead + trail);
      k = j;
    }
    out.push((labels[li] ? labels[li] + ': ' : '') + parts.join(' '));
  }
  return out.join('\n');
}
function tBlankPickHTML(it, i) {
  const { words, labels } = scriptWords(it.script);
  if (!words.length) return '<p class="hint">스크립트를 입력하면 단어가 여기에 나타나요.</p>';
  let html = '', line = -1;
  words.forEach((w, k) => {
    if (w.line !== line) { if (line >= 0) html += '<br>'; line = w.line; if (labels[line]) html += `<b class="spk">${esc(labels[line])}:</b> `; }
    html += `<button class="wchip ${w.blank ? 'on' : ''}" data-act="tBlank" data-i="${i}" data-k="${k}">${esc(w.w)}</button>`;
  });
  const n = blankCount(it);
  return `<div class="blank-pick"><div class="bp-head">빈칸으로 만들 단어를 누르세요 <span class="badge ${n ? 'badge-done' : 'badge-req'}">빈칸 ${n}개</span></div>
    <div class="bp-words">${html}</div><p class="hint">스크립트에서 [대괄호]로 감싸도 빈칸이 돼요. 붙어 있는 단어를 함께 누르면 한 빈칸이 돼요.</p></div>`;
}
function tSegFields(i, which, start, end) {
  const dur = Number.isFinite(start) && Number.isFinite(end) && end > start ? `${(end - start).toFixed(1)}초` : '';
  return `<div class="segf">
    <div class="segf-row"><span>시작</span><input class="input sm tnum" data-time="1" data-f="item.${which}.start" data-i="${i}" value="${fmtClock(start)}" placeholder="0:00.0" inputmode="decimal"><button class="btn btn-sm btn-outline" data-act="tNow" data-i="${i}" data-v="${which}.start">← 지금 위치</button></div>
    <div class="segf-row"><span>끝</span><input class="input sm tnum" data-time="1" data-f="item.${which}.end" data-i="${i}" value="${fmtClock(end)}" placeholder="0:00.0" inputmode="decimal"><button class="btn btn-sm btn-outline" data-act="tNow" data-i="${i}" data-v="${which}.end">← 지금 위치</button></div>
    <div class="segf-row"><button class="btn btn-sm btn-soft" data-act="tSegPlay" data-i="${i}" data-v="${which}">${ICON.play} 구간 듣기</button><span class="muted small">${dur}</span></div>
  </div>`;
}
function tItemAudioHTML(it, i) {
  const a = it.audio || { src: 'tts' };
  if (a.src === 'file') {
    const up = `<label class="btn btn-sm btn-outline">${ICON.upload} ${a.key ? '파일 바꾸기' : 'MP3 올리기'}<input type="file" accept="audio/*,.mp3,.m4a,.wav" hidden data-chg="tItemFile" data-i="${i}"></label>`;
    return a.key ? `<div class="ia-file"><audio controls preload="metadata" id="ia-${i}" data-key="${esc(a.key)}"></audio><span class="muted small">${esc(a.name || '')}</span>${up}</div>`
      : `<div class="ia-file">${up}<span class="muted small">이 문항의 MP3를 올려 주세요.</span></div>`;
  }
  if (a.src === 'master') return tSegFields(i, 'a', a.start, a.end);
  return '<p class="hint">MP3가 없으면 브라우저 음성(TTS)이 대신 읽어 줘요.</p>';
}
function tShadowHTML(it, i) {
  const lines = scriptLines(it.script), a = it.audio || {}, rawL = String(it.script || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  let html = '';
  if (lines.length > 1) {
    html += `<div class="f-label" style="margin-top:12px">따라 읽을 부분 <span class="muted small">(한 문장만 녹음하게 하려면 그 문장을 누르세요 → 쉐도잉 필수로 바뀌고 음성 구간도 찾아 줘요)</span></div><div class="line-chips">
      <button class="line-chip ${!(it.shadowLine >= 0) ? 'on' : ''}" data-act="tShLine" data-i="${i}" data-v="-1">대화 전체</button>
      ${lines.map((l, k) => `<button class="line-chip ${it.shadowLine === k ? 'on' : ''}" data-act="tShLine" data-i="${i}" data-v="${k}">${/\[[^\]]+\]/.test(rawL[k] || '') ? '<span class="chip-tag">✏ 받아쓰기 빈칸</span> ' : ''}${fmtScript(l)}</button>`).join('')}</div>`;
  }
  if (it.shadowLine >= 0 && lines[it.shadowLine]) {
    if (a.src === 'file' || a.src === 'master') {
      const segs = (T.shSegs || {})[it.id];
      html += `<div class="f-label">이 문장의 음성 구간 <span class="muted small">(${a.src === 'master' ? '1회분 파일' : '이 문항 MP3'} 기준 · 비워 두면 TTS가 읽어 줘요)</span></div>
        <div class="up-row" style="margin:0 0 6px"><button class="btn btn-sm btn-soft" data-act="tShFind" data-i="${i}">${ICON.wand} 음성 구간 자동 찾기</button>${segs ? `<span class="muted small">소리 덩어리 ${segs.length}개 — 눌러서 들어 보고 맞는 걸 고르세요</span>` : ''}</div>
        ${segs ? `<div class="seg-chips">${segs.map((g, k) => `<button class="seg-chip ${Math.abs(g.start - it.shadowStart) < 0.05 && Math.abs(g.end - it.shadowEnd) < 0.05 ? 'on' : ''}" data-act="tShPick" data-i="${i}" data-v="${k}">${ICON.play} ${k + 1} · ${fmtClock(g.start)}–${fmtClock(g.end)}</button>`).join('')}</div>` : ''}
        ${tSegFields(i, 'sh', it.shadowStart, it.shadowEnd)}`;
    } else html += '<p class="hint">이 문장은 브라우저 음성(TTS)으로 읽어 줘요. (문항별 MP3나 1회분 구간을 쓰면 원어민 음성으로 들려줄 수 있어요)</p>';
  } else html += `<p class="hint">학생은 ${lines.length > 1 ? '대화 전체' : '문장 전체'}의 음성을 듣고 따라 읽어요.</p>`;
  return html;
}
function tRenderItem(i) {
  const el = $('#ei-' + i); if (!el) return;
  el.outerHTML = tItemHTML(T.draft.items[i], i);
  tFillItemAudio(i); tFillQImg(i);
}
function tRenderItems() { const box = $('#edItems'); if (!box) return; box.innerHTML = T.draft.items.map(tItemHTML).join(''); T.draft.items.forEach((_, i) => { tFillItemAudio(i); tFillQImg(i); }); }
async function tFillItemAudio(i) {
  const el = $('#ia-' + i); if (!el || !el.dataset.key) return;
  const u = await Store.audioUrl(el.dataset.key); if (u && el.isConnected) el.src = u;
}
async function tEditorAfter() {
  const d = T.draft;
  d.items.forEach((_, i) => { tFillItemAudio(i); tFillQImg(i); });
  if (d.master && d.master.key) {
    T.masterUrl = await Store.audioUrl(d.master.key);
    if (T.masterUrl && MasterAudio.src !== T.masterUrl) MasterAudio.src = T.masterUrl;
    tUpdateMasterBar();
  }
}
function tUpdateMasterBar() {
  const t = $('#mpTime'); if (!t) return;
  const ct = MasterAudio.currentTime || 0, du = MasterAudio.duration;
  t.textContent = `${fmtClock(ct)}${isFinite(du) && du ? ' / ' + fmtClock(du) : ''}`;
  const r = $('#mpRange'); if (r && isFinite(du) && du && document.activeElement !== r) r.value = Math.round((ct / du) * 1000);
  const b = $('#mpBtn'); if (b) { const on = !MasterAudio.paused; if (b.dataset.on !== String(on)) { b.dataset.on = String(on); b.innerHTML = on ? ICON.pause : ICON.play; } }
}
['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach((ev) => MasterAudio.addEventListener(ev, () => {
  tUpdateMasterBar();
  if (ev === 'play') { const loop = () => { tUpdateMasterBar(); if (!MasterAudio.paused) mpRaf = requestAnimationFrame(loop); }; cancelAnimationFrame(mpRaf); mpRaf = requestAnimationFrame(loop); }
}));

/* ---------- 스크립트 나누기 ---------- */
function parseScriptText(text) {
  const raw = String(text || '').replace(/\r/g, '').split('\n').map((s) => s.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean);
  const NUM = /^(?:\[\s*)?(?:No\.?\s*)?0?(\d{1,2})\s*(?:[.)\]번]\s*|\s+|$)(.*)$/;
  const STEM = /(고르시오|고르세요|듣고[,\s]|알맞은|적절한|일치하지|어울리는|가장\s|무엇인지|이유로)/;
  const CHOICE = /^[①②③④⑤⑥]|^\(\s?[1-5]\s?\)\s/;
  const items = []; let cur = null;
  const push = (arr, s) => {
    const hasLabel = SPK_RE.test(s);
    if (arr.length && !hasLabel) {
      const prev = arr[arr.length - 1];
      if (SPK_RE.test(prev) || !/[.?!"'”’)]$/.test(prev)) { arr[arr.length - 1] = prev + ' ' + s; return; }
    }
    arr.push(s);
  };
  const add = (c, s) => {
    if (CHOICE.test(s)) return;
    const h = (s.match(/[가-힣]/g) || []).length, l = (s.match(/[A-Za-z]/g) || []).length;
    if (h > l) { if (!STEM.test(s)) push(c.kor, s); } else push(c.eng, s);
  };
  for (const line of raw) {
    const m = line.match(NUM), n = m ? +m[1] : NaN;
    if (m && n >= 1 && (cur ? n === cur.no + 1 : n <= 40)) { cur = { no: n, eng: [], kor: [] }; items.push(cur); if (m[2]) add(cur, m[2]); continue; }
    if (cur) add(cur, line);
  }
  return items.map((c) => ({ no: c.no, script: c.eng.join('\n'), korean: c.kor.join('\n') })).filter((x) => x.script);
}
async function pdfToText(file) {
  if (!window.pdfjsLib) await loadScript('vendor/pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    let line = '', lastY = null, lastX = null;
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const x = it.transform[4], y = it.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > 2.5 && line.trim()) { out.push(line.trim()); line = ''; lastX = null; }
      if (lastX !== null && x - lastX > 1.5 && line && !/\s$/.test(line) && !/^\s/.test(it.str)) line += ' ';
      line += it.str; lastY = y; lastX = x + (it.width || 0);
      if (it.hasEOL) { if (line.trim()) out.push(line.trim()); line = ''; lastX = null; }
    }
    if (line.trim()) out.push(line.trim());
  }
  return out.join('\n');
}

/* ---------- 1회분 MP3 자동 나누기 (쉬는 구간 찾기) ---------- */
async function autoSegments(url, n) {
  const buf = await (await fetch(url)).arrayBuffer();
  let ab;
  try { ab = await new OfflineAudioContext(1, 8000, 8000).decodeAudioData(buf.slice(0)); }
  catch (e) { const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC(); ab = await ac.decodeAudioData(buf.slice(0)); ac.close && ac.close(); }
  const sr = ab.sampleRate, ch = ab.getChannelData(0), W = 0.05, win = Math.max(1, Math.round(sr * W));
  const rms = []; for (let i = 0; i + win <= ch.length; i += win) { let s = 0; for (let j = i; j < i + win; j++) s += ch[j] * ch[j]; rms.push(Math.sqrt(s / win)); }
  if (!rms.length) return [];
  const sorted = [...rms].sort((a, b) => a - b), q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const thr = Math.max(q(0.1) * 2.5, q(0.9) * 0.08, 0.002);
  const total = rms.length * W, gaps = []; let st = -1;
  for (let i = 0; i <= rms.length; i++) {
    const silent = i < rms.length && rms[i] < thr;
    if (silent && st < 0) st = i; else if (!silent && st >= 0) { gaps.push({ s: st * W, e: i * W, len: (i - st) * W }); st = -1; }
  }
  const first = rms.findIndex((v) => v >= thr), last = rms.length - 1 - [...rms].reverse().findIndex((v) => v >= thr);
  if (first < 0) return [];
  const sp0 = first * W, sp1 = (last + 1) * W;
  const inner = gaps.filter((g) => g.s > sp0 + 0.05 && g.e < sp1 - 0.05 && g.len >= 0.6);
  const chosen = (n > 1 ? [...inner].sort((a, b) => b.len - a.len).slice(0, n - 1) : inner.filter((g) => g.len >= 2.5)).sort((a, b) => a.s - b.s);
  const r1 = (v) => Math.round(v * 10) / 10, segs = []; let s0 = Math.max(0, sp0 - 0.25);
  chosen.forEach((g) => { segs.push({ start: r1(s0), end: r1(Math.min(g.e, g.s + 0.35)) }); s0 = Math.max(g.s, g.e - 0.25); });
  segs.push({ start: r1(s0), end: r1(Math.min(total, sp1 + 0.4)) });
  return segs;
}

/* 문장 단위 소리 덩어리 찾기 (쉬는 틈 0.3초 이상으로 나눠요) — from~to 범위 안에서, 절대 시간(초)으로 돌려줘요 */
const _decoded = new Map();
async function decodeMono(url) {
  const k = url.split('?')[0]; if (_decoded.has(k)) return _decoded.get(k);
  const buf = await (await fetch(url)).arrayBuffer(); let ab;
  try { ab = await new OfflineAudioContext(1, 8000, 8000).decodeAudioData(buf.slice(0)); }
  catch (e) { const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC(); ab = await ac.decodeAudioData(buf.slice(0)); ac.close && ac.close(); }
  const r = { sr: ab.sampleRate, ch: ab.getChannelData(0), dur: ab.duration }; _decoded.set(k, r); return r;
}
async function speechChunks(url, from, to) {
  const { sr, ch, dur } = await decodeMono(url), W = 0.03, win = Math.max(1, Math.round(sr * W));
  const a0 = Math.max(0, Math.floor((from || 0) * sr)), a1 = Math.min(ch.length, Math.floor(Math.min(to || dur, dur) * sr));
  const rms = []; for (let i = a0; i + win <= a1; i += win) { let s = 0; for (let j = i; j < i + win; j++) s += ch[j] * ch[j]; rms.push(Math.sqrt(s / win)); }
  if (!rms.length) return [];
  const sorted = [...rms].sort((x, y) => x - y), q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const thr = Math.max(q(0.1) * 2.5, q(0.9) * 0.1, 0.002), base = a0 / sr, out = []; let st = -1, quiet = 0;
  for (let i = 0; i <= rms.length; i++) {
    const loud = i < rms.length && rms[i] >= thr;
    if (loud) { if (st < 0) st = i; quiet = 0; }
    else if (st >= 0) { quiet++; if (quiet * W >= 0.3 || i === rms.length) { out.push([st, i - quiet + 1]); st = -1; quiet = 0; } }
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  return out.filter(([s0, e0]) => (e0 - s0) * W >= 0.35).map(([s0, e0]) => ({ start: r1(Math.max(0, base + s0 * W - 0.15)), end: r1(base + e0 * W + 0.2) }));
}

/* ---------- 구간 듣기 ---------- */
function tPlaySegment(url, start, end) {
  tStopAudio();
  if (!url) return toast('먼저 MP3를 올려 주세요.');
  if (!(Number.isFinite(start) && Number.isFinite(end) && end > start)) return toast('시작과 끝 시간을 먼저 정해 주세요.');
  if (SegAudio.src !== url) SegAudio.src = url;
  const go = () => {
    try { SegAudio.currentTime = start; } catch (e) { /* ignore */ }
    SegAudio.play().catch(() => toast('재생하지 못했어요.'));
    segWatch = setInterval(() => { if (SegAudio.currentTime >= end || SegAudio.paused) { SegAudio.pause(); clearInterval(segWatch); } }, 50);
  };
  if (SegAudio.readyState >= 1) go(); else SegAudio.addEventListener('loadedmetadata', go, { once: true });
}
async function tItemUrl(it) {
  const a = it.audio || {};
  if (a.src === 'master') return T.masterUrl || (T.draft.master ? await Store.audioUrl(T.draft.master.key) : '');
  if (a.src === 'file' && a.key) return Store.audioUrl(a.key);
  return '';
}

/* ---------- 입력칸 변경 ---------- */
function tField(t) {
  const f = t.dataset.f;
  if (f.startsWith('filter.')) { T.filter[f.slice(7)] = t.value; tRender(); return; }
  const d = T.draft; if (!d) return;
  if (f === 'title' || f === 'description') d[f] = t.value;
  else if (f === 'test.gap') { const v = parseInt(t.value, 10); d.test = Object.assign({ mode: 'exam' }, d.test, { gap: Number.isFinite(v) ? Math.max(0, Math.min(30, v)) : 4 }); }
  else if (f === 'published') d.published = t.checked;
  else if (f.startsWith('item.')) {
    const i = +t.dataset.i, it = d.items[i], k = f.slice(5); if (!it) return;
    if (k === 'script') {
      it.script = t.value;
      if (it.type === 'blank') { const b = $('#eb-' + i); if (b) b.innerHTML = tBlankPickHTML(it, i); }
      const ls = scriptLines(it.script); if (it.shadowLine >= ls.length) it.shadowLine = -1;
      const s = $('#es-' + i); if (s) s.innerHTML = tShadowHTML(it, i);
    } else if (k.startsWith('q.')) { // 📝 실전 문제
      if (!it.q) it.q = newQ();
      const g = k.slice(2);
      if (g === 'text' || g === 'exp' || g === 'ty') it.q[g] = t.value;
      else if (g === 'pt') { const v = parseFloat(t.value); it.q.pt = Number.isFinite(v) && v >= 0 ? v : 1; tRefreshTestSec(); }
      else if (g.startsWith('opt.')) { const o = (it.q.opts || []).slice(); o[+g.slice(4)] = t.value; it.q.opts = o; }
      if (g === 'ty') tRefreshTestSec();
    } else if (k === 'korean') it.korean = t.value;
    else if (k === 'shadowing') it.shadowing = t.checked;
    else if (/^(a|sh)\.(start|end)$/.test(k)) {
      const v = parseClock(t.value), [w, p] = k.split('.');
      if (w === 'a') it.audio[p] = v; else it[p === 'start' ? 'shadowStart' : 'shadowEnd'] = v;
      t.value = fmtClock(v);
      if (w === 'a') { const e = $('#ea-' + i); if (e) e.innerHTML = tItemAudioHTML(it, i); } else { const s = $('#es-' + i); if (s) s.innerHTML = tShadowHTML(it, i); }
    }
  }
  markDirty();
}
function tValidate(d) {
  const errs = [];
  if (!d.title.trim()) errs.push({ msg: '세트 제목을 입력해 주세요.' });
  if (!d.items.length) errs.push({ msg: '문항을 하나 이상 만들어 주세요.' });
  d.items.forEach((it, i) => {
    const n = i + 1;
    if (!it.script.trim()) errs.push({ i, msg: `문항 ${n}: 영어 스크립트가 비어 있어요.` });
    else if (it.type === 'blank' && !blankCount(it)) errs.push({ i, msg: `문항 ${n}: 빈칸으로 만들 단어를 골라 주세요.` });
    const a = it.audio || {};
    if (a.src === 'file' && !a.key) errs.push({ i, msg: `문항 ${n}: MP3를 올리거나 음성을 TTS로 바꿔 주세요.` });
    if (a.src === 'master' && Number.isFinite(a.start) && Number.isFinite(a.end) && a.end <= a.start) errs.push({ i, msg: `문항 ${n}: 음성 구간의 끝이 시작보다 빨라요.` });
  });
  return errs;
}
function tCleanSet(d) {
  return {
    id: d.id, title: d.title.trim(), description: (d.description || '').trim(), classes: [...(d.classes || [])], published: d.published !== false,
    master: d.master ? { key: d.master.key, name: d.master.name, size: d.master.size } : null, createdAt: d.createdAt,
    items: d.items.map((it, i) => {
      const a = it.audio || { src: 'tts' }, audio = { src: a.src || 'tts' };
      if (a.src === 'file') Object.assign(audio, { key: a.key, name: a.name });
      if (a.src === 'master') Object.assign(audio, { start: a.start ?? null, end: a.end ?? null });
      const x = { id: it.id || uid(), no: i + 1, type: it.type === 'blank' ? 'blank' : 'full', script: it.script.replace(/[ \t]+\n/g, '\n').trim(), korean: (it.korean || '').trim(), shadowing: !!it.shadowing, audio, shadowLine: it.shadowLine >= 0 ? it.shadowLine : -1 };
      if (x.shadowLine >= 0) { x.shadowStart = it.shadowStart ?? null; x.shadowEnd = it.shadowEnd ?? null; }
      if (it.q) { const q = it.q, n = q.n || 5; x.q = { text: (q.text || '').trim(), img: q.img && q.img.key ? { key: q.img.key, name: q.img.name || '' } : null, n, opts: (q.opts || []).slice(0, n).map((o) => (o || '').trim()), ans: Number.isInteger(q.ans) && q.ans < n ? q.ans : -1, pt: Number.isFinite(+q.pt) ? +q.pt : 1, ty: (q.ty || '').trim(), exp: (q.exp || '').trim() }; }
      return x;
    }),
    test: Object.assign({ mode: 'exam', gap: 4 }, d.test || {}),
  };
}

/* ---------- 미리보기 ---------- */
async function startPreview() {
  const d = T.draft;
  if (!d.items.some((it) => it.script.trim())) return toast('스크립트가 있는 문항이 하나 이상 있어야 미리볼 수 있어요.');
  tStopAudio();
  const set = tCleanSet(d); set.items = set.items.filter((it) => it.script); set.title = set.title || '(제목 없음)';
  set.items.forEach((it) => { if (it.type === 'blank' && !blankCount(it)) it.type = 'full'; });
  state.preview = { prevStudent: state.student }; state.student = { klass: '미리보기', name: '선생님' };
  await openSet(set);
}
async function endPreview() {
  await Store.deleteRecordings('미리보기|선생님::');
  state.student = state.preview.prevStudent; state.preview = null;
  state.setId = null; state.set = null; state.progress = null;
  state.view = 'teacher'; T.mode = 'edit'; saveSession(); render();
}

/* ---------- 제출 현황 ---------- */
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
function filterSubs(list, f) {
  const now = Date.now(), today = dayKey(now);
  return list.filter((s) => {
    if (f.cls && s.student.klass !== f.cls) return false;
    if (f.set && s.setId !== f.set) return false;
    if (f.period === 'today' && dayKey(s.submittedAt) !== today) return false;
    if (f.period === '7d' && s.submittedAt < now - 7 * 864e5) return false;
    if (f.period === '30d' && s.submittedAt < now - 30 * 864e5) return false;
    if (f.period === 'date' && f.date && dayKey(s.submittedAt) !== f.date) return false;
    return true;
  });
}
const scoreCls = (v) => (v >= 90 ? 'good' : v >= 60 ? 'mid' : 'low');
function tSubsHTML() {
  const f = T.filter, all = T.subs;
  const classes = uniq([...(T.classes || CONFIG.CLASSES).filter((c) => all.some((s) => s.student.klass === c)), ...all.map((s) => s.student.klass)]);
  const sets = []; all.forEach((s) => { if (!sets.some((x) => x.id === s.setId)) sets.push({ id: s.setId, title: s.setTitle }); });
  const list = filterSubs(all, f);
  const avg = list.length ? Math.round(list.reduce((a, s) => a + (s.avgScore || 0), 0) / list.length) : 0;
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
  const rows = list.map((s) => {
    const recOk = s.reqDone >= s.reqTotal;
    return `<button class="sub-row" data-act="tOpenSub" data-id="${esc(s.id)}">
      <span class="sub-name">${esc(s.student.name)}</span><span class="badge badge-gray">${esc(s.student.klass)}</span>
      <span class="sub-set">${esc(s.setTitle)}</span>
      <span class="sub-time">${fmtDate(s.submittedAt)}</span>
      <span class="badge ${recOk ? 'badge-done' : 'badge-req'}">${ICON.mic} 녹음 ${recCountOf(s)}개${s.reqTotal ? ` (필수 ${s.reqDone}/${s.reqTotal})` : ''}</span>
      ${s.feedback ? `<span class="badge badge-prog">${ICON.chat} 피드백</span>` : ''}
      ${s.test && s.test.t ? `<span class="badge badge-test" title="실전 문제">📝 ${s.test.c}/${s.test.t}</span>` : ''}
      <span class="sub-score ${scoreCls(s.avgScore)}">${s.avgScore}%</span>
    </button>`;
  }).join('');
  return `<div class="t-head"><div><h1 class="h1">제출 현황</h1><p class="muted">학생을 누르면 받아쓰기 오답과 녹음을 볼 수 있어요.</p></div><button class="btn btn-outline" data-act="tReload">${ICON.redo} 새로고침</button></div>
    <div class="sub-filters">
      <select class="select" data-f="filter.cls" aria-label="반">${opt('', '전체 반', f.cls)}${classes.map((c) => opt(c, c, f.cls)).join('')}</select>
      <select class="select" data-f="filter.set" aria-label="세트">${opt('', '전체 세트', f.set)}${sets.map((s) => opt(s.id, s.title, f.set)).join('')}</select>
      <select class="select" data-f="filter.period" aria-label="기간">${opt('all', '전체 기간', f.period)}${opt('today', '오늘', f.period)}${opt('7d', '최근 7일', f.period)}${opt('30d', '최근 30일', f.period)}${opt('date', '날짜 지정', f.period)}</select>
      ${f.period === 'date' ? `<input class="select" type="date" data-f="filter.date" value="${esc(f.date)}" aria-label="날짜">` : ''}
    </div>
    <p class="sub-sum">${list.length}건${list.length ? ` · 평균 정확도 ${avg}%` : ''}${(() => { const tl = list.filter((x) => x.test && x.test.t); return tl.length ? ` · 📝 실전 문제 평균 ${Math.round(tl.reduce((a, x) => a + (x.test.sc || 0), 0) / tl.length)}점` : ''; })()}</p>
    ${f.set ? tTestStatsHTML(f.set, list) : ''}
    <div class="sub-list">${rows || '<div class="card empty">조건에 맞는 제출 기록이 없어요.</div>'}</div>`;
}
/* 📝 세트를 골라 보면: 문항별 정답률 · 고른 답 분포 (지금 정답 기준) */
function tTestStatsHTML(setId, list) {
  const set = (T.sets || []).find((x) => x.id === setId); if (!set) return '';
  const L = testItemsOf(set), subs = list.filter((x) => x.test && x.test.a); if (!L.length || !subs.length) return '';
  const rows = L.map((it) => {
    const no = set.items.indexOf(it) + 1, ans = Number.isInteger(it.q.ans) ? it.q.ans : -1, picks = subs.map((x) => x.test.a[it.id]);
    const cnt = [0, 1, 2, 3, 4].map((k) => picks.filter((p) => p === k).length), none = picks.filter((p) => !(p >= 0)).length;
    const rate = ans >= 0 ? Math.round((cnt[ans] / subs.length) * 100) : null;
    return `<tr><td><b>${no}</b></td><td>${ans >= 0 ? CIRCLED[ans] : '<span class="muted">-</span>'}</td><td>${rate == null ? '<span class="muted">정답 없음</span>' : `<div class="rate-cell"><div class="mini-bar"><i style="width:${rate}%;background:${rate >= 80 ? 'var(--emerald-500)' : rate >= 50 ? '#F59E0B' : 'var(--coral)'}"></i></div><b>${rate}%</b></div>`}</td>
      <td class="pick-cell">${cnt.slice(0, it.q.n || 5).map((c, k) => `<span class="${k === ans ? 'ok' : c ? 'no' : ''}">${CIRCLED[k]} ${c}</span>`).join('')}${none ? `<span>미응답 ${none}</span>` : ''}</td><td class="muted small">${esc(it.q.ty || '')}</td></tr>`;
  }).join('');
  return `<div class="card sd-card"><h2 class="h3">📝 실전 문제 문항별 정답률 <span class="muted small">(${subs.length}명 · 지금 정답 기준)</span></h2>
    <div class="tstat-wrap"><table class="tstat"><thead><tr><th>번호</th><th>정답</th><th>정답률</th><th>고른 답</th><th>유형</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function tSubTestHTML(tt) {
  if (!tt) return '';
  const rows = tt.rows || [];
  return `<div class="card sd-card"><h2 class="h3">📝 실전 문제 <span class="sub-score ${scoreCls(tt.sc)}" style="min-width:auto;font-size:20px;margin-left:6px">${tt.c}/${tt.t} · ${tt.sc}점</span>${tt.max && tt.max !== tt.t ? `<span class="muted small" style="margin-left:6px">${tt.pts}/${tt.max}점</span>` : ''}</h2>
    ${rows.length ? `<div class="sd-test">${rows.map((r) => `<div class="sd-tq ${r.keyed ? (r.ok ? 'ok' : 'no') : 'na'}" title="${esc(r.text || '')}"><b>${r.no}</b><span>${r.a >= 0 ? CIRCLED[r.a] : '–'}</span>${r.keyed && !r.ok ? `<small>정답 ${CIRCLED[r.ans]}</small>` : !r.keyed ? '<small>채점 제외</small>' : ''}</div>`).join('')}</div>
      <p class="hint">○ 맞음 · ✕ 틀림 · 칸에 마우스를 올리면 발문이 보여요. 정답을 고치면 여기 점수도 지금 정답으로 다시 매겨져요.</p>` : `<p class="muted">${esc(tt.mk || '')}</p>`}
  </div>`;
}
function tSubDetailHTML() {
  const s = T.cur;
  if (!s) return `<button class="btn-text" data-act="tBackSubs">${ICON.chevL} 제출 목록</button><div class="card empty">제출 기록을 찾지 못했어요.</div>`;
  const items = (s.items || []).map((it) => {
    const r = it.result;
    if (!r) return `<div class="sd-item"><div class="sd-item-head"><b>문항 ${it.no}</b><span class="badge badge-gray">미채점</span></div></div>`;
    return `<div class="sd-item"><div class="sd-item-head"><b>문항 ${it.no}</b><span class="badge badge-type">${it.type === 'full' ? '유형 A' : '유형 B'}</span><span class="sub-score ${scoreCls(r.score)}" style="min-width:auto">${r.score}%</span><span class="muted small">틀린 곳 ${r.errors}개 / ${r.total}단어</span></div>
      <div class="diff">${diffHTML(it.script, it.type, r)}</div>
      ${it.type === 'full' ? `<div class="info-line"><span class="lbl">학생 답</span><span style="white-space:pre-line">${(r.text || '').trim() ? esc(r.text) : '<span class="muted">(입력 없음)</span>'}</span></div>` : ''}</div>`;
  }).join('');
  const recs = (s.recordings || []).map((r) => `<div class="rec-row">
      <div class="rt"><b>문항 ${r.no}</b> <span class="badge ${r.required ? 'badge-req' : 'badge-opt'}">${r.required ? '필수' : '선택'}</span> <span class="muted small">${Number(r.duration || 0).toFixed(1)}초</span>
        <div class="small" style="margin-top:4px">${fmtScript(r.text || '')}</div></div>
      <audio controls preload="none" data-rkey="${esc(r.key)}"></audio>
      <a class="btn btn-sm btn-outline" data-dl="${esc(r.key)}" download="${esc(recFileName(s, r))}">${ICON.download} 다운로드</a>
    </div>`).join('');
  return `<button class="btn-text" data-act="tBackSubs">${ICON.chevL} 제출 목록</button>
    <div class="card sd-card sd-head">
      <div><div class="who">${esc(s.student.name)} <span class="badge badge-gray">${esc(s.student.klass)}</span></div><div class="muted">${esc(s.setTitle)} · ${fmtDate(s.submittedAt)}</div></div>
      <div style="text-align:right"><div class="sub-score ${scoreCls(s.avgScore)}" style="font-size:30px">${s.avgScore}%</div><div class="muted small">받아쓰기 평균 · 녹음 ${recCountOf(s)}개${s.test && s.test.t ? ` · 📝 ${s.test.c}/${s.test.t}` : ''}</div></div>
    </div>
    <div class="card sd-card"><h2 class="h3">${ICON.chat} 학생에게 한마디</h2>
      <div class="fb-row"><input class="input" id="fbText" maxlength="100" value="${esc(s.feedback || '')}" placeholder="예) 3번 문항 연음 부분을 다시 들어 보세요!"><button class="btn btn-primary" data-act="tFb" data-id="${esc(s.id)}">저장</button></div>
      <p class="hint">${s.feedbackAt ? `저장됨 · ${fmtDate(s.feedbackAt)} · ` : ''}학생의 학습 목록과 제출 확인증에 보여요.</p></div>
    ${tSubTestHTML(s.test)}
    <div class="card sd-card"><h2 class="h3">${ICON.edit} 받아쓰기 결과</h2>${items || '<p class="muted">받아쓰기 기록이 없어요.</p>'}</div>
    <div class="card sd-card"><h2 class="h3">${ICON.mic} 쉐도잉 녹음</h2>${recs || '<p class="muted">녹음이 없어요.</p>'}</div>`;
}
function recFileName(s, r) {
  const ext = /mp4|aac/.test(r.mime || '') ? 'm4a' : /ogg/.test(r.mime || '') ? 'ogg' : 'webm';
  return `${s.student.klass}_${s.student.name}_${s.setTitle}_문항${r.no}.${ext}`.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_');
}
async function tDetailAfter() {
  for (const el of $$('[data-rkey]')) { const u = await Store.recordingUrl(el.dataset.rkey); if (u) el.src = u; else el.insertAdjacentHTML('afterend', '<span class="muted small">녹음 파일을 찾지 못했어요</span>'); }
  for (const a of $$('[data-dl]')) { const u = await Store.downloadUrl(a.dataset.dl); if (u) a.href = u; else a.remove(); }
}

/* ---------- 선생님 버튼 동작 ---------- */
Object.assign(ACTIONS, {
  async teacher() {
    const remote = Store.mode === 'remote' || Store.serverAuth; // 사이트에서 열면 선생님 코드, 파일로 직접 열면 임시 비밀번호
    if (remote) {
      const saved = Auth.code();
      if (saved) {
        const done = busy('선생님 코드를 확인하는 중이에요…');
        try { const me = await Store.teacherHello(saved); done(); T.me = me; T.mode = 'list'; T.tab = 'sets'; state.teacher = true; await openTeacher(); return; }
        catch (e) { done(); if (e.status === 401) Auth.clearTeacher(); else return toast(esc(e.message || '확인하지 못했어요.')); }
      }
    }
    const ok = await showModal({
      title: `${ICON.key} 선생님 관리`,
      html: `<p class="muted">${remote ? 'cmacademy <b>선생님 코드</b>를 입력하세요. (관리 페이지와 같은 코드)' : '관리자 비밀번호를 입력하세요.'}</p><input class="input" id="tPw" type="password" autocomplete="off" placeholder="${remote ? '선생님 코드' : '비밀번호'}"><p class="err" id="tErr"></p>`,
      actions: [{ label: '취소', value: false }, { label: '확인', value: true, kind: 'primary', handler: (m) => {
        const v = $('#tPw', m).value.trim(), errEl = $('#tErr', m), btn = $('.modal-actions .btn-primary', m);
        if (!remote) { if (v !== CONFIG.TEACHER_PASSWORD) { errEl.textContent = '비밀번호가 맞지 않아요.'; $('#tPw', m).select(); return false; } return true; }
        if (!v) { errEl.textContent = '코드를 입력해 주세요.'; return false; }
        if (btn.dataset.wait) return false;
        btn.dataset.wait = '1'; btn.textContent = '확인 중…';
        Store.teacherHello(v).then((me) => { Auth.setTeacher(v, me.name); T.me = me; m._close(true); })
          .catch((e) => { delete btn.dataset.wait; btn.textContent = '확인'; errEl.textContent = e.message || '선생님 코드가 맞지 않아요.'; $('#tPw', m).select(); });
        return false;
      } }],
      onOpen: (m, close) => { m._close = close; const i = $('#tPw', m); setTimeout(() => i.focus(), 60); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('.modal-actions .btn-primary', m).click(); } }); },
    });
    if (ok) await ACTIONS._teacherIn();
  },
  async _teacherIn() { T.mode = 'list'; T.tab = 'sets'; state.teacher = true; await openTeacher(); if (T.me) toast(`<b>${esc(T.me.name)}</b> 선생님, 어서 오세요!`); },
  async tLogout() {
    if (!(await tConfirmLeave())) return;
    if (!(await confirmModal('로그아웃할까요?', '이 기기에 저장된 선생님 코드가 지워져요. (관리 페이지에서도 로그아웃돼요)', '로그아웃'))) return;
    Auth.clearTeacher(); T.dirty = false; T.draft = null; T.mode = 'list'; T.me = null; state.teacher = false; tStopAudio();
    state.view = state.student ? 'sets' : 'login'; saveSession(); render();
  },
  async tCheck() {
    const done = busy('연결을 점검하는 중이에요…');
    let j; try { j = await Store.check(); } catch (e) { done(); return toast(esc(e.message || '점검하지 못했어요.')); }
    const row = (ok, t, d) => `<div class="tip"><b class="t">${ok ? '✅' : '❌'} ${t}</b>${d || ''}</div>`;
    let html = row(j.ready, 'Vercel 환경변수', Object.entries(j.env || {}).map(([k, v]) => `${v ? '✔' : '✘'} ${k}`).join('<br>'));
    if (j.ready) html += row(j.bucket, 'R2 버킷 읽기', j.bucket ? '버킷 목록을 읽을 수 있어요.' : esc(j.err || '버킷에 연결하지 못했어요. 버킷 이름과 API 토큰 권한을 확인해 주세요.'));
    if (j.write) html += row(j.writeOk, 'R2 버킷 쓰기 (세트 저장·학생 제출)', j.write.map((x) => `${x.ok ? '✔' : '✘'} ${esc(x.name)}${x.err ? ` — <span style="color:#B3261E">${esc(x.err)}</span>` : ''}`).join('<br>') +
      (j.nocond ? '<br><small>R2가 조건부 저장을 받지 않아서, 조건 없이 저장하도록 바꿔 두었어요. (정상 작동)</small>' : '') + (j.writeOk ? '' : '<br><b>→ Cloudflare R2 API 토큰 권한(Object Read &amp; Write, 이 버킷)과 Vercel의 두 열쇠 값이 짝이 맞는지 확인해 주세요.</b>'));
    if (j.corsUrl) {
      done.update('브라우저 업로드(CORS)를 점검하는 중이에요…');
      let put = false, get = false;
      try { const r = await fetch(j.corsUrl, { method: 'PUT', body: 'ok ' + new Date().toISOString(), headers: { 'Content-Type': 'text/plain' } }); put = r.ok; } catch (e) { put = false; }
      try { const r = await fetch(j.corsGet); get = r.ok; } catch (e) { get = false; }
      html += row(put && get, '브라우저에서 바로 올리기 (CORS)', put && get ? 'MP3와 녹음을 브라우저에서 바로 올릴 수 있어요.' : 'R2 버킷의 <b>Settings → CORS 정책</b>에 이 사이트 주소를 허용해 주세요. (설정 안내문 참고)');
    }
    done();
    showModal({ title: `${ICON.info} 서버 연결 점검`, html });
  },
  async tExit() {
    if (!(await tConfirmLeave())) return;
    tStopAudio(); T.dirty = false; T.draft = null; T.mode = 'list'; state.teacher = false;
    if (state.student) { await loadSets(); state.view = 'sets'; } else state.view = 'login';
    saveSession(); render();
  },
  async tTab(el) { T.tab = el.dataset.v; if (T.tab === 'subs') T.subs = await Store.listSubmissions(); tRender(false); },
  async tReload() { await tLoad(); tRender(); toast('새로 불러왔어요.', 1400); },
  async tMigrate() {
    const L = tPending(); if (!L.length) return;
    const done = busy('세트를 서버로 옮기는 중이에요…'), moved = [], warn = [];
    try {
      for (let n = 0; n < L.length; n++) {
        const s = JSON.parse(JSON.stringify(L[n])); done.update(`「${esc(s.title || '')}」 옮기는 중… (${n + 1}/${L.length})`);
        if (s.master && s.master.key) { const up = await tUpLocalAudio(s.master.key, s.id); if (up) s.master = { key: up.key, name: up.name, size: up.size }; else { s.master = null; warn.push(`「${s.title}」 1회분 MP3`); } }
        for (const it of s.items || []) {
          const a = it.audio || {};
          if (a.src === 'file') { const up = await tUpLocalAudio(a.key, s.id); if (up) it.audio = { src: 'file', key: up.key, name: up.name }; else { it.audio = { src: 'tts' }; warn.push(`「${s.title}」 ${it.no || ''}번 MP3`); } }
          if (a.src === 'master' && !s.master) it.audio = { src: 'tts' };
        }
        delete s.sample; delete s._new;
        await Store.saveSet(s); moved.push(L[n].id); LS.set(MIGRATED, [...LS.get(MIGRATED, []), L[n].id]);
      }
    } catch (e) { console.error(e); done(); await tLoad(); tRender(); return toast(esc(e.message || '옮기지 못했어요.') + (moved.length ? `<br>(${moved.length}개는 옮겼어요)` : ''), 4500); }
    done(); await tLoad(); tRender();
    if (warn.length) showModal({ title: `${ICON.check} ${moved.length}개 세트를 서버로 옮겼어요`, html: `<p>이 기기에서 MP3를 찾지 못한 곳은 TTS 음성으로 바꿨어요. 세트를 열어 MP3를 다시 올려 주세요.</p><ul style="margin:0;padding-left:20px">${warn.slice(0, 8).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` });
    else toast(`${moved.length}개 세트를 서버로 옮겼어요. 이제 학생들에게 보여요.`, 3500);
  },
  async tMigrateSkip() {
    if (!(await confirmModal('이 기기 목록에서 숨길까요?', '서버로 옮기지 않고 안내만 숨겨요. (이 기기에 저장된 내용은 지우지 않아요)', '숨기기'))) return;
    LS.set(MIGRATED, [...LS.get(MIGRATED, []), ...tPending().map((s) => s.id)]); tRender();
  },
  tNew() { T.draft = tNewDraft(); T.dirty = false; T.impText = ''; T.impItems = null; T.qImp = null; T.qImpText = ''; T.qKeys = ''; T.mode = 'edit'; tRender(false); },
  tEdit(el, id) {
    const s = T.sets.find((x) => x.id === id); if (!s) return;
    T.draft = Object.assign(JSON.parse(JSON.stringify(s)), { items: s.items.map(normalizeItem) });
    T.dirty = false; T.impText = ''; T.impItems = null; T.qImp = null; T.qImpText = ''; T.qKeys = ''; T.mode = 'edit'; tRender(false);
  },
  tCopy(el, id) {
    const s = T.sets.find((x) => x.id === id); if (!s) return;
    const d = Object.assign(JSON.parse(JSON.stringify(s)), { id: 'set-' + uid(), title: s.title.replace(/\s*\(샘플\)$/, '') + ' (복사본)', sample: false, createdAt: null, updatedAt: null, _new: true });
    d.items = s.items.map((it) => normalizeItem(Object.assign({}, it, { id: uid() })));
    T.draft = d; T.dirty = true; T.impText = ''; T.impItems = null; T.qImp = null; T.qImpText = ''; T.qKeys = ''; T.mode = 'edit'; tRender(false);
    toast('복사본을 만들었어요. 고친 뒤 [저장]을 누르세요.');
  },
  async tPub(el, id) {
    const s = T.sets.find((x) => x.id === id); if (!s) return;
    const on = s.published === false;
    await Store.setPublished(s, on); await tLoad(); tRender();
    toast(on ? '학생에게 공개했어요.' : '학생 화면에서 숨겼어요.');
  },
  async tDel(el, id) {
    const s = T.sets.find((x) => x.id === id); if (!s) return;
    const ok = await confirmModal('세트를 삭제할까요?', `"${esc(s.title)}" 세트와 올린 MP3가 지워져요. 학생 제출 기록은 남아 있어요.`, '삭제', 'danger');
    if (!ok) return;
    await Store.deleteSet(id); await tLoad(); tRender(); toast('삭제했어요.');
  },
  async tBack() { if (!(await tConfirmLeave())) return; tStopAudio(); T.dirty = false; T.draft = null; T.mode = 'list'; await tLoad(); tRender(false); },
  tCls(el) {
    const d = T.draft, v = el.dataset.v;
    if (!v) d.classes = []; else { d.classes = d.classes || []; d.classes = d.classes.includes(v) ? d.classes.filter((c) => c !== v) : [...d.classes, v]; }
    $('#edClasses').innerHTML = tClassChips(); markDirty();
  },
  tAddItem() {
    const d = T.draft; d.items.push(newItem(d.master ? { audio: { src: 'master', start: null, end: null } } : {}));
    tRenderItems(); markDirty();
    const el = $('#ei-' + (d.items.length - 1)); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const ta = $('textarea', el); if (ta) setTimeout(() => ta.focus(), 300); }
  },
  async tDelItem(el) {
    const i = +el.dataset.i, it = T.draft.items[i];
    if (it.script.trim() && !(await confirmModal('문항을 삭제할까요?', `문항 ${i + 1}을(를) 지워요.`, '삭제', 'danger'))) return;
    T.draft.items.splice(i, 1); tRenderItems(); markDirty();
  },
  tMove(el) {
    const i = +el.dataset.i, j = i + +el.dataset.v, a = T.draft.items; if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]]; tRenderItems(); markDirty();
    const e = $('#ei-' + j); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'center' });
  },
  tType(el) { const i = +el.dataset.i, it = T.draft.items[i]; it.type = el.dataset.v; tRenderItem(i); markDirty(); },
  tBlank(el) {
    const i = +el.dataset.i, it = T.draft.items[i], sw = scriptWords(it.script), k = +el.dataset.k;
    if (!sw.words[k]) return; sw.words[k].blank = !sw.words[k].blank;
    it.script = buildScript(sw);
    const ta = $(`#ei-${i} textarea[data-f="item.script"]`); if (ta) ta.value = it.script;
    $('#eb-' + i).innerHTML = tBlankPickHTML(it, i); markDirty();
  },
  tAMode(el) {
    const i = +el.dataset.i, it = T.draft.items[i], m = el.dataset.v;
    it.audio = m === 'master' ? { src: 'master', start: (it.audio || {}).start ?? null, end: (it.audio || {}).end ?? null } : m === 'file' ? { src: 'file', key: (it.audio || {}).key, name: (it.audio || {}).name } : { src: 'tts' };
    tRenderItem(i); markDirty();
  },
  /* 📝 실전 문제 */
  tQOn(el) { const i = +el.dataset.i, it = T.draft.items[i]; it.q = newQ(); tRenderQ(i); markDirty(); tRefreshTestSec(); const ta = $(`[data-f="item.q.text"][data-i="${i}"]`); if (ta) ta.focus(); },
  async tQOff(el) { const i = +el.dataset.i; if (!(await confirmModal('이 문항의 실전 문제를 뺄까요?', '발문·보기·정답·그림이 지워져요. (저장해야 반영돼요)', '빼기', 'danger'))) return; delete T.draft.items[i].q; tRenderQ(i); markDirty(); tRefreshTestSec(); },
  tQAns(el) { const i = +el.dataset.i, q = T.draft.items[i].q, v = +el.dataset.v; q.ans = q.ans === v ? -1 : v; $$(`#eq-${i} .q-ans`).forEach((b) => b.classList.toggle('on', +b.dataset.v === q.ans)); const h = $('#qah-' + i); if (h) h.innerHTML = tQAnsHint(q); markDirty(); tRefreshTestSec(); },
  tQN(el) { const i = +el.dataset.i, q = T.draft.items[i].q, n = +el.dataset.v; q.n = n; if (q.ans >= n) q.ans = -1; q.opts = (q.opts || []).slice(0, n); tRenderQ(i); markDirty(); tRefreshTestSec(); },
  tQImgDel(el) { const i = +el.dataset.i, q = T.draft.items[i].q; if (q) q.img = null; tRenderQ(i); markDirty(); },
  tTestMode(el) { T.draft.test = Object.assign({ gap: 4 }, T.draft.test, { mode: el.dataset.v }); $('#edTest').innerHTML = tTestSecHTML(); markDirty(); },
  tQParse() {
    T.qImpText = ($('#qImpText') || {}).value || '';
    if (!T.qImpText.trim()) return toast('먼저 문제지 내용을 붙여넣거나 PDF를 불러와 주세요.');
    T.qImp = parseQuestionSheet(T.qImpText); $('#qImpPrev').innerHTML = tQImpPrevHTML();
  },
  async tQPdf(input) {
    const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    const done = busy('PDF에서 글자를 읽는 중이에요…');
    try { T.qImpText = await pdfToText(f); } catch (e) { console.error(e); done(); return toast('PDF를 읽지 못했어요. 글자를 복사해서 붙여넣어 주세요.'); }
    done(); const ta = $('#qImpText'); if (ta) ta.value = T.qImpText; ACTIONS.tQParse();
  },
  tQImport() {
    const d = T.draft, L = T.qImp || [], empty = !d.items.some((it) => it.script.trim()), skip = [];
    let n = 0;
    L.forEach((x) => {
      if (x.no > d.items.length) { if (!empty) { skip.push(x.no); return; } while (d.items.length < x.no) d.items.push(newItem()); }
      const it = d.items[x.no - 1], q = Object.assign(newQ(), it.q || {});
      q.text = x.text; q.opts = x.opts; q.n = x.n; if (x.pt != null) q.pt = x.pt; if (q.ans >= q.n) q.ans = -1;
      it.q = q; n++;
    });
    T.qImp = null; markDirty(); tRenderItems(); $('#edTest').innerHTML = tTestSecHTML();
    toast(`${n}문제를 넣었어요.${skip.length ? `<br>문항이 없어 건너뜀: ${skip.join(', ')}번` : ''} 이제 정답을 넣어 주세요.`, 3600);
  },
  tQKeys() {
    const d = T.draft, raw = ($('#qKeys') || {}).value || ''; T.qKeys = raw;
    const keys = parseAnswerKey(raw); if (!keys.some((x) => x != null)) return toast('정답을 찾지 못했어요. 예) 3 1 4 2 5 또는 1-③ 2-①');
    let n = 0, over = 0;
    keys.forEach((a, k) => { if (a == null || a < 0 || a > 4) return; const it = d.items[k]; if (!it) { over++; return; } if (!it.q) it.q = newQ(); if (a >= (it.q.n || 5)) it.q.n = 5; it.q.ans = a; n++; });
    markDirty(); tRenderItems(); $('#edTest').innerHTML = tTestSecHTML();
    toast(`정답 ${n}개를 넣었어요.${over ? ` (문항이 없어 ${over}개는 건너뜀)` : ''}`, 2800);
  },
  tQPtAll() {
    const v = parseFloat((($('#qPtAll') || {}).value || '').trim()); if (!(Number.isFinite(v) && v >= 0)) return toast('배점을 숫자로 넣어 주세요.');
    const L = T.draft.items.filter((it) => it.q); if (!L.length) return toast('아직 문제가 없어요.');
    L.forEach((it) => { it.q.pt = v; }); markDirty(); tRenderItems(); tRefreshTestSec(); toast(`${L.length}문제의 배점을 ${v}점으로 바꿨어요.`);
  },
  async tQCopyOmr() { const t = tOmrLine(); try { await navigator.clipboard.writeText(t); toast('복사했어요. TEST 관리 OMR 정답표에 붙여넣으세요.'); } catch (e) { showModal({ title: 'OMR 정답표 줄', html: `<textarea class="input ta" rows="4" readonly>${esc(t)}</textarea><p class="hint">위 글을 길게 눌러 복사해 주세요.</p>` }); } },
  tShLine(el) {
    const i = +el.dataset.i, it = T.draft.items[i], k = +el.dataset.v, prev = it.shadowLine; it.shadowLine = k;
    if (k >= 0 && !it.shadowing) { it.shadowing = true; const cb = $(`input[data-f="item.shadowing"][data-i="${i}"]`); if (cb) cb.checked = true; toast('이 문장을 <b>쉐도잉 필수</b>로 정했어요. 학생은 이 문장을 꼭 녹음해야 제출할 수 있어요.', 3000); }
    if (k !== prev) { it.shadowStart = null; it.shadowEnd = null; }
    $('#es-' + i).innerHTML = tShadowHTML(it, i); markDirty();
    const a = it.audio || {};
    if (k >= 0 && k !== prev && (a.src === 'file' && a.key || a.src === 'master' && T.draft.master)) ACTIONS.tShFind(el, null, null, true);
  },
  async tShFind(el, _id, _e, quiet) {
    const i = +el.dataset.i, it = T.draft.items[i], a = it.audio || {}, lines = scriptLines(it.script), url = await tItemUrl(it);
    if (!url) return toast('먼저 이 문항의 MP3(또는 1회분 구간)를 정해 주세요.');
    if (a.src === 'master' && !(Number.isFinite(a.start) && Number.isFinite(a.end) && a.end > a.start)) return quiet ? null : toast('먼저 이 문항의 1회분 구간(시작·끝)을 정해 주세요.');
    const done = quiet ? null : busy('음성을 분석하는 중이에요…');
    let segs = [];
    try { segs = await speechChunks(url, a.src === 'master' ? a.start : 0, a.src === 'master' ? a.end : Infinity); } catch (e) { console.error(e); }
    done && done();
    if (!segs.length) return quiet ? null : toast('소리 구간을 찾지 못했어요. 시작·끝을 직접 정해 주세요.');
    (T.shSegs = T.shSegs || {})[it.id] = segs;
    // 첫 추측: 소리 덩어리 수가 대화 줄 수보다 많으면 앞쪽은 문제 안내로 보고 뒤에서부터 맞춰요
    const n = lines.length, k = it.shadowLine, g = segs.length >= n ? segs[segs.length - n + k] : segs[Math.min(segs.length - 1, Math.round(k * segs.length / Math.max(1, n)))];
    if (g && !(Number.isFinite(it.shadowStart) && Number.isFinite(it.shadowEnd))) { it.shadowStart = g.start; it.shadowEnd = g.end; markDirty(); }
    $('#es-' + i).innerHTML = tShadowHTML(it, i);
    if (!quiet) toast('구간 후보를 찾았어요. 번호를 눌러 들어 보고 맞는 걸 고르세요.', 2600);
  },
  async tShPick(el) {
    const i = +el.dataset.i, it = T.draft.items[i], g = ((T.shSegs || {})[it.id] || [])[+el.dataset.v]; if (!g) return;
    it.shadowStart = g.start; it.shadowEnd = g.end; markDirty(); $('#es-' + i).innerHTML = tShadowHTML(it, i);
    tPlaySegment(await tItemUrl(it), g.start, g.end);
  },
  tNow(el) {
    const i = +el.dataset.i, it = T.draft.items[i], [w, p] = el.dataset.v.split('.'), a = it.audio || {};
    let t;
    if (a.src === 'master') t = MasterAudio.currentTime;
    else { const ae = $('#ia-' + i); t = ae ? ae.currentTime : NaN; }
    if (!Number.isFinite(t)) return toast('먼저 음성을 재생해서 위치를 찾아 주세요.');
    t = Math.round(t * 10) / 10;
    if (w === 'a') { it.audio[p] = t; $('#ea-' + i).innerHTML = tItemAudioHTML(it, i); }
    else { it[p === 'start' ? 'shadowStart' : 'shadowEnd'] = t; $('#es-' + i).innerHTML = tShadowHTML(it, i); }
    markDirty(); toast(`${p === 'start' ? '시작' : '끝'}을 ${fmtClock(t)}로 정했어요.`, 1400);
  },
  async tSegPlay(el) {
    const i = +el.dataset.i, it = T.draft.items[i], w = el.dataset.v, url = await tItemUrl(it);
    if (w === 'a') tPlaySegment(url, it.audio.start, it.audio.end); else tPlaySegment(url, it.shadowStart, it.shadowEnd);
  },
  tMP() { SegAudio.pause(); if (MasterAudio.paused) MasterAudio.play().catch(() => toast('재생하지 못했어요.')); else MasterAudio.pause(); },
  tMSeek(el) { try { MasterAudio.currentTime = Math.max(0, (MasterAudio.currentTime || 0) + +el.dataset.v); } catch (e) { /* ignore */ } },
  async tMasterDel() {
    if (!(await confirmModal('1회분 파일을 뺄까요?', '이 파일의 구간을 쓰던 문항은 TTS 음성으로 바뀌어요.', '빼기', 'danger'))) return;
    tStopAudio(); T.draft.master = null; T.draft.items.forEach((it) => { if (it.audio && it.audio.src === 'master') it.audio = { src: 'tts' }; });
    markDirty(); tRender();
  },
  async tAuto() {
    const d = T.draft; if (!d.master) return;
    const n = d.items.filter((it) => it.script.trim() || (it.audio && it.audio.src === 'master')).length;
    const done = busy('음성을 분석하는 중이에요…<br><span class="muted small">파일 길이에 따라 10~30초 걸려요</span>');
    let segs;
    try { segs = await autoSegments(T.masterUrl || await Store.audioUrl(d.master.key), n > 1 ? n : 0); }
    catch (e) { console.error(e); done(); return toast('음성을 분석하지 못했어요. 구간을 직접 정해 주세요.'); }
    done();
    if (!segs.length) return toast('소리가 있는 구간을 찾지 못했어요.');
    if (n <= 1) { const keep = d.items.filter((it) => it.script.trim()); while (keep.length < segs.length) keep.push(newItem()); d.items = keep; }
    let k = 0;
    d.items.forEach((it) => { if (k < segs.length && (it.script.trim() || n <= 1 || (it.audio && it.audio.src === 'master'))) { it.audio = { src: 'master', start: segs[k].start, end: segs[k].end }; k++; } });
    markDirty(); tRenderItems();
    toast(n > 1 && segs.length < n ? `${segs.length}개 구간만 찾았어요. 나머지 문항은 직접 정해 주세요.` : `${segs.length}개 구간으로 나눴어요. [구간 듣기]로 확인해 보세요.`, 3600);
  },
  async tParse() {
    T.impText = ($('#impText') || {}).value || T.impText;
    if (!T.impText.trim()) return toast('먼저 스크립트를 붙여넣거나 PDF를 불러와 주세요.');
    T.impItems = parseScriptText(T.impText);
    $('#edImport').innerHTML = tImportHTML();
  },
  tImport(el) {
    const d = T.draft, list = T.impItems || []; if (!list.length) return;
    const made = list.map((x) => newItem({ script: x.script, korean: x.korean, audio: d.master ? { src: 'master', start: null, end: null } : { src: 'tts' } }));
    if (el.dataset.v === 'append') d.items = [...d.items.filter((it) => it.script.trim()), ...made];
    else {
      // 바꾸기: 이미 연결한 음성은 순서대로 그대로 둠
      made.forEach((m, k) => { const old = d.items[k]; if (old && old.audio && old.audio.src !== 'tts') m.audio = old.audio; });
      d.items = made;
    }
    T.impItems = null; markDirty(); tRender();
    toast(`${made.length}개 문항을 만들었어요. 문항마다 유형과 빈칸을 확인해 주세요.`, 3200);
    const e = $('#edItems'); if (e) e.scrollIntoView({ behavior: 'smooth' });
  },
  async tPdf(input) {
    const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    const done = busy('PDF에서 글자를 읽는 중이에요…');
    try {
      const text = await pdfToText(f); done();
      if (!text.trim()) return showModal({ title: `${ICON.alert} 글자를 찾지 못했어요`, html: '<p>스캔한 이미지 PDF는 글자를 읽을 수 없어요. 한글 파일에서 내용을 복사해 붙여넣어 주세요.</p>' });
      T.impText = text; T.impItems = parseScriptText(text); $('#edImport').innerHTML = tImportHTML();
      toast('PDF를 읽었어요. 나뉜 문항을 확인해 주세요.');
    } catch (e) { console.error(e); done(); toast('PDF를 읽지 못했어요. 한글 파일 내용을 복사해 붙여넣어 주세요.', 3600); }
  },
  async tBulk(input) {
    const files = [...(input.files || [])]; input.value = ''; if (!files.length) return;
    const d = T.draft, done = busy(`MP3 ${files.length}개를 연결하는 중이에요…`);
    const linked = [], unknown = []; let failMsg = '';
    try {
      files.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
      const nos = mp3Numbers(files.map((f) => f.name)), empty = !d.items.some((it) => it.script.trim());
      const used = new Map(); // 같은 번호 파일이 둘이면 앞의 것만
      for (let k = 0; k < files.length; k++) {
        const f = files[k], n = nos[k];
        if (!(n >= 1 && n <= 80)) { unknown.push(`${f.name} (번호를 못 찾음)`); continue; }
        if (n > d.items.length && !empty) { unknown.push(`${f.name} → ${n}번 문항이 없어요`); continue; }
        if (used.has(n)) { unknown.push(`${f.name} → ${n}번은 「${used.get(n)}」로 이미 연결`); continue; }
        while (d.items.length < n) d.items.push(newItem());
        done.update(`MP3를 올리는 중이에요… (${k + 1}/${files.length})`);
        try {
          const r = await Store.putAudio(f, d.id);
          d.items[n - 1].audio = { src: 'file', key: r.key, name: r.name }; used.set(n, f.name); linked.push([n, f.name]);
        } catch (e) { console.error(e); unknown.push(`${f.name} → 올리지 못했어요 (${e.message || '오류'})`); failMsg = '인터넷 연결을 확인하고 빠진 파일만 다시 올려 주세요.'; }
      }
    } catch (e) { console.error(e); failMsg = e.message || '올리지 못한 파일이 있어요.'; }
    done(); markDirty(); tRenderItems();
    linked.sort((a, b) => a[0] - b[0]);
    showModal({ title: `${ICON.check} MP3 연결 결과`, html: `<p><b>${linked.length}개</b> 문항에 연결했어요.</p>${linked.length ? `<div class="small" style="max-height:220px;overflow:auto;line-height:1.7">${linked.map(([n, nm]) => `<b>${n}번</b> ← ${esc(nm)}`).join('<br>')}</div>` : ''}${unknown.length ? `<p class="small" style="color:var(--coral-600);margin-top:10px">연결 못 한 파일:<br>${unknown.map(esc).join('<br>')}<br>이 파일들은 문항 카드의 [MP3 올리기]로 직접 연결해 주세요.</p>` : ''}${failMsg ? `<p class="small" style="color:var(--coral-600)">${esc(failMsg)}</p>` : ''}<p class="small muted" style="margin-top:8px">번호가 틀리게 연결됐으면 그 문항 카드에서 [파일 바꾸기]로 고칠 수 있어요.</p>` });
  },
  async tMaster(input) {
    const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    const done = busy('1회분 MP3를 저장하는 중이에요…');
    try {
      const r = await Store.putAudio(f, T.draft.id, (p) => done.update(`1회분 MP3를 올리는 중이에요… ${Math.round(p * 100)}%`)); T.draft.master = { key: r.key, name: r.name, size: r.size };
      T.masterUrl = await Store.audioUrl(r.key);
      T.draft.items.forEach((it) => { if (!it.audio || it.audio.src === 'tts') it.audio = { src: 'master', start: null, end: null }; });
    } catch (e) { console.error(e); done(); return toast('파일을 저장하지 못했어요.'); }
    done(); markDirty(); tRender();
    toast('1회분 파일을 올렸어요. [쉬는 구간으로 자동 나누기]를 눌러 보세요.', 3200);
  },
  async tQImg(input) { const i = +input.dataset.i, f = input.files && input.files[0]; input.value = ''; if (f) tQUpload(i, f); },
  async tItemFile(input) {
    const f = input.files && input.files[0], i = +input.dataset.i; input.value = ''; if (!f) return;
    const done = busy('MP3를 올리는 중이에요…');
    let r; try { r = await Store.putAudio(f, T.draft.id, (p) => done.update(`MP3를 올리는 중이에요… ${Math.round(p * 100)}%`)); } catch (e) { done(); return toast(esc(e.message || '올리지 못했어요.')); }
    done(); T.draft.items[i].audio = { src: 'file', key: r.key, name: r.name };
    tRenderItem(i); markDirty();
  },
  async tSave() {
    const d = T.draft;
    if (Store.offline) return showModal({ title: `${ICON.alert} 서버에 연결되지 않았어요`, html: '<p>지금 저장하면 이 기기에만 남고 학생들에게 보이지 않아요.<br>인터넷을 확인하고 <b>새로고침</b>한 뒤 다시 저장해 주세요. (고친 내용은 새로고침 전에 메모해 두세요)</p>' });
    $$('.ed-item.err').forEach((e) => e.classList.remove('err'));
    const errs = tValidate(d);
    if (errs.length) {
      errs.forEach((e) => { if (e.i != null) { const el = $('#ei-' + e.i); if (el) el.classList.add('err'); } });
      await showModal({ title: `${ICON.alert} 저장하기 전에 확인해 주세요`, html: `<ul style="margin:0;padding-left:20px">${errs.slice(0, 6).map((e) => `<li>${esc(e.msg)}</li>`).join('')}</ul>${errs.length > 6 ? `<p class="small muted">외 ${errs.length - 6}개</p>` : ''}` });
      const first = errs.find((e) => e.i != null); if (first) { const el = $('#ei-' + first.i); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } else window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const done = busy('저장하는 중이에요…');
    try {
      const saved = await Store.saveSet(tCleanSet(d)), regraded = !!saved._regraded; delete saved._regraded;
      T.draft = Object.assign(JSON.parse(JSON.stringify(saved)), { items: saved.items.map(normalizeItem) });
      T.dirty = false; await tLoad();
      done(); tRender();
      toast((T.draft.published !== false ? '저장했어요. 학생 화면에 공개됐어요.' : '저장했어요. (학생에게는 아직 숨김)') + (regraded ? '<br>📝 정답이 바뀌어서 이미 낸 학생들의 실전 문제 점수를 다시 매겼어요.' : ''), regraded ? 4200 : 3000);
      return;
    } catch (e) { console.error(e); done(); return toast(esc(e.message || '저장하지 못했어요.'), 3600); }
  },
  tPreview() { startPreview(); },
  async tWipe() {
    const sure = await confirmModal('정말 모두 지울까요?', '이 기기에 저장된 학습 세트, MP3, 학생 PIN, 받아쓰기 기록, 녹음, 제출 기록이 모두 삭제돼요.', '모두 삭제', 'danger');
    if (!sure) return;
    tStopAudio(); stopAllAudio(); await Store.wipe();
    Object.assign(state, { view: 'login', student: null, teacher: false, setId: null, set: null, progress: null, login: { klass: '' } });
    Object.assign(T, { mode: 'list', draft: null, dirty: false });
    render(); toast('이 기기의 테스트 기록을 모두 지웠어요.');
  },
  async tOpenSub(el, id) {
    const done = busy('제출 내용을 불러오는 중이에요…');
    try { T.cur = await Store.getSubmission(id); } catch (e) { done(); return toast(esc(e.message || '불러오지 못했어요.')); }
    done(); T.subId = id; T.mode = 'detail'; tRender(false);
  },
  tBackSubs() { T.mode = 'list'; T.tab = 'subs'; tRender(false); },
  async tFb(el, id) {
    const text = ($('#fbText').value || '').trim().slice(0, 100);
    try { const s = await Store.setFeedback(id, text); const f = { feedback: s.feedback, feedbackAt: s.feedbackAt }; Object.assign(T.cur || {}, f); const k = T.subs.findIndex((x) => x.id === id); if (k >= 0) Object.assign(T.subs[k], f); }
    catch (e) { return toast(esc(e.message || '저장하지 못했어요.')); }
    tRender(); toast(text ? '피드백을 저장했어요.' : '피드백을 지웠어요.');
  },
});
