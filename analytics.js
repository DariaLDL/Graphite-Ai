// Аналитический дашборд. Графики — собственный SVG без библиотек:
// тонкие метки, скруглённые концы у базовой линии, подсказки по наведению, таблица данных.

import { h, replace } from '../ui/dom.js';
import { computeAnalytics, formatDelta } from '../core/analytics.js';
import { number } from '../ui/format.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  children.flat().forEach((c) => c != null && el.append(typeof c === 'string' ? document.createTextNode(c) : c));
  return el;
};

const shortDay = (key) => {
  const [, m, d] = key.split('-');
  return `${Number(d)}.${m}`;
};

function niceMax(v) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** Путь столбца со скруглённой вершиной и прямым основанием. */
function barPath(x, y, w, hgt, r = 4) {
  const rr = Math.min(r, w / 2, hgt);
  if (hgt <= 0) return '';
  return `M${x},${y + hgt}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt}Z`;
}

function tooltipLayer(container) {
  const tip = h('div', { class: 'chart-tooltip', role: 'status' });
  container.append(tip);
  return {
    show(x, y, title, lines) {
      replace(tip, h('strong', null, title), lines.map((l) => h('div', null, l)));
      const box = container.getBoundingClientRect();
      tip.style.left = `${Math.max(60, Math.min(box.width - 60, x))}px`;
      tip.style.top = `${y}px`;
      tip.classList.add('on');
    },
    hide() { tip.classList.remove('on'); },
  };
}

