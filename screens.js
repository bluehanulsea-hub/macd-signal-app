'use strict';
// 종목 차트·신호 이력·포트폴리오·관심종목·백테스트 화면. 상태와 도우미(h, api, data …)는 app.js에 있다.

const charts = {};          // code -> {loading, chart, updated, error}
let chartSpan = 'd';
let historyFilter = 'all';
let historyCode = '';
let portfolioSort = 'name';   // name(가나다순) | gap | profit
let portfolioSource = 'all';   // all | held | watch (출처: 보유종목 탭 / 관심종목 탭)
let portfolioFilter = 'all';   // all | hold | cash (구간)
let watchDraft = { code: '', name: '', memo: '' };
let watchAsk = '';          // 삭제를 확인 중인 코드
let watchRemoved = null;    // 되돌리기용
let backtest = null;        // {loading, data, error}
let btGroup = '';
let btPeriod = '';
const btHidden = new Set();

const toNumber = (text) => { const v = parseFloat(String(text ?? '').replace(/,/g, '')); return Number.isFinite(v) ? v : null; };
const signed = (v, digits = 1) => v == null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
const tone = (v) => v == null || v === 0 ? '' : v > 0 ? 'up' : 'down';
const signalRows = () => data?.signals ?? [];
const rowOf = (code) => signalRows().find((r) => r['종목코드'] === code);
const stockLink = (code, name) => h('a', { class: 'stock', href: `#stock/${code}` }, name || code);
const footer = () => h('p', { class: 'small center' }, DISCLAIMER);
const errorBox = () => errorText && h('p', { class: 'error', role: 'alert' }, errorText);
const oldScript = () => data && data.watchlist === undefined &&
  h('p', { class: 'notice' }, '중계 스크립트가 예전 버전이에요. Apps Script를 새 버전으로 다시 배포해 주세요.');
const chips = (items, current, pick) => h('div', { class: 'filters', role: 'group' },
  items.map(([id, text]) => h('button', { class: 'chip', 'aria-pressed': String(current === id), onclick: () => { pick(id); render(); } }, text)));
const zoneBadge = (r) => badge(r['월말 판정 구간'] || r['상태'] || '-', r['월말 판정 구간'] === '보유 구간' ? 'buy' : r['월말 판정 구간'] ? 'sell' : '');

// ---------------- 종목 차트 ----------------
async function loadChart(code) {
  charts[code] = { loading: true };
  try {
    const body = await api('chart', { code });
    charts[code] = { chart: body.chart, updated: body.updated };
  } catch (e) { charts[code] = { error: e.message }; }
  render();
}

function stockView(code) {
  const row = rowOf(code);
  const listed = data?.watchlist?.find((w) => w.code === code);
  if (!charts[code]) loadChart(code);
  const state = charts[code];
  const head = h('header', {}, h('a', { class: 'back', href: '#signals' }, '← 오늘의 신호'),
    h('h1', {}, row?.['종목명'] || listed?.name || code),
    h('p', { class: 'sub' }, [code, row?.['구분'], state.updated && `${state.updated} 기준`].filter(Boolean).join(' · ')));
  const body = [];
  if (state.loading) body.push(h('p', { class: 'small' }, '차트를 불러오는 중…'));
  else if (state.error) body.push(h('p', { class: 'error' }, `차트를 불러오지 못했어요: ${state.error}`),
    h('button', { class: 'button', onclick: () => { delete charts[code]; render(); } }, '다시 시도'));
  else if (!state.chart) body.push(h('div', { class: 'card' }, h('b', {}, '아직 차트 데이터가 없어요'),
    h('p', { class: 'reason' }, '다음 자동 실행 뒤에 볼 수 있어요. 시세를 받지 못한 종목은 나오지 않아요.')));
  else body.push(...chartCards(state.chart, row?.['종목명'] || listed?.name || code));
  const facts = row && [['월말 판정 구간', row['월말 판정 구간']], ['MACD − 시그널 (월봉)', row['MACD−시그널']], ['월봉 국면', row['월봉 국면']],
    ['주봉', row['주봉 상태']], ['권장 비중', row['권장 비중(%)'] && `${row['권장 비중(%)']}%`],
    ['최근 신호', row['신호'] !== '없음' ? `${row['신호']} · ${row['확정여부']}` : '없음']];
  return [head, ...body,
    row && h('div', { class: 'card' }, h('h2', {}, '현재 지표'),
      h('dl', {}, facts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v || '-'))))),
    h('button', { class: 'button', onclick: () => { historyCode = code; location.hash = '#history'; } }, '이 종목 신호 이력 보기'),
    footer()];
}

