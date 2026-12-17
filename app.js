'use strict';
const DISCLAIMER = '투자 참고용 신호이며 매매 판단과 책임은 사용자에게 있음';
const KEY = 'macd.connection';
const DATA_KEY = 'macd.data';
const view = document.getElementById('view');
const nav = document.getElementById('nav');
let data = null;
let filter = 'all';
let errorText = '';
let busy = false;
// "지금 실행": idle | sending | waiting | done | failed. 화면을 나가도 요청은 계속되고, 결과는 포트폴리오 카드에 남는다.
let manualRun = { phase: 'idle', id: '', text: '' };

const storage = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  remove(k) { localStorage.removeItem(k); },
};

/** 시트에서 온 글자는 항상 textContent로 넣는다 (HTML로 해석하지 않음). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== false && c != null && c !== ''));
  return el;
}

/** 비밀번호를 보내도 되는 주소인가: Apps Script 웹 앱 또는 개발용 localhost. */
function allowedUrl(text) {
  try {
    const u = new URL(text);
    if (u.protocol === 'https:' && u.hostname === 'script.google.com') return true;
    return ['localhost', '127.0.0.1'].includes(u.hostname);
  } catch { return false; }
}

async function api(action, extra = {}, conn = storage.get(KEY)) {
  // Content-Type을 지정하지 않아야 Apps Script가 받을 수 있는 단순 요청이 된다
  const res = await fetch(conn.url, { method: 'POST', body: JSON.stringify({ token: conn.token, action, ...extra }) });
  if (!res.ok) throw new Error(`서버 응답 오류 (${res.status})`);
  const body = await res.json();
  if (!body.ok) throw new Error(body.error === 'unauthorized' ? '앱 비밀번호가 맞지 않아요'
    : body.error === '알 수 없는 요청' ? 'Apps Script를 새 버전으로 다시 배포해 주세요' : body.error);
  return body;
}

async function refresh() {
  busy = true; render();
  try {
    data = await api('read');
    storage.set(DATA_KEY, data);
    forgetLoaded();
    errorText = '';
  } catch (e) {
    errorText = `새로 불러오지 못했어요: ${e.message}`;
  }
  busy = false; render();
}

// ---------------- 연결 화면 ----------------
function connectView() {
  const url = h('input', { type: 'url', autocomplete: 'off', placeholder: 'https://script.google.com/macros/s/…/exec' });
  const token = h('input', { type: 'password', autocomplete: 'off' });
  const submit = async (ev) => {
    ev.preventDefault();
    const conn = { url: url.value.trim(), token: token.value.trim() };
    if (!allowedUrl(conn.url)) { errorText = 'Apps Script 웹 앱 주소(https://script.google.com/…)를 넣어 주세요'; return render(); }
    try {
      data = await api('read', {}, conn);
      storage.set(KEY, conn); storage.set(DATA_KEY, data);
      errorText = '';
      location.hash = '#signals';
    } catch (e) { errorText = `연결하지 못했어요: ${e.message}`; }
    render();
  };
  return [
    h('h1', {}, 'MACD 신호'),
    h('p', { class: 'sub' }, '처음 한 번만 연결하면 돼요.'),
    errorText && h('p', { class: 'error', role: 'alert' }, errorText),
    h('form', { class: 'card', onsubmit: submit },
      h('label', {}, '웹 앱 주소', url),
      h('label', {}, '앱 비밀번호', token),
      h('button', { class: 'button primary', type: 'submit' }, '연결')),
    h('p', { class: 'small center' }, DISCLAIMER),
  ];
}

// ---------------- 신호 화면 ----------------
const isBuy = (r) => r['신호'].includes('매수');
const isProv = (r) => r['확정여부'].startsWith('잠정');
const isCancel = (r) => r['확정여부'].startsWith('취소');

function badge(text, kind) { return h('span', { class: `badge ${kind}` }, text); }

