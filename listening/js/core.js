'use strict';
/* ================================================================
   일등급샘 리스닝 스튜디오 — 공통 부품 (core.js)
   ----------------------------------------------------------------
   · 설정, 아이콘, 저장소(Store), 채점기, 음성 플레이어, 녹음기, 팝업
   · ★ 3단계에서는 아래 Store 부분만 서버(API) 연결 코드로 바꿉니다.
   ================================================================ */

/* ---------- 1. 설정 (선생님이 바꿔도 되는 부분) ---------- */
const CONFIG = {
  APP_NAME: '일등급샘 리스닝 스튜디오',
  APP_SUB: '듣기 · 받아쓰기 · 쉐도잉',
  CLASSES: ['초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'], // 반/학년 버튼 (3단계에서 학생 명단의 반으로 바뀝니다)
  TEACHER_PASSWORD: '1234',   // PC에서 파일을 직접 열어 테스트할 때만 쓰는 비밀번호 (사이트에서는 cmacademy 선생님 코드로 로그인)
  RATES: [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2], // 받아쓰기·쉐도잉 속도 (실전 문제 풀 때는 1.0으로 고정)
  REWIND_SEC: 3,
  LOOP_GAP_MS: 900,
  TTS_BASE_RATE: 0.95,
  MAX_RECORD_SEC: 60,
  MIN_RECORD_SEC: 0.7,
  MIC_WAIT_SEC: 25,
  TEST_MODE: true,
};

/* ---------- 2. 샘플 학습 세트 ----------
   문항(item) 모양
   · type: 'full'(유형 A 전체 받아쓰기) | 'blank'(유형 B 빈칸) — script 안의 [대괄호]가 빈칸
   · script: 영어 스크립트. 대화문은 한 줄에 한 사람 (예: "M: Hello.")
   · audio: { src: 'tts' | 'file' | 'master', key, name, start, end }
       file   = 문항별 MP3 / master = 1회분 MP3의 start~end(초) 구간 / tts = 브라우저 음성
   · shadowing: 쉐도잉 필수 여부, shadowLine: 따라 읽을 줄(-1 = 전체), shadowStart/shadowEnd: 그 줄의 음성 구간 */
const SAMPLE_SETS = [
  {
    id: 'sample-m2-01',
    title: '중2 듣기 모의고사 1회 (샘플)',
    description: '문장 전체 받아쓰기와 빈칸 채우기가 섞인 5문항',
    items: [
      { id: 'q1', no: 1, type: 'full',  script: 'Excuse me, could you tell me where the nearest subway station is?', korean: '실례합니다, 가장 가까운 지하철역이 어디인지 알려 주시겠어요?', shadowing: true },
      { id: 'q2', no: 2, type: 'blank', script: 'I usually [take the bus] to school, but today I [walked] because the weather was so nice.', korean: '나는 보통 버스를 타고 학교에 가지만, 오늘은 날씨가 정말 좋아서 걸어갔어.', shadowing: true },
      { id: 'q3', no: 3, type: 'full',  script: "Don't forget to bring your science report by Friday.", korean: '금요일까지 과학 보고서 가져오는 것 잊지 마.', shadowing: false },
      { id: 'q4', no: 4, type: 'blank', script: 'The library will be [closed] this weekend [because of] the repair work.', korean: '도서관은 수리 작업 때문에 이번 주말에 문을 닫을 거예요.', shadowing: false },
      { id: 'q5', no: 5, type: 'full',  script: 'What do you think about joining the volunteer club with me?', korean: '나랑 같이 봉사 동아리에 가입하는 거 어떻게 생각해?', shadowing: true },
    ],
  },
  {
    id: 'sample-m1-01',
    title: '중1 기초 받아쓰기 (빠른 테스트용)',
    description: '짧은 문장 3개 — 처음부터 제출까지 빠르게 확인해 보세요',
    items: [
      { id: 'q1', no: 1, type: 'full',  script: 'I have a lot of homework today.', korean: '나는 오늘 숙제가 많아.', shadowing: true },
      { id: 'q2', no: 2, type: 'blank', script: 'She [is good at] playing the piano.', korean: '그녀는 피아노를 잘 쳐.', shadowing: true },
      { id: 'q3', no: 3, type: 'full',  script: 'Can I borrow your pencil?', korean: '네 연필 좀 빌려도 될까?', shadowing: false },
    ],
  },
  {
    id: 'sample-dialog-01',
    title: '대화문 받아쓰기 (샘플)',
    description: 'M:/W: 대화문 — 빈칸 채우기와 핵심 문장 쉐도잉',
    items: [
      { id: 'q1', no: 1, type: 'blank', script: "W: Hi, Tom. [What are you] doing this weekend?\nM: I'm going to [visit my grandparents] in Busan.\nW: That sounds great. Have a nice trip!", korean: '여: 안녕, 톰. 이번 주말에 뭐 해?\n남: 부산에 계신 조부모님 댁에 갈 거야.\n여: 좋겠다. 즐거운 여행 해!', shadowing: true, shadowLine: 1 },
      { id: 'q2', no: 2, type: 'full', script: 'M: Can you help me carry these boxes?\nW: Sure, no problem.', korean: '남: 이 상자들 나르는 거 도와줄 수 있어?\n여: 물론이지, 문제없어.', shadowing: true },
    ],
  },
];