const SPAN_TABS = [['d', '일'], ['w', '주'], ['m', '월']];
const spanName = (span) => ({ m: '월봉', w: '주봉', d: '일봉' })[span];
const shortDates = (bars) => bars.t.map((d) => d.slice(2));

/** 과거 월말 판정 지점을 그 날짜가 들어가는 봉에 표시. values는 표시를 붙일 선(종가 또는 MACD). */
function tradeMarks(c, bars, values) {
  return c.marks.map(([date, kind]) => {
    const index = date < bars.t[0] ? -1 : bars.t.findIndex((t) => t >= date);
    return index < 0 || values[index] == null ? null : { index, kind, value: values[index] };
  }).filter(Boolean);
}

/** 가격 차트 설정. tabs는 전체 화면에서 일·주·월을 바꿀 때 쓴다. */
function priceChart(c, span, stock) {
  const bars = c[span], name = spanName(span);
  const series = [{ label: '종가', values: bars.c, color: '#15181E' }];
  if (span === 'd') series.push({ label: 'MA5', values: bars.a, color: '#eb6834', dash: '5 3', width: 1.5 });
  return { dates: shortDates(bars), series, marks: tradeMarks(c, bars, bars.c), label: `${name} 종가 차트`, title: `${stock} · ${name} 가격`,
    tabs: { items: SPAN_TABS, current: span, pick: (id) => { chartSpan = id; return priceChart(c, id, stock); } } };
}

function macdChart(c, span, stock) {
  const bars = c[span], name = spanName(span);
  const hist = bars.m.map((v, i) => v == null || bars.s[i] == null ? null : v - bars.s[i]);
  return { dates: shortDates(bars), digits: 1, height: 160, bars: hist, marks: tradeMarks(c, bars, bars.m), label: `${name} MACD 차트`, title: `${stock} · ${name} MACD`,
    series: [{ label: 'MACD', values: bars.m, color: '#2a78d6' }, { label: '시그널', values: bars.s, color: '#eb6834' }],
    tabs: { items: SPAN_TABS, current: span, pick: (id) => { chartSpan = id; return macdChart(c, id, stock); } } };
}

function chartCards(c, stock) {
  const bars = c[chartSpan], name = spanName(chartSpan);
  const recent = bars.t.map((t, i) => [t, numberText(bars.c[i]), numberText(bars.m[i], 1), numberText(bars.s[i], 1)]).slice(-12).reverse();
  return [
    chips(SPAN_TABS, chartSpan, (id) => { chartSpan = id; }),
    chartSpan === 'm' && c.m.open && h('p', { class: 'small' }, '마지막 월봉은 진행 중이라 달라질 수 있어요.'),
    h('div', { class: 'card' }, h('h2', {}, `${name} 가격`),
      lineChart(priceChart(c, chartSpan, stock)),
      h('p', { class: 'small' }, '▲ 매수 · ▼ 매도: 지금 전략(월말 월봉 판정)을 과거에 적용해 다시 계산한 지점이에요. 실제로 보낸 알림과는 다를 수 있어요.')),
    h('div', { class: 'card' }, h('h2', {}, `${name} MACD`), lineChart(macdChart(c, chartSpan, stock)),
      h('p', { class: 'small' }, '▲▼는 위 가격 차트와 같은 날짜(월말 월봉 판정)예요. 이 차트의 두 선이 만나는 곳과는 다를 수 있어요.')),
    chartSpan === 'w' && h('div', { class: 'card' }, h('h2', {}, '주봉 RSI (14)', h('span', { class: 'accent' }, '음영 40~50')),
      lineChart({ dates: shortDates(c.w), digits: 1, height: 130, range: [0, 100], band: [40, 50], label: '주봉 RSI 차트',
        title: `${stock} · 주봉 RSI`, series: [{ label: 'RSI', values: c.w.r, color: '#4a3aa7' }] })),
    dataTable(['날짜', '종가', 'MACD', '시그널'], recent),
  ];
}

