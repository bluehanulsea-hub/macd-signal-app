'use strict';
// 시험(가상 장부) 화면. 도우미(h, api, render …)는 app.js·screens.js·charts.js에 있다.

let paper = null;          // {loading, data, error}
let paperTarget = 'A';     // 목표 비중을 볼 장부
const paperHidden = new Set();
const PAPER_STYLE = [['#2a78d6'], ['#eb6834'], ['#1baf7a'], ['#eda100', '6 3'], ['#e87ba4', '2 3'], ['#008300', '8 3 2 3'], ['#4a3aa7', '10 4']];

async function loadPaper() {
  paper = { loading: true };
  try { paper = { data: (await api('paper')).paper }; }
  catch (e) { paper = { error: e.message }; }
  render();
}

function paperView() {
  if (!paper) loadPaper();
  const top = h('header', {}, h('h1', {}, '시험 장부'),
    h('p', { class: 'sub' }, '가상 1,000만 원으로 규칙 7개를 기록만 해요. 실제 알림과는 별개예요.'));
  if (paper.loading) return [top, h('p', { class: 'small' }, '불러오는 중…')];
  if (paper.error) return [top, h('p', { class: 'error' }, `불러오지 못했어요: ${paper.error}`),
    h('button', { class: 'button', onclick: () => { paper = null; render(); } }, '다시 시도')];
  const p = paper.data;
  if (!p?.meta || p.meta.status !== '진행') {
    return [top, h('div', { class: 'card' }, h('b', {}, p?.meta ? '첫 판정을 기다리고 있어요' : '아직 기록이 없어요'),
      h('p', { class: 'reason' }, p?.meta ? `첫 판정일은 ${p.meta.first_judge}이에요. 확정 종가가 나온 뒤 장부가 시작돼요.`
        + (p.meta.top_n ? ` 대상은 거래대금 상위 ${p.meta.top_n}종목이에요${p.meta.exclude?.length ? ` (${p.meta.exclude.join('·')} 제외)` : ''}.` : '')
        : '다음 자동 실행 뒤에 볼 수 있어요.')), footer()];
  }
  const m = p.meta;
  const pct = (v) => h('span', { class: tone(v) }, signed(v, 2));
  const table = (head, body) => h('table', {},
    h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, c)))),
    h('tbody', {}, body.map((r) => h('tr', {}, r.map((c) => h('td', {}, c))))));
  const series = p.ledgers.map((l, i) => {
    const [color, dash] = PAPER_STYLE[i % PAPER_STYLE.length];
    return { key: l.key, label: l.name, color, dash, values: p.curve.v[l.key] };
  });
  const visible = series.filter((s) => !paperHidden.has(s.key));
  const toggle = (s) => h('button', { class: 'chip key', 'aria-pressed': String(!paperHidden.has(s.key)),
    onclick: () => { if (!paperHidden.delete(s.key)) paperHidden.add(s.key); render(); } }, legendKey(s), s.label);
  if (!p.ledgers.some((l) => l.key === paperTarget)) paperTarget = p.ledgers[0].key;
  const targets = p[`targets|${paperTarget}`] ?? [];
  return [
    top,
    m.rule !== 'A' && h('p', { class: 'notice' }, h('b', {}, `실제 알림 규칙: ${m.rule_name}`),
      ` · 전체의 ${m.ratio}%. 신호 화면의 A 신호는 참고용이에요.`),
    h('div', { class: 'card' },
      h('h2', {}, m.ready ? '✓ 실전 전환 준비 완료' : '점검 중', h('span', { class: 'accent' }, `연속 일치 ${m.streak}회`)),
      h('p', { class: 'small' }, '월말마다 장부 결과를 백테스트 코드로 다시 계산해 비교해요. 2회 연속 일치하면 준비 완료예요.'),
      h('div', { class: 'list' }, [...p.checks].reverse().map((c) => h('div', { class: 'line' },
        h('div', {}, h('div', { class: 'title' }, c.date), !c.ok && h('div', { class: 'small' }, c.detail)),
        badge(c.ok ? '일치' : '불일치', c.ok ? 'sell' : 'buy'))))),
    h('div', { class: 'card scroll' }, h('h2', {}, '장부별 성과', h('span', { class: 'accent' }, `${m.asof} 종가`)),
      table(['장부', '누적', '이번 달', '최대낙폭', '최악의 달'],
        p.ledgers.map((l) => [l.name, pct(l.cum), pct(l.this_month), pct(l.mdd), pct(l.worst_month)])),
      h('p', { class: 'small' }, `첫 판정 ${m.first_judge} · 최근 판정 ${m.judged} · 종목 ${m.count}개${m.top_n ? ` (거래대금 상위 ${m.top_n}${m.exclude?.length ? `, ${m.exclude.join('·')} 제외` : ''})` : ''}`)),
    h('div', { class: 'card' }, h('h2', {}, '누적 수익률 (%)'),
      h('div', { class: 'filters', role: 'group', 'aria-label': '장부 표시' }, series.map(toggle)),
      visible.length ? lineChart({ dates: p.curve.t, series: visible, digits: 2, height: 220, showLegend: false, label: '장부별 누적 수익률' })
        : h('p', { class: 'small' }, '장부를 하나 이상 골라 주세요'),
      dataTable(['날짜', ...series.map((s) => s.label)],
        p.curve.t.map((d, i) => [d, ...series.map((s) => numberText(s.values[i], 2))]).reverse().slice(0, 60))),
    h('div', { class: 'card' }, h('h2', {}, '목표 비중', h('span', { class: 'accent' }, `${m.judged} 판정`)),
      chips(p.ledgers.map((l) => [l.key, l.name]), paperTarget, (id) => { paperTarget = id; }),
      targets.length ? h('div', { class: 'scroll' }, table(['종목', '비중'],
        targets.map(([name, code, w]) => [rowOf(code) ? stockLink(code, name) : name, `${w}%`])))
        : h('p', { class: 'small' }, '담는 종목이 없어요 (전부 현금)')),
    h('p', { class: 'small center' }, `확정 종가 기준의 가상 기록이에요 · ${DISCLAIMER}`)];
}
