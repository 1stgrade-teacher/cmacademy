'use strict';
/* ================================================================
   서버 연결 (remote.js) — 3단계
   · cmacademy 사이트(https)에서 열고, 서버의 Cloudflare R2 설정이 끝났으면
     자동으로 서버 저장 방식으로 바뀝니다.
   · 학생 로그인 = cmacademy 학생 명단(반 → 이름 → 본인번호)
   · 선생님 로그인 = cmacademy 선생님 코드 (관리 페이지와 같은 코드, 같은 저장 위치)
   · 파일로 직접 열거나 서버 설정 전이면 2단계처럼 이 기기에만 저장합니다.
   ================================================================ */
const API_URL = '/api/monthly';
async function api(action, body = {}) {
  let r, j = {};
  try { r = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(Object.assign({ action }, body)) }); }
  catch (e) { const err = new Error('인터넷 연결을 확인해 주세요.'); err.status = 0; throw err; }
  try { j = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok || j.ok === false) { const err = new Error(j.msg || `서버 오류가 났어요. (${r.status})`); err.status = r.status; err.data = j; throw err; }
  return j;
}
function putFile(url, blob, type, onProgress) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('PUT', url);
    if (type) x.setRequestHeader('Content-Type', type);
    x.upload.onprogress = (e) => { if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(new Error(`파일을 올리지 못했어요. (${x.status})`)));
    x.onerror = () => rej(new Error('파일을 올리지 못했어요. 인터넷 연결을 확인해 주세요.'));
    x.send(blob);
  });
}
const sidOf = (tok) => { try { return JSON.parse(atob(String(tok).split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).sid || ''; } catch (e) { return ''; } };

/* 로그인 정보 — cmacademy 강의 페이지 · 관리 페이지와 같은 자리에 저장해서 서로 이어져요 */
const Auth = {
  SESS: 'cm-learn-sess', TCODE: 'cm-teacher-code', TNAME: 'cm-teacher-name',
  student() {
    try {
      let o = JSON.parse(sessionStorage.getItem(this.SESS) || 'null');
      if (!o || !o.token || Date.now() - (o.at || 0) > 3 * 3600e3) {
        // 📸 과제 페이지(/과제/)에서 로그인한 그대로 이어서
        const m = JSON.parse(sessionStorage.getItem('cm-monthly-me') || 'null');
        o = m && m.token && m.exp > Date.now() ? { token: m.token, name: m.name, cls: m.cls, at: Date.now() } : null;
        if (!o) return null;
      }
      if (!o.sid) o.sid = sidOf(o.token);
      return o;
    } catch (e) { return null; }
  },
  setStudent(o) { try { o.at = Date.now(); sessionStorage.setItem(this.SESS, JSON.stringify(o)); } catch (e) { /* ignore */ } },
  clearStudent() { try { sessionStorage.removeItem(this.SESS); } catch (e) { /* ignore */ } },
  token() { const s = this.student(); return s ? s.token : ''; },
  code() { try { return localStorage.getItem(this.TCODE) || ''; } catch (e) { return ''; } },
  teacherName() { try { return localStorage.getItem(this.TNAME) || ''; } catch (e) { return ''; } },
  setTeacher(code, name) { try { localStorage.setItem(this.TCODE, code); localStorage.setItem(this.TNAME, name || ''); } catch (e) { /* ignore */ } },
  clearTeacher() { try { localStorage.removeItem(this.TCODE); localStorage.removeItem(this.TNAME); } catch (e) { /* ignore */ } },
};

const LocalStore = Object.assign({}, Store); // 2단계 방식 (녹음을 제출 전까지 이 기기에 보관할 때도 씀)
Object.assign(LocalStore, {
  async classes() { return CONFIG.CLASSES; },
  async getSubmission(id) { return (await LocalStore.listSubmissions.call(Store)).find((s) => s.id === id) || null; },
  async downloadUrl(key) { return Store._blobUrl(key); },
});
Object.assign(Store, { classes: LocalStore.classes, getSubmission: LocalStore.getSubmission, downloadUrl: LocalStore.downloadUrl });

const RemoteStore = {
  mode: 'remote',
  _rurls: new Map(), _dls: new Map(), _local: new Map(), hidden: [], _classes: null,
  _absorb(sets) { (sets || []).forEach((s) => Object.entries(s.urls || {}).forEach(([k, u]) => this._rurls.set(k, u))); },
  cachedUrl(key) { return String(key).startsWith('rec/') ? this._rurls.get(key) || '' : LocalStore.cachedUrl.call(Store, key); },

  /* --- 명단 · 로그인 --- */
  async classes() { if (!this._classes) this._classes = ((await api('classes')).classes || []).filter((c) => c && c !== '기타'); return this._classes; },
  async roster(cls) { return (await api('roster', { cls })).students || []; },
  async login(id, pin, setPin) { return api('login', { id, pin, setPin }); },
  async teacherHello(code) { return (await api('t_hello', { code })).me; },

  /* --- 학습 세트 --- */
  async listSets(opt = {}) {
    const j = opt.teacher ? await api('ls_t_sets', { code: Auth.code() }) : await api('ls_sets', { token: Auth.token(), want: (HWC.get() || {}).set || '' });
    this._absorb(j.sets); this.hidden = j.hidden || [];
    const own = j.sets.map((s) => { const x = Object.assign({}, s); delete x.urls; return x; });
    return [...own, ...SAMPLE_SETS.map((s) => ({ ...s, sample: true, published: !this.hidden.includes(s.id) }))];
  },
  async saveSet(set) { const j = await api('ls_t_save', { code: Auth.code(), set }); this._absorb([j.set]); const s = Object.assign({}, j.set); delete s.urls; if (j.regraded) s._regraded = true; return s; },
  async deleteSet(id) { await api('ls_t_del', { code: Auth.code(), id }); },
  async setPublished(set, on) { await api('ls_t_pub', { code: Auth.code(), id: set.id, on, sample: !!set.sample }); },

  /* --- 선생님 MP3: 브라우저가 R2로 바로 올림 --- */
  async putAudio(file, setId, onProgress) {
    const type = file.type || (/\.m4a$/i.test(file.name) ? 'audio/mp4' : /\.wav$/i.test(file.name) ? 'audio/wav' : 'audio/mpeg');
    const j = await api('ls_t_audio', { code: Auth.code(), setId, name: file.name, mime: type, size: file.size });
    await putFile(j.url, file, type, onProgress);
    this._local.set(j.key, URL.createObjectURL(file)); this._rurls.set(j.key, j.get);
    return { key: j.key, name: file.name, size: file.size, persisted: true };
  },
  async audioUrl(key) { return this._local.get(key) || this._rurls.get(key) || ''; },
  /* --- 📝 문제 그림: 브라우저가 R2로 바로 올림 --- */
  async putImage(file, setId) {
    const type = file.type || (/\.png$/i.test(file.name) ? 'image/png' : /\.gif$/i.test(file.name) ? 'image/gif' : /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg');
    const j = await api('ls_t_img', { code: Auth.code(), setId, name: file.name, mime: type, size: file.size });
    await putFile(j.url, file, type);
    this._local.set(j.key, URL.createObjectURL(file)); this._rurls.set(j.key, j.get);
    return { key: j.key, name: file.name || 'image', size: file.size, persisted: true };
  },
  /* --- 📝 실전 문제: 서버에서 채점 (처음 낸 답안만 기록) --- */
  async testSubmit(setId, answers) { return (await api('ls_test', { token: Auth.token(), setId, answers })).result; },
  async testPeek(setId) { return (await api('ls_test', { token: Auth.token(), setId, peek: 1 })).result || null; },
  /* --- 📤 TEST 관리용 내보내기 (OMR 정답표 줄 + 문제은행 모양) --- */
  async exportSet(id) { return api('ls_t_export', { code: Auth.code(), id }); },

  /* --- 녹음: 제출할 때까지는 이 기기에 보관, 제출할 때 R2로 올림 --- */
  async recordingUrl(key) { return String(key).startsWith('rec/') ? this._rurls.get(key) || '' : LocalStore.recordingUrl.call(Store, key); },
  async downloadUrl(key) { return this._dls.get(key) || this._rurls.get(key) || ''; },

  /* --- 제출 --- */
  async submit(payload, progress) {
    const recs = payload.recordings;
    progress && progress('제출 준비 중이에요…');
    const up = await api('ls_up', { token: Auth.token(), setId: payload.setId, items: recs.map((r) => ({ itemId: r.itemId, mime: r.mime })) });
    for (let i = 0; i < up.ups.length; i++) {
      const u = up.ups[i], r = recs.find((x) => x.itemId === u.itemId);
      const rec = r && (await BlobDB.get(r.key));
      if (!rec || !rec.blob) throw new Error('녹음 파일을 찾지 못했어요. 그 문장을 다시 녹음해 주세요.');
      progress && progress(`녹음을 올리는 중이에요… (${i + 1}/${up.ups.length})`);
      await putFile(u.url, rec.blob, r.mime || rec.blob.type || 'audio/webm');
      r.serverKey = u.key;
    }
    progress && progress('제출 내용을 저장하는 중이에요…');
    const body = {
      token: Auth.token(), subId: up.subId, setId: payload.setId,
      answers: payload.items.map((it) => ({ itemId: it.itemId, text: it.result ? it.result.text : '', inputs: it.result ? it.result.inputs : [], at: it.result ? it.result.at : 0 })),
      recordings: recs.filter((r) => r.serverKey).map((r) => ({ itemId: r.itemId, key: r.serverKey, duration: r.duration, mime: r.mime, size: r.size })),
    };
    if (String(payload.setId).startsWith('sample-')) {
      body.sample = { title: payload.setTitle, items: state.set.items.map((it) => ({ id: it.id, type: it.type, script: it.script, shadowing: it.shadowing, shadowLine: it.shadowLine, q: it.q })) };
      if (payload.test) body.test = { answers: payload.test.answers };
    }
    const j = await api('ls_submit', body);
    return { ok: true, id: j.id, no: j.id, avgScore: j.avgScore, submittedAt: j.submittedAt, recCount: j.recCount, reqDone: j.reqDone, reqTotal: j.reqTotal, hw: j.hw || null, test: j.test || null };
  },
  /* 📸 이미 낸 세트를 과제로 다시 받았을 때: 그 제출로 과제 기록 남기기 */
  async hwLink(subId) { return (await api('ls_hw_link', { token: Auth.token(), subId })).hw || null; },
  async listSubmissions() { return (await api('ls_t_subs', { code: Auth.code(), months: 6 })).list; },
  async getSubmission(id) {
    const j = await api('ls_t_sub', { code: Auth.code(), id });
    Object.entries(j.urls || {}).forEach(([k, u]) => this._rurls.set(k, u));
    Object.entries(j.dls || {}).forEach(([k, u]) => this._dls.set(k, u));
    return j.sub;
  },
  async mySubmissions() { return (await api('ls_my', { token: Auth.token() })).list || []; },
  async setFeedback(id, text) { const j = await api('ls_t_fb', { code: Auth.code(), id, text }); return { feedback: j.feedback, feedbackAt: j.feedbackAt }; },
  async check() { return api('ls_t_check', { code: Auth.code() }); },
  async wipe() { await LocalStore.wipe.call(Store); },
};

/* 시작할 때: 서버가 준비됐으면 서버 방식으로 */
Store.init = async function () {
  if (location.protocol === 'file:' || /[?&]local\b/.test(location.search)) return;
  try {
    let j = null, err = null;
    for (let i = 0; i < 3 && !j; i++) { try { j = await api('ls_ping'); } catch (e) { err = e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); } } // 잠깐 끊겨도 다시 시도
    if (!j) throw err || new Error('ping');
    if (j.ready) Object.assign(Store, RemoteStore);
    else { // 저장소 설정 전이어도, 사이트에서는 선생님 로그인을 cmacademy 선생님 코드로 (임시 비밀번호 1234 안 씀)
      Store.serverNote = '서버 저장소(Cloudflare R2) 설정 전이라, 지금은 이 기기에만 저장돼요.';
      Store.serverAuth = true; Store.teacherHello = RemoteStore.teacherHello;
    }
  } catch (e) { Store.serverNote = '서버에 연결하지 못했어요. 인터넷을 확인하고 새로고침해 주세요.'; Store.offline = true; Store.serverAuth = true; Store.teacherHello = RemoteStore.teacherHello; }
};
/* 로그인이 풀렸을 때(401) 공통 처리 */
function isRelogin(e) { return e && e.status === 401 && e.data && (e.data.relogin || e.data.error === 'login' || e.data.error === 'site'); }