// ---------------- 신호 이력 ----------------
function historyView() {
  const perf = Object.fromEntries((data?.performance ?? []).map((p) => [p['기록키'], p]));
  const all = (data?.history ?? []).filter((r) => !historyCode || r['종목코드'] === historyCode);
  const shown = all.filter((r) => historyFilter === 'all' || (historyFilter === 'buy') === r['신호'].includes('매수'));
  const confirmed = shown.filter((r) => r['확정여부'] === '확정');
  const cancelled = shown.filter((r) => r['확정여부'] === '취소').length;
  const after = confirmed.map((r) => [r['신호'].includes('매수'), toNumber(perf[r['기록키']]?.['20일뒤(%)'])]).filter(([, v]) => v != null);
  const average = after.length ? after.reduce((a, [, v]) => a + v, 0) / after.length : null;
  const buys = after.filter(([buy]) => buy);
  const stat = (name, value, note) => h('div', { class: 'tile' }, h('span', {}, name), h('b', {}, value), note && h('small', {}, note));
  const percent = (part, whole) => whole ? `${Math.round(part / whole * 100)}%` : '-';
  const item = (r) => {
    const p = perf[r['기록키']];
    const value = (days) => {
      const v = toNumber(p?.[`${days}일뒤(%)`]);
      return h('div', { class: 'after' }, h('small', {}, `${days}일 뒤`), h('b', { class: tone(v) }, signed(v)));
    };
    return h('div', { class: 'line' },
      h('div', {}, h('div', { class: 'small' }, `${r['기준일']} · ${r['확정여부']}`),
        h('div', { class: 'title' }, stockLink(r['종목코드'], r['종목명']), ' ',
          badge(r['신호'], r['확정여부'] === '취소' ? '' : r['신호'].includes('매수') ? 'buy' : 'sell')),
        p?.['신호가'] && h('div', { class: 'small' }, `다음 거래일 시가 ${numberText(toNumber(p['신호가']))}원`)),
      h('div', { class: 'afters' }, value(5), value(20)));
  };
  return [
    h('header', {}, h('a', { class: 'back', href: '#signals' }, '← 오늘의 신호'), h('h1', {}, '신호 이력'),
      h('p', { class: 'sub' }, '신호가 난 뒤 실제 가격이 어떻게 움직였는지 확인해요')),
    errorBox(), oldScript(),
    historyCode && h('button', { class: 'chip', onclick: () => { historyCode = ''; render(); } }, `${rowOf(historyCode)?.['종목명'] || historyCode} ✕`),
    chips([['all', '전체'], ['buy', '매수'], ['sell', '매도']], historyFilter, (id) => { historyFilter = id; }),
    h('div', { class: 'tiles' },
      stat('확정 신호', `${confirmed.length}건`),
      stat('20일 뒤 평균 수익률', signed(average)),
      stat('매수 신호 적중률', percent(buys.filter(([, v]) => v > 0).length, buys.length), '20일 뒤 상승한 비율'),
      stat('잠정 → 취소', percent(cancelled, confirmed.length + cancelled))),
    shown.length === 0
      ? h('div', { class: 'card' }, h('b', {}, '아직 기록된 신호가 없어요'),
        h('p', { class: 'reason' }, '신호는 매달 마지막 거래일 종가를 기준으로 쌓여요.'))
      : h('div', { class: 'list' }, shown.map(item)),
    h('p', { class: 'small' }, '수익률은 신호 다음 거래일 시가 기준이에요. 매도 신호는 그 뒤 하락하면 맞은 신호예요. 잠정·취소 신호는 계산하지 않아요.'),
    footer()];
}

