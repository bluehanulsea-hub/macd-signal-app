'use strict';
// 작은 SVG 선 차트. 외부 라이브러리 없이 그린다 (색은 SVG 속성으로만: CSP가 style 속성을 막는다).

function svgEl(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...children.filter(Boolean));
  return el;
}

const numberText = (v, digits = 0) => v == null ? '-' : v.toLocaleString('ko-KR', { maximumFractionDigits: digits });

/**
 * dates: 가로축 글자. series: [{label, values, color, dash, width}]. bars: 0 기준 막대 값.
 * marks: [{index, value, kind: 'buy'|'sell'}]. band: [아래, 위] 음영. range: 세로축 고정 [최소, 최대].
 */
function lineChart(opts) {
  const { dates, series, bars, marks = [], band, range, height = 180, digits = 0, label, showLegend = true, width = 480, full = false } = opts;
  const W = width, H = height, L = 4, R = 54, T = 8, B = 20;
  const font = full ? 12 : 10;
  const n = dates.length;
  const values = [...series.flatMap((s) => s.values), ...(bars || []), ...(bars ? [0] : [])].filter((v) => v != null);
  if (!values.length) return h('p', { class: 'small' }, '표시할 값이 없어요');
  let [lo, hi] = range || [Math.min(...values), Math.max(...values)];
  if (lo === hi) { lo -= 1; hi += 1; }
  if (!range) {
    const pad = (hi - lo) * 0.06, floor = lo >= 0 ? 0 : -Infinity;   // 음수가 없는 값은 축도 0 아래로 내리지 않는다
    lo = Math.max(floor, lo - pad); hi += pad;
  }
  const x = (i) => L + (n === 1 ? 0.5 : i / (n - 1)) * (W - L - R);
  const y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);

  const root = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label });
  if (band) root.append(svgEl('rect', { x: L, y: y(band[1]), width: W - L - R, height: y(band[0]) - y(band[1]), fill: '#EEF0FB' }));
  for (let i = 0; i <= 3; i++) {
    const v = lo + (hi - lo) * (i / 3);
    root.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: '#E6E8EC' }));
    const t = svgEl('text', { x: W - R + 4, y: y(v) + 3, 'font-size': font, fill: '#5B6270' });
    t.textContent = numberText(v, digits);
    root.append(t);
  }
  if (bars) {
    const bw = Math.max(1, (W - L - R) / n - 1.5);
    bars.forEach((v, i) => {
      if (v == null) return;
      root.append(svgEl('rect', { x: x(i) - bw / 2, y: Math.min(y(v), y(0)), width: bw, height: Math.abs(y(v) - y(0)), fill: '#C9CED8' }));
    });
    root.append(svgEl('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), stroke: '#9AA1AD' }));
  }
  for (const s of series) {
    let d = '', pen = 'M';
    s.values.forEach((v, i) => {
      if (v == null) { pen = 'M'; return; }
      d += `${pen}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = 'L';
    });
    root.append(svgEl('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2, 'stroke-dasharray': s.dash, 'stroke-linejoin': 'round' }));
  }
  for (const m of marks) {
    const cx = x(m.index), up = m.kind === 'buy';
    const cy = Math.max(T, Math.min(H - B - 4, y(m.value) + (up ? 10 : -10)));   // 차트 밖으로 잘리지 않게
    const pts = up ? `${cx},${cy - 6} ${cx - 5},${cy + 3} ${cx + 5},${cy + 3}` : `${cx},${cy + 6} ${cx - 5},${cy - 3} ${cx + 5},${cy - 3}`;
    root.append(svgEl('polygon', { points: pts, fill: up ? '#B42330' : '#1D4ED8', stroke: '#FFFFFF' }));
  }
  const ticks = W > 600 ? 5 : 3;   // 넓은 화면에는 날짜를 더 보여 준다
  Array.from({ length: ticks }, (_, k) => Math.round(k * (n - 1) / (ticks - 1))).forEach((i, k) => {
    const t = svgEl('text', { x: x(i), y: H - 6, 'font-size': font, fill: '#5B6270', 'text-anchor': k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle' });
    t.textContent = dates[i];
    root.append(t);
  });

  // 손가락·마우스 위치의 값을 차트 위에 보여 준다
  const cursor = svgEl('line', { y1: T, y2: H - B, stroke: '#5B6270', 'stroke-dasharray': '3 3', visibility: 'hidden' });
  root.append(cursor);
  const readout = h('div', { class: 'readout' });
  const show = (i) => {
    readout.replaceChildren(h('b', {}, dates[i]),
      ...series.map((s) => h('span', {}, `${s.label} ${numberText(s.values[i], digits)}`)),
      ...(bars ? [h('span', {}, `차이 ${numberText(bars[i], digits)}`)] : []));
  };
  const move = (ev) => {
    const box = root.getBoundingClientRect();
    const px = (ev.clientX - box.left) / box.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - L) / (W - L - R) * (n - 1))));
    cursor.setAttribute('x1', x(i)); cursor.setAttribute('x2', x(i)); cursor.setAttribute('visibility', 'visible');
    show(i);
  };
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerdown', move);
  show(n - 1);

  const legend = showLegend && series.length > 1 && h('div', { class: 'legend' }, series.map((s) => h('span', {}, legendKey(s), s.label)));
  if (full) return h('figure', {}, legend, readout, root);
  root.addEventListener('click', () => openFull(opts));   // 누르면 전체 화면 (끌면 값만 보인다)
  return h('figure', {}, legend, readout, root,
    h('button', { class: 'expand', onclick: () => openFull(opts) }, '⛶ 크게 보기'));
}

// ---------------- 전체 화면 차트 ----------------
let full = null;   // {el, draw, switched}

/** 화면을 덮는 차트. 닫기 버튼·뒤로가기·Esc로 돌아온다. 화면을 돌리면 크기에 맞춰 다시 그린다. */
function openFull(opts) {
  if (full) return;
  let current = opts;   // 전체 화면에서 일·주·월을 바꾸면 이 설정이 바뀐다
  const body = h('div', { class: 'full-body' });
  const close = h('button', { class: 'chip', onclick: () => history.back() }, '닫기 ✕');
  const title = h('b', {});
  const tabs = h('div', { class: 'full-tabs', role: 'group', 'aria-label': '차트 기간' });
  const el = h('div', { class: 'full', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'full-head' }, title, tabs, close), body);
  const head = () => {
    title.textContent = current.title || current.label;
    el.setAttribute('aria-label', title.textContent);
    tabs.replaceChildren(...(current.tabs?.items ?? []).map(([id, text]) => h('button', {
      class: 'chip', 'aria-pressed': String(current.tabs.current === id),
      onclick: () => {
        if (current.tabs.current === id) return;
        current = current.tabs.pick(id);
        full.switched = true;
        head(); draw();
      },
    }, text)));
  };
  const draw = () => {
    const make = (height) => lineChart({ ...current, full: true, showLegend: true, width: Math.max(280, body.clientWidth), height });
    body.replaceChildren(make(200));
    const around = body.firstChild.offsetHeight - body.querySelector('svg.chart').getBoundingClientRect().height;   // 범례·값 표시 높이
    const room = Math.floor(body.clientHeight - around - 4);
    body.replaceChildren(make(Math.max(160, Math.min(room, Math.round(body.clientWidth * 1.1)))));   // 세로 화면에서 길쭉해지지 않게
  };
  full = { el, draw, switched: false };
  history.pushState({ chart: true }, '');   // 뒤로가기가 앱을 벗어나지 않고 차트만 닫게
  document.body.append(el);
  document.body.classList.add('no-scroll');
  head();
  draw();
  close.focus();
}

function closeFull() {
  if (!full) return;
  const { switched } = full;
  full.el.remove();
  full = null;
  document.body.classList.remove('no-scroll');
  if (switched) render();   // 닫은 뒤 화면도 마지막에 본 기간으로
}

window.addEventListener('popstate', closeFull);
window.addEventListener('resize', () => full?.draw());
window.addEventListener('keydown', (e) => { if (full && e.key === 'Escape') history.back(); });

function legendKey(s) {
  return svgEl('svg', { width: 18, height: 8, 'aria-hidden': 'true' },
    svgEl('line', { x1: 0, y1: 4, x2: 18, y2: 4, stroke: s.color, 'stroke-width': 3, 'stroke-dasharray': s.dash }));
}

/** 차트와 같은 값을 표로 (색을 구분하기 어려워도 읽을 수 있게). */
function dataTable(head, rows) {
  return h('details', {}, h('summary', {}, '표로 보기'),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, c)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))))));
}