function signalCard(r) {
  const status = r['확정여부'].split(' ')[0];
  const date = (r['확정여부'].match(/\((.*)\)/) || [])[1] || '';
  return h('article', { class: 'card' },
    h('div', { class: 'row' },
      h('div', {}, h('b', { class: 'name' }, stockLink(r['종목코드'], r['종목명'])), ' ', h('span', { class: 'code' }, r['종목코드'])),
      h('div', { class: 'badges' },
        status === '잠정' && badge('잠정', 'prov'),
        status === '취소' && badge('취소', ''),
        badge(r['신호'], isCancel(r) ? '' : isBuy(r) ? 'buy' : 'sell'))),
    h('p', { class: 'reason' }, r['신호 사유']),
    h('div', { class: 'facts' },
      h('div', {}, '권장 비중', h('b', {}, r['권장 비중(%)'] ? `${r['권장 비중(%)']}%` : '-')),
      h('div', {}, '지금 구간', h('b', {}, r['월말 판정 구간'] || '-')),
      h('div', {}, '기준일', h('b', {}, date.slice(5) || '-'))));
}

function holdingsSummary(rows) {
  const held = rows.filter((r) => r['구분'] === '보유');
  if (!held.length) return null;
  const order = { '현금 구간': 0, '보유 구간': 1 };
  held.sort((a, b) => (order[a['월말 판정 구간']] ?? 2) - (order[b['월말 판정 구간']] ?? 2));
  const cash = held.filter((r) => r['월말 판정 구간'] === '현금 구간').length;
  return h('section', { class: 'stack' },
    h('h2', {}, '보유종목 지금 구간', h('span', { class: 'accent' }, `현금 구간 ${cash} / ${held.length}`)),
    h('p', { class: 'small' }, '월말까지 현금 구간이면 매도 신호가 나와요. 지금은 참고용이에요.'),
    h('div', { class: 'list' }, held.map((r) => h('div', { class: 'line' },
      h('div', {}, h('div', { class: 'title' }, stockLink(r['종목코드'], r['종목명'])), h('div', { class: 'small' }, r['종목코드'])),
      badge(r['월말 판정 구간'] || r['상태'], r['월말 판정 구간'] === '보유 구간' ? 'buy' : r['월말 판정 구간'] ? 'sell' : '')))));
}

function signalsView() {
  const rows = data?.signals ?? [];
  const signals = rows.filter((r) => r['신호'] && r['신호'] !== '없음');
  const pass = (r) => filter === 'all' || (filter === 'prov' ? isProv(r) : !isCancel(r) && (filter === 'buy') === isBuy(r));
  const shown = signals.filter(pass);
  const held = shown.filter((r) => r['구분'] === '보유');
  const watch = shown.filter((r) => r['구분'] === '관심');
  const failed = rows.filter((r) => r['상태'] === '데이터오류').length;
  const section = (title, note, list) => list.length > 0 &&
    h('section', { class: 'stack' }, h('h2', {}, title, note && h('span', { class: 'accent' }, note)), list.map(signalCard));
  return [
    h('header', { class: 'header' },
      h('div', {}, h('h1', {}, '오늘의 신호'),
        h('p', { class: 'sub' }, data?.updated ? `${data.updated} 갱신` : '아직 데이터가 없어요')),
      h('div', { class: 'badges' }, h('a', { class: 'chip', href: '#history' }, '이력'),
        h('button', { class: 'chip', onclick: refresh, disabled: busy }, busy ? '불러오는 중' : '새로고침'))),
    errorText && h('p', { class: 'error', role: 'alert' }, errorText),
    data?.paper?.rule && data.paper.rule !== 'A' && h('p', { class: 'notice' }, h('b', {}, `실제 알림 규칙: ${data.paper.rule_name}`),
      ' · 아래 A 신호는 참고용이에요. 목표 비중은 ', h('a', { href: '#paper' }, '시험 화면'), '에서 보세요.'),
    signals.some(isProv) && h('p', { class: 'notice' }, h('b', {}, '잠정'), ' 신호는 월말 장중 가격 기준이에요. 다음 거래일 아침에 종가로 확정 또는 취소돼요.'),
    signals.length > 0 && h('div', { class: 'filters', role: 'group', 'aria-label': '신호 필터' },
      [['all', '전체'], ['buy', '매수'], ['sell', '매도'], ['prov', '잠정']].map(([id, label]) =>
        h('button', { class: 'chip', 'aria-pressed': String(filter === id), onclick: () => { filter = id; render(); } }, label))),
    section('보유종목', '매도 신호 우선 표시', held),
    section('관심종목', '', watch),
    signals.length === 0 && h('div', { class: 'card' }, h('b', {}, '새 신호가 없어요'),
      h('p', { class: 'reason' }, '신호는 매달 마지막 거래일 종가를 기준으로 나와요.')),
    holdingsSummary(rows),
    failed > 0 && h('p', { class: 'small' }, `시세를 받지 못한 종목 ${failed}개 (신호 탭에서 확인)`),
    h('p', { class: 'small center' }, DISCLAIMER),
  ];
}