// ---------------- 수동 실행 결과 (포트폴리오 맨 위 카드 4개) ----------------
const MANUAL_GROUPS = [['상승', '월', '상승 변곡(월)'], ['상승', '주', '상승 변곡(주)'], ['하락', '월', '하락 변곡(월)'], ['하락', '주', '하락 변곡(주)']];
let portfolioManual = null;    // 선택된 수동 실행 카드 ('상승-월' …). 출처·구간 선택과 함께(AND) 적용된다

const manualId = (direction, freq) => `${direction}-${freq}`;
const manualCodes = (direction, freq) => new Set((data?.manual?.items ?? [])
  .filter((x) => x.direction === direction && x.freq === freq).map((x) => x.code));

function manualSection() {
  const m = data?.manual;
  if (!m) return [];
  const head = h('div', { class: 'row manual-head' }, h('b', {}, '수동 실행 결과'),
    h('span', {}, h('span', { class: 'small' }, `${m.at} `), badge('잠정', 'prov')));
  if (m.status === '실패') return [head, h('p', { class: 'error' }, `실패: ${m.memo || '원인을 알 수 없어요'}`)];
  return [head, h('div', { class: 'tiles' }, MANUAL_GROUPS.map(([direction, freq, title]) => {
    const id = manualId(direction, freq), n = manualCodes(direction, freq).size;
    return h('button', { class: `tile pick ${direction === '상승' ? 'up' : 'down'}`, 'aria-pressed': String(portfolioManual === id),
      disabled: n === 0, onclick: () => { portfolioManual = portfolioManual === id ? null : id; render(); } },
    h('span', { class: 'tile-title' }, h('img', { class: 'tile-icon', src: direction === '상승' ? 'icon-up.png' : 'icon-down.png', alt: '', width: '20', height: '20' }), title),
    h('b', {}, `${n}종목`));
  })), m.memo && h('p', { class: 'small' }, m.memo)];
}