function barChart(data, { valueKey, label, unit }, W = 640) {
  const H = 200, pad = { t: 10, r: 4, b: 24, l: 28 };
  const max = niceMax(Math.max(1, ...data.map((d) => d[valueKey])));
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const step = iw / data.length;
  const bw = Math.max(4, Math.min(22, step - 6));
  const wrap = h('div', { class: 'chart' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  const ticks = [0, max / 2, max];
  svg.append(s('g', { class: 'grid' }, ticks.map((t) => s('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + ih - (t / max) * ih, y2: pad.t + ih - (t / max) * ih }))));
  svg.append(s('g', { class: 'axis' },
    ticks.map((t) => s('text', { x: pad.l - 6, y: pad.t + ih - (t / max) * ih + 3, 'text-anchor': 'end' }, number(t))),
    data.map((d, i) => (i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) && s('text', { x: pad.l + step * i + step / 2, y: H - 6, 'text-anchor': 'middle' }, shortDay(d.day))),
  ));
  const tip = tooltipLayer(wrap);
  data.forEach((d, i) => {
    const v = d[valueKey];
    const bh = (v / max) * ih;
    const x = pad.l + step * i + (step - bw) / 2;
    const bar = s('path', { class: 'bar', d: barPath(x, pad.t + ih - bh, bw, bh) });
    const hit = s('rect', { class: 'bar-hit', x: pad.l + step * i, y: pad.t, width: step, height: ih });
    const showTip = () => {
      bar.classList.add('hover');
      const r = svg.getBoundingClientRect();
      const scale = r.width / W;
      tip.show((x + bw / 2) * scale, (pad.t + ih - bh) * scale, shortDay(d.day), [`${number(v)} ${unit}`]);
    };
    hit.addEventListener('mouseenter', showTip);
    hit.addEventListener('mouseleave', () => { bar.classList.remove('hover'); tip.hide(); });
    svg.append(hit, bar);
  });
  wrap.prepend(svg);
  return wrap;
}

function lineChart(data, series, label, W = 640) {
  const H = 220, pad = { t: 12, r: 72, b: 24, l: 28 };
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((sr) => d[sr.key]))));
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const xAt = (i) => pad.l + (data.length === 1 ? iw / 2 : (iw * i) / (data.length - 1));
  const yAt = (v) => pad.t + ih - (v / max) * ih;
  const wrap = h('div', { class: 'chart' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  const ticks = [0, max / 2, max];
  svg.append(s('g', { class: 'grid' }, ticks.map((t) => s('line', { x1: pad.l, x2: W - pad.r, y1: yAt(t), y2: yAt(t) }))));
  svg.append(s('g', { class: 'axis' },
    ticks.map((t) => s('text', { x: pad.l - 6, y: yAt(t) + 3, 'text-anchor': 'end' }, number(t))),
    data.map((d, i) => (i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) && s('text', { x: xAt(i), y: H - 6, 'text-anchor': i === data.length - 1 ? 'end' : 'middle' }, shortDay(d.day))),
  ));
  const cross = s('line', { class: 'crosshair', y1: pad.t, y2: pad.t + ih, x1: 0, x2: 0, visibility: 'hidden' });
  svg.append(cross);
  series.forEach((sr, si) => {
    const d = data.map((p, i) => `${i ? 'L' : 'M'}${xAt(i).toFixed(1)},${yAt(p[sr.key]).toFixed(1)}`).join('');
    svg.append(s('path', { class: `line s${si + 1}`, d }));
  });
  const dots = series.map((sr, si) => {
    const dot = s('circle', { class: `dot s${si + 1}`, r: 4, cx: 0, cy: 0, visibility: 'hidden' });
    svg.append(dot);
    return dot;
  });
  // Прямые подписи у конца линий
  const last = data[data.length - 1];
  const labelYs = series.map((sr) => yAt(last[sr.key]));
  if (labelYs.length > 1 && Math.abs(labelYs[0] - labelYs[1]) < 12) labelYs[1] = labelYs[0] + (labelYs[1] >= labelYs[0] ? 12 : -12);
  series.forEach((sr, si) => svg.append(s('text', { class: 'label', x: xAt(data.length - 1) + 10, y: labelYs[si] + 4 }, sr.label)));
  const tip = tooltipLayer(wrap);
  const overlay = s('rect', { x: pad.l, y: pad.t, width: iw, height: ih, fill: 'transparent' });
  overlay.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect();
    const scale = r.width / W;
    const px = (e.clientX - r.left) / scale;
    const i = Math.max(0, Math.min(data.length - 1, Math.round(((px - pad.l) / iw) * (data.length - 1))));
    const x = xAt(i);
    cross.setAttribute('x1', x);
    cross.setAttribute('x2', x);
    series.forEach((sr, si) => { dots[si].setAttribute('cx', x); dots[si].setAttribute('cy', yAt(data[i][sr.key])); dots[si].setAttribute('visibility', 'visible'); });
    cross.setAttribute('visibility', 'visible');
    tip.show(x * scale, Math.min(...series.map((sr) => yAt(data[i][sr.key]))) * scale, shortDay(data[i].day), series.map((sr) => `${sr.label}: ${data[i][sr.key]}`));
  });
  overlay.addEventListener('mouseleave', () => {
    tip.hide();
    cross.setAttribute('visibility', 'hidden');
    dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
  });
  svg.append(overlay);
  wrap.prepend(svg);
  return wrap;
}

/** Перерисовывает график под реальную ширину контейнера, чтобы текст не масштабировался. */
function responsive(build) {
  const host = h('div', { class: 'chart-host' });
  let lastW = 0;
  const draw = (w) => {
    const width = Math.max(280, Math.round(w));
    if (Math.abs(width - lastW) < 8) return;
    lastW = width;
    replace(host, build(width));
  };
  const ro = new ResizeObserver((entries) => draw(entries[0].contentRect.width));
  ro.observe(host);
  requestAnimationFrame(() => { if (!lastW) draw(host.clientWidth || 640); });
  return host;
}

function hbars(items, { labelKey, valueKey }) {
  const max = Math.max(1, ...items.map((x) => x[valueKey]));
  return h('div', { role: 'list' }, items.map((x) => h('div', { class: 'hbar', role: 'listitem' },
    h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, x[labelKey]),
    h('span', { class: 'hbar-track', 'aria-hidden': 'true' }, h('span', { class: 'hbar-fill', style: { width: `${(x[valueKey] / max) * 100}%`, display: 'block' } })),
    h('span', { class: 'n' }, x[valueKey]),
  )));
}

function dataTable(rows, columns) {
  return h('details', { class: 'data-table' },
    h('summary', null, 'Показать данные таблицей'),
    h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, columns.map((c) => h('th', { class: c.num ? 'n' : '' }, c.label)))),
      h('tbody', null, rows.map((r) => h('tr', null, columns.map((c) => h('td', { class: c.num ? 'n' : '' }, c.format ? c.format(r[c.key]) : r[c.key]))))),
    )),
  );
}