/* ---------- 3. 아이콘 ---------- */
const S = (d, fill) => fill
  ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`
  : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  play: S('<path d="M8 5.6v12.8a1 1 0 0 0 1.53.85l10.1-6.4a1 1 0 0 0 0-1.7L9.53 4.75A1 1 0 0 0 8 5.6z"/>', true),
  pause: S('<rect x="6" y="5" width="4.3" height="14" rx="1.3"/><rect x="13.7" y="5" width="4.3" height="14" rx="1.3"/>', true),
  stop: S('<rect x="6" y="6" width="12" height="12" rx="2.2"/>', true),
  back: S('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4.5V9h4.5"/><text x="12" y="15.6" font-size="8.5" font-weight="800" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial">3</text>'),
  loop: S('<path d="M17 2.5l3.5 3.5L17 9.5"/><path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5"/><path d="M7 21.5L3.5 18 7 14.5"/><path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5"/>'),
  mic: S('<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 10.5v.5a7 7 0 0 0 14 0v-.5"/><path d="M12 18v3.5"/>'),
  headphones: S('<path d="M3.5 17v-5a8.5 8.5 0 0 1 17 0v5"/><path d="M20.5 18a2.5 2.5 0 0 1-2.5 2.5h-.5A1.5 1.5 0 0 1 16 19v-4a1.5 1.5 0 0 1 1.5-1.5h3zM3.5 18A2.5 2.5 0 0 0 6 20.5h.5A1.5 1.5 0 0 0 8 19v-4a1.5 1.5 0 0 0-1.5-1.5h-3z"/>'),
  swap: S('<path d="M7 3.5L3.5 7 7 10.5"/><path d="M3.5 7h13"/><path d="M17 13.5l3.5 3.5-3.5 3.5"/><path d="M20.5 17h-13"/>'),
  redo: S('<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M21 4.5V9h-4.5"/>'),
  check: S('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3"/>'),
  lock: S('<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>'),
  chevL: S('<path d="M15 5l-7 7 7 7"/>'),
  chevR: S('<path d="M9 5l7 7-7 7"/>'),
  user: S('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  eye: S('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: S('<path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 4"/><path d="M6.6 6.6A16.6 16.6 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  send: S('<path d="M21.5 2.5L10.5 13.5"/><path d="M21.5 2.5l-7 19-4-8-8-4z"/>'),
  info: S('<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="3"/>'),
  alert: S('<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5"/><path d="M12 17.5h.01" stroke-width="3"/>'),
  key: S('<circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8L20 3"/><path d="M17 6l3 3"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  trash: S('<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>'),
  copy: S('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  edit: S('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>'),
  upload: S('<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
  download: S('<path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
  file: S('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>'),
  up: S('<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>'),
  down: S('<path d="M12 5v14"/><path d="M6 13l6 6 6-6"/>'),
  wand: S('<path d="M4 20L15 9"/><path d="M15 4v2M15 12v2M11 8h2M17 8h2"/>'),
  chat: S('<path d="M4 5h16v11H9l-5 4z"/>'),
  list: S('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'),
  book: S('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>'),
};

/* ---------- 4. 공통 도구 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const uniq = (arr) => [...new Set(arr.filter((x) => x != null && x !== ''))];
function fmtDate(ts) { const d = new Date(ts); return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} (${'일월화수목금토'[d.getDay()]}) ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function fmtTime(s) { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; }
function fmtClock(s) { if (!Number.isFinite(s)) return ''; const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`; }
function parseClock(v) {
  v = String(v ?? '').trim(); if (!v) return null;
  const m = v.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/); if (m) return Math.round((+m[1] * 60 + +m[2]) * 10) / 10;
  const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
}
function hashPin(pin) { let h = 2166136261; const s = 'lss#' + pin; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('불러오기 실패: ' + src)); document.head.appendChild(s); }); }
const UA = navigator.userAgent || '';
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/i.test(UA);
const IS_KAKAO = /KAKAOTALK/i.test(UA);
const IS_INAPP = IS_KAKAO || /NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps/i.test(UA);

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
const ACTIONS = {}; // 버튼 동작 모음 (student.js · teacher.js에서 채움)