// ---------------- 포트폴리오 ----------------
function portfolioView() {
  // 신호 탭의 모든 행: 구분(보유/관심)은 시트의 보유종목·관심종목 탭 기준, 권장 비중·구간은 신호 계산 결과
  const everyone = signalRows().map((r) => {
    const close = toNumber(r['종가']), avg = toNumber(r['평균단가']), quantity = toNumber(r['수량']);
    const actual = toNumber(r['실제 비중(%)']), recommended = toNumber(r['권장 비중(%)']);
    return { r, held: r['구분'] === '보유', close, avg, quantity, actual, recommended, profit: close && avg ? (close / avg - 1) * 100 : null,
      gap: actual != null && recommended != null ? actual - recommended : null };
  });
  const inZone = (x, zone) => x.r['월말 판정 구간'] === zone;   // 카드의 구간 배지와 같은 기준
  const bySource = { all: everyone, held: everyone.filter((x) => x.held), watch: everyone.filter((x) => !x.held) };
  const pool = bySource[portfolioSource];                          // 출처 카드에서 고른 출처
  const counts = { all: pool.length, hold: pool.filter((x) => inZone(x, '보유 구간')).length, cash: pool.filter((x) => inZone(x, '현금 구간')).length };
  const zoneOf = { hold: '보유 구간', cash: '현금 구간' };
  // 값이 없는 종목(관심종목의 수익률·비중 차이 등)은 정렬에서 맨 뒤로, 같은 값은 가나다순
  const nameOf = (x) => x.r['종목명'] || x.r['종목코드'];
  const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), 'ko');
  const byValue = (get, desc) => (a, b) => {
    const x = get(a), y = get(b);
    if (x == null || y == null) return x == null && y == null ? byName(a, b) : x == null ? 1 : -1;
    return (desc ? y - x : x - y) || byName(a, b);
  };
  const sorts = { gap: byValue((x) => x.gap == null ? null : Math.abs(x.gap), true), profit: byValue((x) => x.profit, true), name: byName };
  if (portfolioManual && !data?.manual?.items?.length) portfolioManual = null;   // 결과가 바뀌어 없어졌으면 선택을 푼다
  const manualPick = portfolioManual && manualCodes(...portfolioManual.split('-'));   // 선택된 수동 실행 카드의 종목
  // 출처 + 구간 + 변곡 선택을 모두 만족하는 종목 (AND)
  const shown = pool.filter((x) => portfolioFilter === 'all' || inZone(x, zoneOf[portfolioFilter]))
    .filter((x) => !manualPick || manualPick.has(x.r['종목코드'])).sort(sorts[portfolioSort]);
  const clamp = (v) => `${Math.max(0, Math.min(100, v ?? 0))}%`;
  const bar = (actual, recommended) => {
    const fill = h('div', { class: 'fill' }), mark = h('div', { class: 'mark' });
    fill.style.width = clamp(actual);   // CSSOM 대입은 CSP에 걸리지 않는다
    mark.style.left = clamp(recommended);
    mark.hidden = recommended == null;
    return h('div', { class: 'bar', 'aria-hidden': 'true' }, fill, mark);
  };
  // 선택된 카드를 다시 누르면 '전체'로 돌아간다
  const sourceTile = (id, name) => h('button', { class: 'tile pick source', 'aria-pressed': String(portfolioSource === id),
    onclick: () => { portfolioSource = portfolioSource === id ? 'all' : id; render(); } }, h('span', {}, name), h('b', {}, `${bySource[id].length}종목`));
  const zoneTile = (id, name) => h('button', { class: 'tile pick', 'aria-pressed': String(portfolioFilter === id),
    onclick: () => { portfolioFilter = portfolioFilter === id ? 'all' : id; render(); } }, h('span', {}, name), h('b', {}, `${counts[id]}종목`));
  const percent = (v) => v == null ? '-' : `${v}%`;
  return [
    h('header', {}, h('h1', {}, '포트폴리오'),
      h('p', { class: 'sub' }, `보유종목 ${bySource.held.length}개 · 관심종목 ${bySource.watch.length}개 · ${data?.updated ? `${data.updated} 갱신` : '아직 데이터가 없어요'}`)),
    errorBox(), oldScript(),
    ...manualSection(),
    h('div', { class: 'tiles three' }, sourceTile('all', '전체'), sourceTile('held', '보유종목'), sourceTile('watch', '관심종목')),
    h('div', { class: 'tiles three' }, zoneTile('all', '전체'), zoneTile('hold', '보유 구간'), zoneTile('cash', '현금 구간')),
    chips([['gap', '비중 차이 순'], ['profit', '수익률 순'], ['name', '가나다순']],
      portfolioSort, (id) => { portfolioSort = id; }),
    shown.length === 0 && h('p', { class: 'small' }, '선택한 조건에 해당하는 종목이 없어요'),
    h('div', { class: 'stack' }, shown.map((x) => h('article', { class: 'card' },
      h('div', { class: 'row' },
        h('div', {}, h('b', { class: 'name' }, stockLink(x.r['종목코드'], x.r['종목명'])), ' ', h('span', { class: 'code' }, x.r['종목코드']), ' ',
          h('span', { class: `source-tag ${x.held ? 'held' : 'watch'}` }, x.held ? '보유종목' : '관심종목')),
        zoneBadge(x.r)),
      h('div', { class: 'facts' },
        h('div', {}, '수익률', h('b', { class: tone(x.profit) }, signed(x.profit))),
        h('div', {}, '실제 비중', h('b', {}, percent(x.actual))),
        h('div', {}, '권장 비중', h('b', {}, percent(x.recommended)))),
      bar(x.actual, x.recommended)))),
    h('p', { class: 'small' }, '막대는 시트의 실제 비중, 주황 세로선은 앱 권장 비중이에요. 관심종목은 실제 비중과 수익률이 없어 "-"로 보여요. 비중 칸이 비어 있으면 최대 비중으로 봐요. 지금 전략은 손절 기준가가 없어요.'),
    footer()];
}

// ---------------- 관심종목 ----------------
async function changeWatch(action, payload, done) {
  busy = true; render();
  try {
    const body = await api(action, payload);
    data.watchlist = body.watchlist;
    storage.set(DATA_KEY, data);
    errorText = '';
    done(body);
  } catch (e) { errorText = e.message; }
  busy = false; render();
}