export default {
  title: 'Аналитика',
  mount(root, ctx) {
    let days = 14;
    const content = h('div');
    const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Период' });

    root.append(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', null, h('h1', null, 'Аналитика'), h('p', null, 'Пропускная способность задач, активность в пространстве и работа ассистента. Считается по локальным данным в реальном времени.')),
        h('span', { class: 'spacer' }),
        seg,
      ),
      content,
    ));

    function renderSeg() {
      replace(seg, [7, 14, 30].map((d) => h('button', { 'aria-pressed': String(d === days), onClick: () => { days = d; update(ctx.state); } }, `${d} дней`)));
    }

    function stat(value, label, note) {
      return h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, value), h('div', { class: 'stat-label' }, label), note && h('div', { class: 'stat-note' }, note));
    }

    function update(state) {
      renderSeg();
      const a = computeAnalytics(state, Date.now(), days);
      const k = a.kpis;
      const cycle = k.cycleHours == null ? '—' : k.cycleHours < 48 ? `${number(k.cycleHours, 0)} ч` : `${number(k.cycleHours / 24, 1)} дн`;
      replace(content,
        h('div', { class: 'kpi-strip' },
          stat(number(k.completed), 'задач завершено', formatDelta(k.completed, k.completedPrev)),
          stat(number(k.active), 'открытых задач', k.overdue ? `просрочено: ${k.overdue}` : 'просроченных нет'),
          stat(cycle, 'медианное время до готовности', 'от создания до статуса «Готово»'),
          stat(number(k.replies), 'ответов ассистента', k.replies ? `через модель: ${k.repliesLive}, демо: ${k.replies - k.repliesLive}` : formatDelta(k.replies, k.repliesPrev)),
          stat(number(k.runs), 'запусков автоматизаций', formatDelta(k.runs, k.runsPrev)),
        ),
        h('div', { class: 'charts' },
          h('section', { class: 'panel chart-panel span-2' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Создано и завершено задач'), h('span', { class: 'spacer' }),
              h('div', { class: 'legend' },
                h('span', null, h('i', { style: { background: 'var(--series-1)' } }), 'Создано'),
                h('span', null, h('i', { style: { background: 'var(--series-2)' } }), 'Завершено'),
              )),
            h('div', { class: 'panel-body' },
              responsive((w) => lineChart(a.daily, [{ key: 'created', label: 'Создано' }, { key: 'completed', label: 'Завершено' }], 'Создано и завершено задач по дням', w)),
              dataTable(a.daily, [{ key: 'day', label: 'День', format: shortDay }, { key: 'created', label: 'Создано', num: true }, { key: 'completed', label: 'Завершено', num: true }]),
            ),
          ),
          h('section', { class: 'panel chart-panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Активность по дням')),
            h('div', { class: 'panel-body' },
              responsive((w) => barChart(a.daily, { valueKey: 'events', label: 'Количество событий по дням', unit: 'событий' }, w)),
              dataTable(a.daily, [{ key: 'day', label: 'День', format: shortDay }, { key: 'events', label: 'Событий', num: true }]),
            ),
          ),
          h('section', { class: 'panel chart-panel' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Задачи по статусам')),
            h('div', { class: 'panel-body' }, hbars(a.statusDistribution, { labelKey: 'label', valueKey: 'count' })),
            h('div', { class: 'panel-head', style: { paddingTop: '4px' } }, h('h2', null, 'Частые метки')),
            h('div', { class: 'panel-body' }, a.topTags.length ? hbars(a.topTags, { labelKey: 'tag', valueKey: 'count' }) : h('p', { class: 'muted' }, 'Добавьте задачам метки — здесь появится распределение.')),
          ),
          h('section', { class: 'panel chart-panel span-2' },
            h('div', { class: 'panel-head' }, h('h2', null, 'Где идёт работа'), h('span', { class: 'faint', style: { fontSize: 'var(--fs-xs)' } }, `событий за ${days} дней по разделам`)),
            h('div', { class: 'panel-body' }, a.byCategory.some((c) => c.count > 0)
              ? hbars(a.byCategory.filter((c) => c.count > 0).sort((x, y) => y.count - x.count), { labelKey: 'label', valueKey: 'count' })
              : h('p', { class: 'muted' }, 'За этот период событий нет.')),
          ),
        ),
      );
    }

    update(ctx.state);
    return { update };
  },
};