// ---------------- 지금 실행 ----------------
const MANUAL_POLL_MS = 8000;
const MANUAL_TIMEOUT_MS = 10 * 60 * 1000;

function manualSummary(result) {
  if (result.status === '실패') return { phase: 'failed', text: `실패: ${result.memo || '원인을 알 수 없어요'}` };
  if (!result.items.length) return { phase: 'done', text: '해당 종목 없음' };
  return { phase: 'done', text: `알림 ${result.alerts}건 · 변곡 ${result.items.length}건 (포트폴리오 화면에서 확인)` };
}

async function runNow() {
  if (manualRun.phase === 'sending' || manualRun.phase === 'waiting') return;
  manualRun = { phase: 'sending', id: '', text: '실행을 요청하는 중…' }; render();
  try {
    const started = await api('manualRun');
    manualRun = { phase: 'waiting', id: started.requestId, text: 'GitHub에서 실행 중이에요 (보통 2~4분)' }; render();
    const until = Date.now() + MANUAL_TIMEOUT_MS;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, MANUAL_POLL_MS));
      const { manual } = await api('manualResult').catch(() => ({}));
      if (manual && manual.requestId === started.requestId) {
        data.manual = manual; storage.set(DATA_KEY, data);
        manualRun = { id: started.requestId, ...manualSummary(manual) };
        return render();
      }
    }
    manualRun = { phase: 'failed', id: started.requestId, text: '결과를 아직 받지 못했어요. GitHub 실행이 늦거나 실패했을 수 있어요. 잠시 뒤 포트폴리오 화면을 확인해 주세요' };
  } catch (e) {
    manualRun = { phase: 'failed', id: '', text: `실행하지 못했어요: ${e.message}` };
  }
  render();
}

// ---------------- 자동 수동 실행 시각 ----------------
const AUTO_MAX = 3;
const AUTO_DEFAULTS = ['14:30', '11:30', '09:30', '13:00'];
const autoList = (text) => String(text ?? '').split(';').filter((x) => /^\d\d:\d\d=[01]$/.test(x))
  .map((x) => ({ time: x.slice(0, 5), on: x.endsWith('=1') }));
const autoText = (list) => list.map((x) => `${x.time}=${x.on ? 1 : 0}`).join(';');
const autoTimeOptions = () => Array.from({ length: 145 }, (_, i) => `${String(8 + Math.floor(i / 12)).padStart(2, '0')}:${String(i % 12 * 5).padStart(2, '0')}`);

function autoView(p) {
  const list = autoList(p.auto_times);
  const save = (next) => savePref('auto_times', autoText(next));
  const options = autoTimeOptions();
  const rows = list.map((x, i) => {
    const choices = options.includes(x.time) ? options : [...options, x.time].sort();
    return h('div', { class: 'line' },
      h('div', { class: 'auto-time' },
        h('select', { 'aria-label': `자동 실행 시각 ${i + 1}`, disabled: !p.master, onchange: (e) => {
          const t = e.target.value;
          if (list.some((y, j) => j !== i && y.time === t)) { errorText = '같은 시각은 한 번만 넣을 수 있어요'; return render(); }
          save(list.map((y, j) => j === i ? { ...y, time: t } : y));
        } }, choices.map((t) => h('option', { value: t, selected: t === x.time }, t))),
        h('button', { class: 'chip', onclick: () => save(list.filter((_, j) => j !== i)), 'aria-label': `${x.time} 삭제` }, '삭제')),
      toggle(`자동 실행 ${x.time}`, x.on, () => save(list.map((y, j) => j === i ? { ...y, on: !y.on } : y))));
  });
  const next = AUTO_DEFAULTS.find((t) => !list.some((x) => x.time === t)) ?? '10:00';
  return [
    h('h2', {}, '자동 수동 실행 시각'),
    h('div', { class: 'list' }, rows.length ? rows : h('div', { class: 'line' }, h('div', { class: 'small' }, '등록된 시각이 없어요'))),
    h('button', { class: 'button', disabled: list.length >= AUTO_MAX,
      onclick: () => save([...list, { time: next, on: false }]) }, list.length >= AUTO_MAX ? `최대 ${AUTO_MAX}개까지 넣을 수 있어요` : '시각 추가'),
    h('p', { class: 'small' }, '평일(한국 휴장일 제외)에 켜 둔 시각이 되면 "지금 실행"과 같은 판정·알림을 자동으로 해요. 5분 단위로 확인해서 몇 분 늦을 수 있어요.'),
  ];
}