function watchView() {
  const list = data?.watchlist ?? [];
  const input = (key, placeholder, extra = {}) => {
    const el = h('input', { placeholder, autocomplete: 'off', ...extra, oninput: (e) => { watchDraft[key] = e.target.value; } });
    el.value = watchDraft[key];
    return el;
  };
  const add = (ev) => {
    ev.preventDefault();
    changeWatch('addWatch', { ...watchDraft }, () => { watchDraft = { code: '', name: '', memo: '' }; watchRemoved = null; });
  };
  const item = (w) => {
    const r = rowOf(w.code);
    const note = r ? [r['월봉 국면'] && `국면 ${r['월봉 국면']}`, r['신호'] !== '없음' && `${r['신호']} ${r['확정여부']}`].filter(Boolean).join(' · ')
      : '다음 실행 뒤에 표시돼요';
    const remove = () => changeWatch('removeWatch', { code: w.code }, (b) => { watchRemoved = b.removed; watchAsk = ''; });
    return h('div', { class: 'line' },
      h('div', {}, h('div', { class: 'title' }, stockLink(w.code, w.name || r?.['종목명']), ' ', h('span', { class: 'code' }, w.code)),
        h('div', { class: 'small' }, note), w.memo && h('div', { class: 'small' }, `메모: ${w.memo}`)),
      watchAsk === w.code
        ? h('div', { class: 'badges' },
          h('button', { class: 'chip danger', disabled: busy, onclick: remove }, '삭제'),
          h('button', { class: 'chip', onclick: () => { watchAsk = ''; render(); } }, '취소'))
        : h('button', { class: 'chip', 'aria-label': `${w.name || w.code} 삭제`, onclick: () => { watchAsk = w.code; render(); } }, '✕'));
  };
  return [
    h('header', {}, h('h1', {}, '관심종목'), h('p', { class: 'sub' }, `목록 ${list.length}개 · 구글 시트 관심종목 탭`)),
    errorBox(), oldScript(),
    h('form', { class: 'card', onsubmit: add }, h('h2', {}, '종목 추가'),
      h('label', {}, '종목코드 (6자리)', input('code', '예: 005930', { maxlength: 6, required: true })),
      h('label', {}, '종목명', input('name', '선택', { maxlength: 40 })),
      h('label', {}, '메모', input('memo', '선택', { maxlength: 100 })),
      h('button', { class: 'button primary', type: 'submit', disabled: busy || data?.watchlist === undefined }, '추가'),
      h('p', { class: 'small' }, '추가하면 시트에 바로 기록되고, 신호는 다음 월말부터 판정해요.')),
    watchRemoved && h('div', { class: 'notice row' }, h('span', {}, `${watchRemoved.name || watchRemoved.code} 삭제함`),
      h('button', { class: 'chip', disabled: busy, onclick: () => changeWatch('addWatch', watchRemoved, () => { watchRemoved = null; }) }, '되돌리기')),
    h('div', { class: 'list' }, list.map(item)),
    h('p', { class: 'small' }, '보유종목은 시트의 보유종목 탭에서 관리해요.'),
    footer()];
}

// ---------------- 백테스트 ----------------
async function loadBacktest() {
  backtest = { loading: true };
  try { backtest = { data: (await api('backtest')).backtest }; }
  catch (e) { backtest = { error: e.message }; }
  render();
}

const STRATEGY_STYLE = [['#2a78d6'], ['#eb6834'], ['#1baf7a'], ['#eda100', '6 3'], ['#e87ba4', '2 3'], ['#4a3aa7', '8 3 2 3']];