/* ---------- 5. 브라우저 저장 공간 ---------- */
function makeStore(kind) {
  const mem = {}; let ok = false;
  try { const s = window[kind]; s.setItem('__t', '1'); s.removeItem('__t'); ok = true; } catch (e) { /* 메모리 사용 */ }
  const st = ok ? window[kind] : null;
  return {
    get(k, d = null) { try { const v = st ? st.getItem(k) : mem[k]; return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { const s = JSON.stringify(v); try { st ? st.setItem(k, s) : (mem[k] = s); return true; } catch (e) { console.warn(e); return false; } },
    del(k) { try { st ? st.removeItem(k) : delete mem[k]; } catch (e) { /* ignore */ } },
    keys() { try { return st ? Object.keys(st) : Object.keys(mem); } catch (e) { return []; } },
  };
}
const LS = makeStore('localStorage');
const SS = makeStore('sessionStorage');
const KEY = {
  session: 'lss:session', lastClass: 'lss:lastClass', roster: 'lss:roster', rate: 'lss:rate',
  sets: 'lss:sets', hiddenSamples: 'lss:hiddenSamples', submissions: 'lss:submissions',
  progress: (sid, setId) => `lss:progress:${sid}:${setId}`,
};

/* 큰 파일(MP3·녹음) 보관함 — IndexedDB */
const BlobDB = (() => {
  const mem = new Map(); let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res) => {
      try {
        const r = indexedDB.open('lss-recordings', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('recs');
        r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  function run(mode, fn) {
    return open().then((db) => new Promise((res) => {
      if (!db) return res(null);
      try {
        const t = db.transaction('recs', mode); const req = fn(t.objectStore('recs'));
        t.oncomplete = () => res(req ? req.result : true);
        t.onerror = t.onabort = () => res(null);
      } catch (e) { res(null); }
    }));
  }
  return {
    async put(k, v) { const r = await run('readwrite', (s) => s.put(v, k)); if (r == null) { mem.set(k, v); return false; } return true; },
    async get(k) { if (mem.has(k)) return mem.get(k); return (await run('readonly', (s) => s.get(k))) || null; },
    async del(k) { mem.delete(k); await run('readwrite', (s) => { s.delete(k); return null; }); },
    async delPrefix(p) { for (const k of [...mem.keys()]) if (k.startsWith(p)) mem.delete(k); await run('readwrite', (s) => { s.delete(IDBKeyRange.bound(p, p + '\uffff')); return null; }); },
    async clear() { mem.clear(); await run('readwrite', (s) => { s.clear(); return null; }); },
  };
})();

/* ================================================================
   6. 데이터 창구 (Store)
   ★ 2단계: 이 기기(브라우저)에만 저장  →  3단계: 서버(Cloudflare R2)로 교체
   화면 코드는 모두 이 Store만 통해서 저장·불러오기를 합니다.
   ================================================================ */
const Store = {
  mode: 'local',
  _urls: new Map(),
  cachedUrl(key) { return this._urls.get(key) || ''; },
  async _blobUrl(key) {
    if (!key) return '';
    if (this._urls.has(key)) return this._urls.get(key);
    const r = await BlobDB.get(key);
    if (!r || !r.blob) return '';
    const u = URL.createObjectURL(r.blob); this._urls.set(key, u); return u;
  },
  _forget(key) { const u = this._urls.get(key); if (u) URL.revokeObjectURL(u); this._urls.delete(key); },

  /* --- 학습 세트 --- */
  async listSets() {
    const hidden = LS.get(KEY.hiddenSamples, []);
    return [...LS.get(KEY.sets, []), ...SAMPLE_SETS.map((s) => ({ ...s, sample: true, published: !hidden.includes(s.id) }))];
  },
  async saveSet(set) {
    const list = LS.get(KEY.sets, []); const i = list.findIndex((x) => x.id === set.id);
    const now = Date.now(); set.updatedAt = now; if (!set.createdAt) set.createdAt = now;
    if (i >= 0) list[i] = set; else list.unshift(set);
    if (!LS.set(KEY.sets, list)) throw new Error('이 기기의 저장 공간이 부족해요.');
    return set;
  },
  async deleteSet(id) {
    const list = LS.get(KEY.sets, []); const s = list.find((x) => x.id === id);
    LS.set(KEY.sets, list.filter((x) => x.id !== id));
    if (s) for (const k of audioKeysOf(s)) { this._forget(k); await BlobDB.del(k); }
  },
  async setPublished(set, on) {
    if (set.sample) { const h = LS.get(KEY.hiddenSamples, []).filter((x) => x !== set.id); if (!on) h.push(set.id); LS.set(KEY.hiddenSamples, h); return; }
    const list = LS.get(KEY.sets, []); const s = list.find((x) => x.id === set.id); if (!s) return;
    s.published = on; LS.set(KEY.sets, list);
  },

  /* --- 선생님 MP3 --- */
  async putAudio(file) {
    const key = 'aud::' + uid();
    const ok = await BlobDB.put(key, { blob: file, name: file.name || 'audio.mp3', type: file.type, size: file.size });
    return { key, name: file.name || 'audio.mp3', size: file.size, persisted: ok };
  },
  async putImage(file) { return this.putAudio(file); }, // 📝 문제 그림도 이 기기(IndexedDB)에 함께 보관
  async audioUrl(key) { return this._blobUrl(key); },
  async audioBlob(key) { const r = await BlobDB.get(key); return r && r.blob ? r.blob : null; },

  /* --- 학생 녹음 --- */
  async putRecording(key, rec) { this._forget(key); const ok = await BlobDB.put(key, rec); this._urls.set(key, URL.createObjectURL(rec.blob)); return ok; },
  async recordingUrl(key) { return this._blobUrl(key); },
  async deleteRecordings(prefix) { for (const k of [...this._urls.keys()]) if (k.startsWith(prefix)) this._forget(k); await BlobDB.delPrefix(prefix); },

  /* --- 제출 · 피드백 --- */
  async submit(payload) {
    await sleep(700);
    const list = LS.get(KEY.submissions, []); list.push(payload);
    if (!LS.set(KEY.submissions, list)) throw new Error('저장 공간이 부족해요.');
    return { ok: true, id: payload.id };
  },
  async listSubmissions() { return LS.get(KEY.submissions, []).slice().sort((a, b) => b.submittedAt - a.submittedAt); },
  async mySubmissions(st) { return (await this.listSubmissions()).filter((s) => s.student.klass === st.klass && s.student.name === st.name); },
  async setFeedback(id, text) {
    const list = LS.get(KEY.submissions, []); const s = list.find((x) => x.id === id); if (!s) throw new Error('제출 기록을 찾지 못했어요.');
    s.feedback = text; s.feedbackAt = Date.now(); LS.set(KEY.submissions, list); return s;
  },
  async wipe() {
    LS.keys().filter((k) => k.startsWith('lss:')).forEach((k) => LS.del(k));
    SS.del(KEY.session); for (const k of [...this._urls.keys()]) this._forget(k); await BlobDB.clear();
  },
};
function audioKeysOf(set) {
  const ks = []; if (set.master && set.master.key) ks.push(set.master.key);
  (set.items || []).forEach((it) => { if (it.audio && it.audio.key) ks.push(it.audio.key); });
  return ks;
}

/* ================================================================
   7. 채점기 — 대소문자·문장부호 무시, 단어 단위 비교, 화자 표시(M:, W:) 제외
   ================================================================ */
const SPK_RE = /^\s*([A-Z][A-Za-z.]{0,11}|[가-힣]{1,4})\s*:\s*/; // 줄 맨 앞의 "M:", "Woman:", "남:" 같은 화자 표시
const Grader = {
  clean(text) {
    return String(text || '')
      .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC`\u00B4]/g, "'")
      .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
      .replace(/[\u2013\u2014\u2026\/]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  },
  norm(w) {
    return w.toLowerCase()
      .replace(/[.,?!;:"()\[\]{}<>~*]/g, '')
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  },
  tokens(text) {
    const t = this.clean(text); if (!t) return [];
    return t.split(' ').map((w) => ({ raw: w, n: this.norm(w) })).filter((x) => x.n);
  },
  /* 여러 줄(대화문)을 단어로 — 줄 첫 단어에 줄바꿈(br)·화자(label) 정보를 붙임 */
  lineTokens(text) {
    const out = [];
    String(text || '').split(/\r?\n/).forEach((line) => {
      let label = null; const m = line.match(SPK_RE);
      if (m) { label = m[1]; line = line.slice(m[0].length); }
      this.tokens(line).forEach((t, k) => { if (k === 0) { if (out.length) t.br = true; if (label) t.label = label; } out.push(t); });
    });
    return out;
  },
  align(ans, stu) {
    const n = ans.length, m = stu.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) dp[i][0] = i;
    for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const c = ans[i - 1].n === stu[j - 1].n ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j - 1] + c, dp[i - 1][j] + 1, dp[i][j - 1] + 1);
    }
    const ops = []; let i = n, j = m;
    const A = (x, o) => { if (x.br) o.br = true; if (x.label) o.label = x.label; return o; };
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && ans[i - 1].n === stu[j - 1].n && dp[i][j] === dp[i - 1][j - 1]) { ops.push(A(ans[i - 1], { t: 'ok', a: ans[i - 1].raw })); i--; j--; }
      else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) { ops.push(A(ans[i - 1], { t: 'sub', a: ans[i - 1].raw, s: stu[j - 1].raw })); i--; j--; }
      else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) { ops.push(A(ans[i - 1], { t: 'miss', a: ans[i - 1].raw })); i--; }
      else { ops.push({ t: 'extra', s: stu[j - 1].raw }); j--; }
    }
    ops.reverse();
    return { ops, errors: ops.filter((o) => o.t !== 'ok').length, total: n };
  },
  score(total, errors) { return total ? Math.max(0, Math.round((100 * (total - errors)) / total)) : 0; },
  plain(script) { return String(script || '').replace(/\[([^\]]+)\]/g, '$1'); },
  parseBlanks(script) {
    const segs = []; const re = /\[([^\]]+)\]/g; let last = 0, m, bi = 0;
    while ((m = re.exec(script))) {
      if (m.index > last) segs.push({ k: 'text', v: script.slice(last, m.index) });
      segs.push({ k: 'blank', v: m[1].trim(), i: bi++ });
      last = re.lastIndex;
    }
    if (last < script.length) segs.push({ k: 'text', v: script.slice(last) });
    return segs;
  },
  gradeFull(answer, text) {
    const r = this.align(this.lineTokens(answer), this.lineTokens(text));
    return { ...r, score: this.score(r.total, r.errors), text: text || '' };
  },
  gradeBlanks(script, inputs) {
    let total = 0, errors = 0;
    const blanks = this.parseBlanks(script).filter((s) => s.k === 'blank').map((b, idx) => {
      const r = this.align(this.tokens(b.v), this.tokens((inputs || [])[idx] || ''));
      total += r.total; errors += r.errors; return r;
    });
    return { blanks, total, errors, score: this.score(total, errors), inputs: [...(inputs || [])] };
  },
};
const itemType = (it) => (it.type === 'blank' && /\[[^\]]+\]/.test(it.script) ? 'blank' : 'full');
const blankCount = (it) => Grader.parseBlanks(it.script || '').filter((s) => s.k === 'blank').length;

/* ---------- 스크립트 표시·읽기 도우미 ---------- */
const isMultiLine = (script) => scriptLines(script).length > 1;
function scriptLines(script) { return Grader.plain(script).split(/\r?\n/).map((s) => s.trim()).filter(Boolean); }
function markLabels(script) { return String(script || '').split('\n').map((l) => l.replace(SPK_RE, (m, lab) => `\u0001${lab}\u0002 `)).join('\n'); }
function fmtSeg(v) { return esc(v).replace(/\u0001([^\u0002]*)\u0002/g, '<b class="spk">$1:</b>').replace(/\n/g, '<br>'); }
function fmtScript(script) { return fmtSeg(markLabels(Grader.plain(script).trim())); }
function speakText(script) { return Grader.plain(script).split(/\r?\n/).map((l) => l.replace(SPK_RE, '').trim()).filter(Boolean).join('\n'); }
function srcOf(it) {
  const a = it.audio || {}, text = speakText(it.script);
  if (!it._url) return { text };
  if (a.src === 'master') return { text, url: it._url, start: a.start, end: a.end };
  return { text, url: it._url };
}
function shadowTextOf(it) { const ls = scriptLines(it.script); return it.shadowLine >= 0 && ls[it.shadowLine] ? ls[it.shadowLine] : Grader.plain(it.script).trim(); }
function shadowSrcOf(it) {
  const ls = scriptLines(it.script);
  if (!(it.shadowLine >= 0) || !ls[it.shadowLine]) return srcOf(it);
  const text = speakText(ls[it.shadowLine]);
  if (it._url && Number.isFinite(it.shadowStart) && Number.isFinite(it.shadowEnd) && it.shadowEnd > it.shadowStart) return { text, url: it._url, start: it.shadowStart, end: it.shadowEnd };
  return { text };
}
/* 화면에 쓸 세트 준비: 저장된 MP3의 재생 주소(_url)를 채워 넣음 */
async function prepareSet(set) {
  const s = JSON.parse(JSON.stringify(set));
  const masterUrl = s.master && s.master.key ? await Store.audioUrl(s.master.key) : '';
  for (const it of s.items) {
    const a = it.audio || {};
    if (a.src === 'file' && a.key) it._url = await Store.audioUrl(a.key);
    else if (a.src === 'master') it._url = masterUrl;
    else if (it.audioUrl) it._url = it.audioUrl;
    if (it.q && it.q.img && it.q.img.key) it._img = await Store.audioUrl(it.q.img.key); // 📝 문제 그림
  }
  return s;
}

/* ================================================================
   📝 실전 문제 (받아쓰기 전에 시험지처럼 푸는 객관식 · OMR)
   문항.q = { text 발문, img, n 보기 수, opts 보기 글(비우면 ①~⑤만), ans 정답(0부터 · 학생에게는 안 보냄), pt 배점, ty 유형, exp 해설 }
   채점: 서버 세트는 서버가 (정답을 학생에게 보내지 않으려고), 샘플·미리보기·이 기기 모드는 여기서
   ================================================================ */
const CIRCLED = ['①', '②', '③', '④', '⑤'];
const testItemsOf = (set) => (set && set.items ? set.items.filter((it) => it.q) : []);
function gradeTestLocal(set, answers) {
  const rows = []; let c = 0, pts = 0, max = 0;
  set.items.forEach((it, i) => {
    if (!it.q) return;
    const q = it.q, n = q.n || 5, a = Number.isInteger(answers[it.id]) && answers[it.id] >= 0 && answers[it.id] < n ? answers[it.id] : -1;
    const ans = Number.isInteger(q.ans) ? q.ans : -1, keyed = ans >= 0, ok = keyed && a === ans, pt = Number.isFinite(+q.pt) && q.pt !== '' && q.pt != null ? +q.pt : 1;
    if (keyed) { max += pt; if (ok) { c++; pts += pt; } }
    rows.push({ itemId: it.id, no: i + 1, a, ans, ok, keyed, pt, ty: q.ty || '', exp: q.exp || '' });
  });
  const t = rows.filter((r) => r.keyed).length, r2 = (v) => Math.round(v * 100) / 100;
  return { at: Date.now(), answers: Object.assign({}, answers), c, t, n: rows.length, pts: r2(pts), max: r2(max), sc: max ? Math.round((pts / max) * 100) : 0, mk: rows.map((r) => (!r.keyed ? '-' : r.ok ? 'o' : 'x')).join(''), rows };
}

/* ================================================================
   8. 원어민 음성 플레이어 (MP3 / MP3 구간 / TTS)
   ================================================================ */
const CPS = 14;
let _voice = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  if (_voice) return _voice;
  const vs = speechSynthesis.getVoices() || [];
  const en = vs.filter((v) => /^en[-_]US/i.test(v.lang));
  const prefer = ['Samantha', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Microsoft Guy', 'Ava', 'Allison', 'Alex'];
  for (const p of prefer) { const v = en.find((x) => x.name.includes(p)); if (v) return (_voice = v); }
  _voice = en.find((v) => v.localService) || en[0] || vs.find((v) => /^en/i.test(v.lang)) || null;
  return _voice;
}
if ('speechSynthesis' in window) { speechSynthesis.onvoiceschanged = () => { _voice = null; }; pickVoice(); }

const Player = {
  key: null, text: '', url: '', mode: 'tts', segStart: 0, segEnd: null,
  rate: 1, loop: false, playing: false, pos: 0,
  _once: false, _endCb: null, _token: 0, _segStart: 0, _segTime: 0, _boundary: -1, _gap: false,
  _timer: null, _watch: null, _loopT: null, _lastCancel: 0, _u: null, _listeners: [], _loaded: '', audio: null,

  init() {
    this.audio = new Audio(); this.audio.preload = 'auto';
    this.audio.addEventListener('ended', () => { if (this.mode === 'audio' && this.playing && !this._gap) this._onAudioEnd(); });
    this.audio.addEventListener('pause', () => { if (this.mode === 'audio' && !this.audio.ended && this.playing && !this._gap) { this.playing = false; this._stopWatch(); this._emit(); } });
    this.audio.addEventListener('timeupdate', () => this._emit());
    this.audio.addEventListener('loadedmetadata', () => this._emit());
    this.audio.addEventListener('error', () => { if (this.mode === 'audio' && this.url) { this.playing = false; this._emit(); toast('음원 파일을 불러오지 못했어요.'); } });
    const r = LS.get(KEY.rate); if (CONFIG.RATES.includes(r)) this.rate = r;
  },
  on(fn) { this._listeners.push(fn); },
  _emit() { this._listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } }); },

  /* src = { text, url, start, end } */
  load(key, src) {
    if (this.key === key) return;
    this.stop();
    this.key = key; this.text = src.text || ''; this.url = src.url || '';
    this.segStart = Number.isFinite(src.start) ? src.start : 0;
    this.segEnd = Number.isFinite(src.end) && src.end > this.segStart ? src.end : null;
    this.mode = this.url ? 'audio' : 'tts'; this.pos = 0;
    if (this.mode === 'audio' && this._loaded !== this.url) { this.audio.src = this.url; this._loaded = this.url; }
    if (this.mode === 'audio') this.audio.playbackRate = this.rate;
    this._emit();
  },
  play(opts = {}) {
    this._once = !!opts.once; this._endCb = opts.onEnd || null;
    if (this.mode === 'audio') {
      const a = this.audio; this.playing = true; this._gap = false; a.playbackRate = this.rate;
      const ct = a.currentTime || 0;
      const fresh = ct < this.segStart - 0.05 || (this.segEnd != null && ct >= this.segEnd - 0.05) || a.ended;
      const go = () => {
        if (fresh) { try { a.currentTime = this.segStart; } catch (e) { /* ignore */ } }
        const p = a.play(); this._startWatch();
        if (p && p.catch) p.catch((err) => { this.playing = false; this._stopWatch(); this._emit(); if (err.name !== 'AbortError') toast('재생할 수 없어요. 다시 눌러 주세요.'); });
      };
      if (fresh && a.readyState < 1) a.addEventListener('loadedmetadata', go, { once: true }); else go();
      this._emit(); return;
    }
    if (!('speechSynthesis' in window)) { toast('이 브라우저는 음성 읽기(TTS)를 지원하지 않아요.<br>크롬이나 사파리로 열어 주세요.'); return; }
    this._speakFrom(this.pos >= this.text.length - 1 ? 0 : this.pos);
  },
  playFromStart(opts) {
    this._halt(); this.pos = 0;
    if (this.mode === 'audio') { try { this.audio.currentTime = this.segStart; } catch (e) { /* ignore */ } }
    this.play(opts);
  },
  pause() {
    if (!this.playing) return;
    if (this.mode === 'audio') { this._token++; clearTimeout(this._loopT); this._gap = false; this._stopWatch(); this.audio.pause(); this.playing = false; }
    else { const p = this._gap ? 0 : this._wordStart(this._curPos()); this._halt(); this.pos = p; }
    this._emit();
  },
  toggle() { if (this.playing) this.pause(); else this.play(); },
  stop() {
    this._endCb = null; this._once = false;
    if (this.mode === 'audio') { this._token++; clearTimeout(this._loopT); this._stopWatch(); this.audio.pause(); try { if (this.audio.readyState >= 1) this.audio.currentTime = this.segStart; } catch (e) { /* ignore */ } }
    this._halt(); this.pos = 0; this.playing = false; this._emit();
  },
  back(sec = CONFIG.REWIND_SEC) {
    if (this.mode === 'audio') { try { this.audio.currentTime = Math.max(this.segStart, (this.audio.currentTime || 0) - sec); } catch (e) { /* ignore */ } this._emit(); return; }
    const cur = this._curPos();
    const target = this._wordStart(Math.max(0, cur - sec * CPS * this.rate));
    if (this.playing) { this._halt(); this._speakFrom(target); } else { this.pos = target; this._emit(); }
  },
  setRate(r) {
    this.rate = r; LS.set(KEY.rate, r);
    if (this.mode === 'audio') this.audio.playbackRate = r;
    else if (this.playing && !this._gap) { const p = this._wordStart(this._curPos()); this._halt(); this._speakFrom(p); }
    this._emit();
  },
  setLoop(on) { this.loop = on; this._emit(); },
  _segLen() { const d = this.audio.duration; const end = this.segEnd != null ? this.segEnd : (d && isFinite(d) ? d : 0); return Math.max(0, end - this.segStart); },
  progress() {
    if (this.mode === 'audio') { const L = this._segLen(); return L ? Math.min(1, Math.max(0, ((this.audio.currentTime || 0) - this.segStart) / L)) : 0; }
    return this.text.length ? Math.min(1, this._curPos() / this.text.length) : 0;
  },
  timeLabel() {
    if (this.mode !== 'audio') return '';
    const L = this._segLen(); if (!L) return '';
    return `${fmtTime(Math.max(0, (this.audio.currentTime || 0) - this.segStart))} / ${fmtTime(L)}`;
  },
  /* 구간 끝 감시 */
  _startWatch() {
    this._stopWatch();
    this._watch = setInterval(() => {
      if (this.mode !== 'audio' || !this.playing || this._gap) return;
      if (this.segEnd != null && this.audio.currentTime >= this.segEnd - 0.03) { this.audio.pause(); this._onAudioEnd(); }
      else this._emit();
    }, 60);
  },
  _stopWatch() { if (this._watch) { clearInterval(this._watch); this._watch = null; } },
  _onAudioEnd() {
    this._stopWatch();
    if (this.loop && !this._once) {
      const tk = ++this._token; this._gap = true; this.playing = true; this._emit();
      this._loopT = setTimeout(() => {
        if (tk !== this._token) return; this._gap = false;
        try { this.audio.currentTime = this.segStart; } catch (e) { /* ignore */ }
        this.audio.play().catch(() => {}); this._startWatch();
      }, CONFIG.LOOP_GAP_MS);
      return;
    }
    this.playing = false;
    try { this.audio.currentTime = this.segStart; } catch (e) { /* ignore */ }
    this._emit();
    const cb = this._endCb; this._endCb = null; this._once = false; if (cb) cb();
  },

  /* --- TTS 내부 처리 --- */
  _halt() {
    this._token++; clearTimeout(this._loopT); this._clearTimer(); this._gap = false;
    if ('speechSynthesis' in window) { speechSynthesis.cancel(); this._lastCancel = performance.now(); }
    this.playing = false;
  },
  _curPos() {
    if (!this.playing || this.mode !== 'tts') return this.pos;
    if (this._gap) return 0;
    if (this._boundary >= 0) return Math.min(this.text.length, this._boundary);
    const el = (performance.now() - this._segTime) / 1000;
    return Math.min(this.text.length, this._segStart + el * CPS * this.rate * CONFIG.TTS_BASE_RATE);
  },
  _wordStart(p) { p = Math.max(0, Math.min(Math.floor(p), this.text.length)); while (p > 0 && !/\s/.test(this.text[p - 1])) p--; return p; },
  _speakFrom(pos) {
    const token = ++this._token; const synth = window.speechSynthesis;
    this.pos = pos; this._segStart = pos; this._segTime = performance.now(); this._boundary = -1; this._gap = false; this.playing = true;
    const chunk = this.text.slice(pos);
    if (!chunk.trim()) { this._finish(token); return; }
    const u = new SpeechSynthesisUtterance(chunk); this._u = u;
    u.lang = 'en-US'; const v = pickVoice(); if (v) u.voice = v;
    u.rate = Math.max(0.5, Math.min(2, this.rate * CONFIG.TTS_BASE_RATE));
    u.onstart = () => { if (token === this._token) this._segTime = performance.now(); };
    u.onboundary = (e) => { if (token !== this._token) return; if (e.name && e.name !== 'word') return; this._boundary = pos + (e.charIndex || 0); };
    u.onend = () => { if (token === this._token) this._finish(token); };
    u.onerror = (e) => {
      if (token !== this._token) return;
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      this.playing = false; this._clearTimer(); this._emit();
      toast('음성을 재생하지 못했어요. 다시 눌러 주세요.');
    };
    const go = () => { if (token === this._token) synth.speak(u); };
    if (performance.now() - this._lastCancel < 200 || synth.speaking || synth.pending) { synth.cancel(); this._lastCancel = performance.now(); setTimeout(go, 120); }
    else go();
    this._startTimer(); this._emit();
  },
  _finish(token) {
    this._clearTimer();
    if (this.loop && !this._once) {
      this.pos = 0; this._gap = true; this.playing = true; this._emit();
      this._loopT = setTimeout(() => { if (token === this._token) this._speakFrom(0); }, CONFIG.LOOP_GAP_MS);
      return;
    }
    this.playing = false; this.pos = 0; this._emit();
    const cb = this._endCb; this._endCb = null; this._once = false; if (cb) cb();
  },
  _startTimer() { this._clearTimer(); this._timer = setInterval(() => this._emit(), 150); },
  _clearTimer() { if (this._timer) { clearInterval(this._timer); this._timer = null; } },
};

/* ================================================================
   9. 녹음기 (MediaRecorder + 실시간 음파)
   ================================================================ */
function pickMime() {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
}
const Recorder = {
  s: null, // 지금 진행 중인 녹음 1건 (녹음할 때마다 새로 만들어서 이전 녹음과 절대 섞이지 않게 함)
  isSupported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); },
  isLive() { return !!(this.s && this.s.rec); },
  async start({ canvas, onTick, onLimit, onReady }) {
    this._kill();
    const s = { chunks: [], cancelled: false, stream: null, rec: null, ctx: null, analyser: null, raf: 0, timer: 0, t0: 0, mime: '' };
    this.s = s;
    try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { s.ctx = new AC(); if (s.ctx.state === 'suspended') s.ctx.resume().catch(() => {}); } } catch (e) { s.ctx = null; }
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) { this._release(s); if (this.s === s) this.s = null; throw err; }
    if (s.cancelled || this.s !== s) { this._release(s); const e = new Error('cancelled'); e.name = 'RecCancelled'; throw e; }
    s.mime = pickMime();
    try { s.rec = new MediaRecorder(s.stream, s.mime ? { mimeType: s.mime } : undefined); }
    catch (e) { s.rec = new MediaRecorder(s.stream); }
    s.rec.ondataavailable = (e) => { if (e.data && e.data.size) s.chunks.push(e.data); };
    s.rec.start(250);
    s.t0 = performance.now();
    if (s.ctx) { try { const src = s.ctx.createMediaStreamSource(s.stream); s.analyser = s.ctx.createAnalyser(); s.analyser.fftSize = 1024; src.connect(s.analyser); } catch (e) { s.analyser = null; } }
    this._draw(s, canvas);
    s.timer = setInterval(() => { const sec = (performance.now() - s.t0) / 1000; onTick && onTick(sec); if (sec >= CONFIG.MAX_RECORD_SEC) onLimit && onLimit(); }, 200);
    onReady && onReady();
  },
  stop() {
    const s = this.s;
    return new Promise((resolve) => {
      if (!s) return resolve(null);
      this.s = null;
      if (!s.rec) { s.cancelled = true; this._release(s); return resolve(null); }
      const rec = s.rec, duration = (performance.now() - s.t0) / 1000;
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        const type = (rec.mimeType || s.mime || 'audio/webm').split(';')[0];
        const blob = new Blob(s.chunks, { type });
        rec.ondataavailable = null; this._release(s); resolve({ blob, duration, mime: type });
      };
      rec.onstop = finish;
      try { if (rec.state !== 'inactive') rec.stop(); else finish(); } catch (e) { finish(); }
      setTimeout(finish, 3000);
    });
  },
  _kill() {
    const s = this.s; if (!s) return;
    this.s = null; s.cancelled = true;
    try { if (s.rec) { s.rec.ondataavailable = null; if (s.rec.state !== 'inactive') s.rec.stop(); } } catch (e) { /* ignore */ }
    this._release(s);
  },
  _release(s) {
    clearInterval(s.timer); cancelAnimationFrame(s.raf);
    if (s.stream) s.stream.getTracks().forEach((t) => t.stop());
    if (s.ctx) s.ctx.close().catch(() => {});
    s.stream = null; s.ctx = null; s.analyser = null;
  },
  _draw(s, canvas) {
    if (!canvas) return;
    const g = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
    const BAR = 3 * dpr, GAP = 2.5 * dpr; let last = 0;
    const hist = new Array(Math.ceil(canvas.width / (BAR + GAP))).fill(0);
    const buf = s.analyser ? new Uint8Array(s.analyser.fftSize) : null;
    const loop = (ts) => {
      s.raf = requestAnimationFrame(loop);
      const W = canvas.width, H = canvas.height;
      let lvl;
      if (s.analyser) {
        s.analyser.getByteTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        lvl = Math.min(1, Math.pow(Math.sqrt(sum / buf.length) * 5, 0.8));
      } else lvl = 0.15 + 0.3 * Math.abs(Math.sin(ts / 170));
      if (ts - last > 45) { hist.push(lvl); last = ts; const max = Math.ceil(W / (BAR + GAP)); while (hist.length > max) hist.shift(); }
      g.clearRect(0, 0, W, H);
      const n = hist.length;
      for (let i = 0; i < n; i++) {
        const x = W - (n - i) * (BAR + GAP), h = Math.max(3 * dpr, hist[i] * H * 0.94);
        g.fillStyle = `rgba(239,90,79,${0.3 + 0.7 * (i / n)})`;
        if (g.roundRect) { g.beginPath(); g.roundRect(x, (H - h) / 2, BAR, h, BAR / 2); g.fill(); } else g.fillRect(x, (H - h) / 2, BAR, h);
      }
    };
    s.raf = requestAnimationFrame(loop);
  },
};

/* ================================================================
   10. 팝업 · 마이크 도움말
   ================================================================ */
function showModal({ title = '', html = '', actions = [{ label: '확인', value: true, kind: 'primary' }], dismissible = true, onOpen } = {}) {
  return new Promise((resolve) => {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${title ? `<h3>${title}</h3>` : ''}<div class="modal-body">${html}</div>
      <div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.kind ? 'btn-' + a.kind : 'btn-outline'}" data-i="${i}">${a.label}</button>`).join('')}</div></div>`;
    const close = (v) => { bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape' && dismissible) close(null); };
    bg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (b) { const a = actions[+b.dataset.i]; if (a.handler && a.handler(bg) === false) return; close(a.value); }
      else if (e.target === bg && dismissible) close(null);
    });
    document.addEventListener('keydown', onKey);
    $('#modal-root').appendChild(bg);
    if (onOpen) onOpen(bg, close);
  });
}
const confirmModal = (title, msg, okLabel = '확인', kind = 'primary') =>
  showModal({ title, html: `<p>${msg}</p>`, actions: [{ label: '취소', value: false }, { label: okLabel, value: true, kind }] });
function busy(msg) {
  const el = document.createElement('div'); el.className = 'modal-bg';
  el.innerHTML = `<div class="modal busy"><div class="spinner"></div><p><b class="busy-msg">${msg}</b></p></div>`;
  $('#modal-root').appendChild(el);
  const close = () => el.remove(); close.update = (m) => { const b = $('.busy-msg', el); if (b) b.innerHTML = m; };
  return close;
}
function micTipsHTML() {
  const tips = [];
  if (IS_INAPP) tips.push(['카카오톡 등 앱 안에서 열었다면', '오른쪽 아래(또는 위) <b>⋯ 메뉴 → 다른 브라우저로 열기</b>를 눌러 크롬·사파리에서 열어 주세요.']);
  if (IS_IOS) {
    tips.push(['아이패드 · 아이폰 (Safari)', '주소창 왼쪽 <b>가가(aA)</b> 버튼 → <b>웹 사이트 설정</b> → <b>마이크: 허용</b>']);
    tips.push(['그래도 안 되면', '<b>설정 앱 → Safari → 마이크 → 허용</b>으로 바꾼 뒤 새로고침해 주세요.']);
  } else if (IS_ANDROID) {
    tips.push(['안드로이드 (Chrome)', '주소창 왼쪽 <b>자물쇠(또는 조절) 아이콘</b> → <b>권한</b> → <b>마이크 허용</b>']);
  } else {
    tips.push(['PC (Chrome · Edge)', '① 주소창 <b>오른쪽 끝</b>에 <b>마이크 아이콘</b>이 보이면 눌러서 <b>허용</b>을 고르세요.<br>② 없으면 주소창 <b>왼쪽 자물쇠(또는 조절) 아이콘</b> → <b>마이크</b>를 <b>허용</b>으로 바꾸세요.']);
    tips.push(['그래도 안 되면 (Windows)', '<b>설정 → 개인 정보 및 보안 → 마이크</b>에서 마이크 액세스와 <b>데스크톱 앱의 마이크 액세스 허용</b>이 켜져 있는지 확인하세요.']);
  }
  if (location.protocol === 'file:') tips.push(['파일을 직접 열어 테스트 중이라면', '이 방식은 녹음할 때마다 허용을 다시 물어볼 수 있어요. <b>https:// 주소</b>로 열면 한 번만 허용하면 됩니다.']);
  return tips.map(([t, d]) => `<div class="tip"><b class="t">${t}</b>${d}</div>`).join('');
}
async function handleMicError(err, retryId) {
  const name = (err && err.name) || '';
  let title, body;
  if (/NotAllowed|PermissionDenied|Security/i.test(name)) {
    title = `${ICON.mic} 마이크 권한이 필요해요`;
    body = `<p>녹음을 하려면 마이크를 허용해야 해요.<br><b>주소창 왼쪽 <span class="lock-demo">${ICON.lock}자물쇠</span> 아이콘을 눌러 마이크 권한을 허용해 주세요.</b></p>
      <p class="small muted">허용한 뒤 페이지를 새로고침하면 녹음할 수 있어요. 지금까지 한 내용은 저장되어 있어요.</p>${micTipsHTML()}`;
  } else if (/NotFound|DevicesNotFound/i.test(name)) {
    title = `${ICON.alert} 마이크를 찾을 수 없어요`;
    body = '<p>이 기기에 연결된 마이크가 없는 것 같아요. 이어폰 마이크를 연결하거나 다른 기기로 시도해 주세요.</p>';
  } else if (name === 'MicTimeout') {
    title = `${ICON.mic} 마이크가 켜지지 않았어요`;
    body = `<p>브라우저가 마이크 사용을 <b>허용할지 묻는 중</b>인데, 아직 답을 받지 못했어요.</p>
      <p class="small muted">아래 방법으로 마이크를 허용한 뒤 <b>다시 시도</b>를 눌러 주세요. 지금까지 한 내용은 저장되어 있어요.</p>${micTipsHTML()}`;
  } else if (/NotReadable|TrackStart|Abort/i.test(name)) {
    title = `${ICON.alert} 마이크를 쓸 수 없어요`;
    body = '<p>다른 앱(카메라, 통화, 녹음 앱 등)이 마이크를 쓰고 있는 것 같아요. 그 앱을 닫고 다시 시도해 주세요.</p>';
  } else {
    title = `${ICON.alert} 녹음을 시작하지 못했어요`;
    body = `<p>잠시 후 다시 시도해 주세요. 계속 안 되면 선생님께 알려 주세요.</p>${micTipsHTML()}`;
  }
  const r = await showModal({ title, html: body, actions: [{ label: '닫기', value: false }, { label: '다시 시도', value: true, kind: 'primary' }] });
  if (r && retryId) ACTIONS.recStart(null, retryId);
}
function showRecUnsupported() {
  let body;
  if (!window.isSecureContext) body = '<p>녹음은 <b>https://</b> 로 시작하는 주소에서만 할 수 있어요.<br>선생님이 알려 준 정식 주소로 접속해 주세요.</p>';
  else body = `<p>이 브라우저는 녹음 기능을 지원하지 않아요.<br><b>최신 크롬(Chrome)</b> 또는 <b>사파리(iOS 14.3 이상)</b>로 열어 주세요.</p>${IS_INAPP ? micTipsHTML() : ''}`;
  showModal({ title: `${ICON.alert} 녹음을 할 수 없는 환경이에요`, html: body });
}