// ---------------- 설정 화면 ----------------
const DEFAULT_PREFS = { master: true, paper: true, inflect_month: true, inflect_week: true, exit: true, sell_watch: true, newbuy: true, prov: true, result: true, error: true, quiet: false, quiet_start: '22:00', quiet_end: '07:00', auto_times: '14:30=0' };
const KINDS = [
  ['exit', '보유종목 매도', '전량 매도 신호 · 맨 먼저 보내요'],
  ['newbuy', '매수 신호', '월말 판정에서 새로 매수 구간이 된 종목'],
  ['sell_watch', '관심종목 매도', '관심종목의 매도 신호'],
  ['prov', '월말 장중 잠정 신호', '끄면 다음 거래일에 확정된 신호만 받아요'],
  ['result', '잠정 신호 취소 결과', '종가 기준으로 취소된 신호'],
  ['error', '실행 오류', '앱 실행 실패, 시세를 못 받은 종목'],
  ['inflect_month', '월봉 변곡 알림', '월봉 MACD 히스토그램의 방향이 바뀐 달 · 매매 신호가 아니에요'],
  ['inflect_week', '주봉 변곡 알림', '주봉 MACD 히스토그램의 방향이 바뀐 주 · 매매 신호가 아니에요'],
  ['paper', '[시험] 월간 요약', '시험 장부의 월말 판정 결과 · 매매 알림이 아니에요'],
];

function prefs() {
  const out = { ...DEFAULT_PREFS };
  for (const [k, v] of Object.entries(data?.prefs ?? {})) {
    if (typeof DEFAULT_PREFS[k] === 'boolean') out[k] = String(v).toLowerCase() === 'true';
    else if (k in DEFAULT_PREFS) out[k] = v;
  }
  return out;
}

async function savePref(key, value) {
  const next = { ...prefs(), [key]: value };
  const before = data.prefs;
  data.prefs = next; render();
  try {
    await api('savePrefs', { prefs: next });
    storage.set(DATA_KEY, data);
    errorText = '';
  } catch (e) {
    data.prefs = before;
    errorText = `저장하지 못했어요: ${e.message}`;
  }
  render();
}

const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let subscribed = false;

async function checkSubscription() {
  if (!pushSupported) return;
  const reg = await navigator.serviceWorker.ready;
  subscribed = Notification.permission === 'granted' && !!(await reg.pushManager.getSubscription());
  render();
}

const keyBytes = (base64url) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function enablePush() {
  try {
    if (!data?.vapidPublicKey) throw new Error('PC에서 push-setup을 먼저 실행해 주세요');
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('알림 권한이 꺼져 있어요. 브라우저 설정에서 허용해 주세요');
    const reg = await navigator.serviceWorker.ready;
    const old = await reg.pushManager.getSubscription();
    if (old) await old.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.vapidPublicKey) });
    await api('subscribe', { subscription: sub.toJSON() });
    subscribed = true;
    errorText = '';
  } catch (e) { errorText = `알림을 켜지 못했어요: ${e.message}`; }
  render();
}