function backtestView() {
  if (!backtest) loadBacktest();
  const top = h('header', {}, h('h1', {}, '백테스트 결과'),
    h('p', { class: 'sub' }, backtest.data ? `${backtest.data.meta.run} 실행` : '과거 데이터 검증'));
  if (backtest.loading) return [top, h('p', { class: 'small' }, '불러오는 중…')];
  if (backtest.error) return [top, h('p', { class: 'error' }, `불러오지 못했어요: ${backtest.error}`),
    h('button', { class: 'button', onclick: () => { backtest = null; render(); } }, '다시 시도')];
  const b = backtest.data;
  if (!b) return [top, h('div', { class: 'card' }, h('b', {}, '아직 올린 결과가 없어요'),
    h('p', { class: 'reason' }, 'PC에서 python -m macd_app export-backtest 를 실행하면 표시돼요.')), footer()];

  const uniq = (list) => [...new Set(list)];
  const groups = uniq(b.summary.map((r) => r['그룹']));
  const periods = uniq(b.summary.map((r) => r['기간']));
  if (!groups.includes(btGroup)) btGroup = groups[0];
  if (!periods.includes(btPeriod)) btPeriod = periods[0];
  const rows = b.summary.filter((r) => r['그룹'] === btGroup && r['기간'] === btPeriod);
  const names = Object.keys(b).filter((k) => k.startsWith(`curve|${btGroup}|`)).map((k) => k.split('|')[2]);
  const months = uniq(names.flatMap((n) => b[`curve|${btGroup}|${n}`].map(([d]) => d))).sort();
  const series = names.map((n, i) => {
    const at = new Map(b[`curve|${btGroup}|${n}`]);
    const [color, dash] = STRATEGY_STYLE[i % STRATEGY_STYLE.length];
    return { label: n, color, dash, values: months.map((m) => at.get(m) ?? null) };
  });
  const visible = series.filter((s) => !btHidden.has(s.label));
  const cell = (v, digits = 1) => v == null ? '-' : v.toFixed(digits);
  const table = (head, body) => h('table', {},
    h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, c)))),
    h('tbody', {}, body.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))));
  const own = rows.find((r) => r['전략'] === 'v2');
  const toggle = (s) => h('button', { class: 'chip key', 'aria-pressed': String(!btHidden.has(s.label)),
    onclick: () => { if (!btHidden.delete(s.label)) btHidden.add(s.label); render(); } }, legendKey(s), s.label);
  return [
    top,
    b.live.length > 0 && h('div', { class: 'card' }, h('h2', {}, '지금 쓰는 전략: 월봉 MACD>시그널'),
      h('p', { class: 'small' }, '전략을 고를 때 따로 비교한 결과예요 (재투자 기준, 비중 상한 100%).'),
      h('div', { class: 'scroll' }, table(['종목군 · 기간', '전략', '연환산%', 'MDD%'],
        b.live.map((r) => [`${r.group} · ${r.period}`, r.name.replace(' 상한 100%', ''), cell(r.cagr), cell(r.mdd)])))),
    h('h2', {}, '비교 전략 6개'),
    h('p', { class: 'small' }, '아래 v2는 지금은 쓰지 않는 이전 전략이에요.'),
    chips(groups.map((g) => [g, g]), btGroup, (id) => { btGroup = id; }),
    chips(periods.map((p) => [p, p]), btPeriod, (id) => { btPeriod = id; }),
    h('div', { class: 'card' }, h('h2', {}, '누적 자산 곡선 (시작 = 1)', h('span', { class: 'accent' }, '전체 기간')),
      h('div', { class: 'filters', role: 'group', 'aria-label': '전략 표시' }, series.map(toggle)),
      visible.length ? lineChart({ dates: months, series: visible, digits: 2, height: 220, showLegend: false, label: '전략별 누적 자산 곡선' })
        : h('p', { class: 'small' }, '전략을 하나 이상 골라 주세요')),
    h('div', { class: 'card scroll' }, table(['전략', '총수익%', '연환산%', 'MDD%', '승률%'],
      rows.map((r) => [r['전략'], cell(r['총수익률%']), cell(r['연환산%']), cell(r['MDD%']), cell(r['승률%'], 0)]))),
    own && h('div', { class: 'card' }, h('h2', {}, 'v2 손익비 · 거래'),
      h('dl', {}, [['손익비', cell(own['손익비'], 2)], ['거래 횟수', numberText(own['거래횟수'])], ['평균 보유일', cell(own['평균보유일'])],
        ['A-1 취소 비율', own['A1취소비율%'] == null ? '-' : `${cell(own['A1취소비율%'])}%`]]
        .map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
    h('p', { class: 'small' }, `${b.meta.assumptions['종목']}. ${b.meta.assumptions['비용']}.`),
    h('p', { class: 'small center' }, `과거 성과는 미래 수익을 보장하지 않아요 · ${b.meta.disclaimer}`)];
}