async function disconnect() {
  try {
    if (pushSupported) {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await api('unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
    }
  } finally {
    storage.remove(KEY); storage.remove(DATA_KEY);
    data = null; subscribed = false; errorText = ''; watchRemoved = null; forgetLoaded();
    render();
  }
}

async function testNotification() {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('MACD 신호 테스트', { body: '이 기기에서 알림이 보여요 · 투자 참고용', icon: 'icon-192.png' });
}

function toggle(label, on, onclick, disabled) {
  return h('button', { class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': label, onclick, disabled });
}

function timeSelect(key, p) {
  const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);
  if (!hours.includes(p[key])) hours.push(p[key]);
  return h('select', { onchange: (e) => savePref(key, e.target.value) },
    hours.map((t) => h('option', { value: t, selected: t === p[key] }, t)));
}

function settingsView() {
  const p = prefs();
  return [
    h('header', {}, h('h1', {}, '알림 설정'),
      h('p', { class: 'sub' }, !pushSupported ? '이 브라우저는 알림을 지원하지 않아요' : subscribed ? '✓ 이 기기에서 알림 받는 중' : '이 기기는 아직 알림을 받지 않아요')),
    errorText && h('p', { class: 'error', role: 'alert' }, errorText),
    pushSupported && !subscribed && h('button', { class: 'button primary', onclick: enablePush }, '이 기기에서 알림 받기'),
    h('div', { class: 'list' }, h('div', { class: 'line' },
      h('div', {}, h('div', { class: 'title' }, '알림 받기'), h('div', { class: 'small' }, '새 신호가 있을 때만 와요')),
      toggle('알림 받기', p.master, () => savePref('master', !p.master)))),
    h('h2', {}, '지금 실행'),
    h('div', { class: 'list' }, h('div', { class: 'line' },
      h('div', {}, h('div', { class: 'title' }, '지금 현재가로 변곡 확인'),
        h('div', { class: 'small' }, '월봉·주봉 히스토그램 변곡을 잠정으로 판정해요. 5분에 한 번만 실행할 수 있어요')),
      h('button', { class: 'chip', onclick: runNow, disabled: ['sending', 'waiting'].includes(manualRun.phase) }, '지금 실행'))),
    manualRun.phase !== 'idle' && h('p', { class: manualRun.phase === 'failed' ? 'error' : 'notice', role: 'status' },
      manualRun.text, manualRun.phase === 'done' && manualRun.id && ' ', manualRun.phase === 'done' && h('a', { href: '#portfolio' }, '결과 보기')),
    ...autoView(p),
    h('h2', {}, '신호 종류별'),
    h('div', { class: 'list' }, KINDS.map(([id, title, desc]) => h('div', { class: 'line' },
      h('div', {}, h('div', { class: 'title' }, title), h('div', { class: 'small' }, desc)),
      toggle(title, p[id] && p.master, () => savePref(id, !p[id]), !p.master)))),
    h('h2', {}, '조용한 시간'),
    h('div', { class: 'list' },
      h('div', { class: 'line' },
        h('div', {}, h('div', { class: 'title' }, '소리·진동 없이 받기'), h('div', { class: 'small' }, '보유종목 매도 알림은 이 시간에도 소리로 알려요')),
        toggle('조용한 시간', p.quiet && p.master, () => savePref('quiet', !p.quiet), !p.master)),
      h('div', { class: 'times' }, h('label', {}, '시작', timeSelect('quiet_start', p)), h('label', {}, '끝', timeSelect('quiet_end', p)))),
    subscribed && h('button', { class: 'button', onclick: testNotification }, '이 기기에 테스트 알림 띄우기'),
    h('button', { class: 'button', onclick: disconnect }, '연결 해제'),
    h('p', { class: 'small center' }, "모든 알림에 '투자 참고용' 문구가 붙어요 · 자동 주문은 하지 않아요"),
  ];
}

// ---------------- 공통 ----------------
const PAGES = { signals: signalsView, settings: settingsView, history: historyView, portfolio: portfolioView, watch: watchView, backtest: backtestView, paper: paperView };

/** 시트에서 따로 받아 둔 것(차트·백테스트)은 새로고침하면 다시 받는다. */
function forgetLoaded() {
  for (const code of Object.keys(charts)) delete charts[code];
  backtest = null;
  paper = null;
}

function render() {
  const connected = !!storage.get(KEY);
  const [page, code] = location.hash.slice(1).split('/');
  nav.hidden = !connected;
  const tab = page !== 'history' && Object.hasOwn(PAGES, page) ? page : 'signals';
  for (const a of nav.querySelectorAll('a')) {
    if (a.hash === `#${tab}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const parts = !connected ? connectView()
    : page === 'stock' && /^\d[0-9A-Z]{5}$/.test(code) ? stockView(code)
    : (Object.hasOwn(PAGES, page) ? PAGES[page] : signalsView)();
  // 화면 조각이 배열을 품어도 요소를 하나씩 붙인다 (배열을 그대로 넘기면 DOM이 "[object HTMLDivElement]" 글자로 바꾼다)
  view.replaceChildren(...parts.flat(Infinity).filter(Boolean));
}

window.addEventListener('hashchange', () => { errorText = ''; watchAsk = ''; render(); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && storage.get(KEY)) refresh(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(checkSubscription);
data = storage.get(DATA_KEY);
render();
if (storage.get(KEY)) refresh();
