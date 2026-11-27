// Линейные иконки 16×16, штрих 1.5. Нарисованы под этот интерфейс.

const PATHS = {
  overview: 'M2.75 3.75h4.5v4.5h-4.5zM8.75 3.75h4.5v2.5h-4.5zM8.75 7.75h4.5v4.5h-4.5zM2.75 9.75h4.5v2.5h-4.5z',
  chat: 'M3 4.25A1.25 1.25 0 0 1 4.25 3h7.5A1.25 1.25 0 0 1 13 4.25v5.5A1.25 1.25 0 0 1 11.75 11H7l-3 2.25V11h.25A1.25 1.25 0 0 1 3 9.75z',
  document: 'M4.25 2.75h5l2.5 2.5v8h-7.5zM9 2.75v2.75h2.75M6 8h4M6 10.5h3',
  tasks: 'M3.25 3.25h9.5v9.5h-9.5zM5.75 8l1.5 1.5 3-3',
  automation: 'M8.75 2.5 4 9h3.75l-.5 4.5L12 7H8.25z',
  prompt: 'M3.5 3h6.25l2.75 2.75V13H3.5zM5.75 7.25h4.5M5.75 9.75h3',
  history: 'M8 4.75V8l2 1.5M2.75 8a5.25 5.25 0 1 0 1.6-3.77M2.75 3v2.5h2.5',
  analytics: 'M3 13h10M4.5 11V8M7 11V4.5M9.5 11V6.5M12 11V9',
  settings: 'M6.6 2.75h2.8l.35 1.6 1.2.7 1.55-.5 1.4 2.42-1.2 1.08v1.4l1.2 1.08-1.4 2.42-1.55-.5-1.2.7-.35 1.6H6.6l-.35-1.6-1.2-.7-1.55.5-1.4-2.42 1.2-1.08v-1.4L2.1 6.97l1.4-2.42 1.55.5 1.2-.7zM8 6.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z',
  search: 'M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 10l3 3',
  plus: 'M8 3.5v9M3.5 8h9',
  close: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  upload: 'M8 10.5V3M5 6l3-3 3 3M3 10.5v2.25h10V10.5',
  send: 'M8 13V3.5M4 7.5l4-4 4 4',
  stop: 'M5 5h6v6H5z',
  copy: 'M5.5 5.5V3.25h7.25v7.25H10.5M3.25 5.5h7.25v7.25H3.25z',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5',
  menu: 'M2.75 4.5h10.5M2.75 8h10.5M2.75 11.5h10.5',
  more: 'M4 8h.01M8 8h.01M12 8h.01',
  chevronDown: 'M4.5 6.5 8 10l3.5-3.5',
  chevronRight: 'M6.5 4.5 10 8l-3.5 3.5',
  arrowLeft: 'M12.5 8h-9M7 4.5 3.5 8 7 11.5',
  star: 'M8 2.75l1.6 3.3 3.65.5-2.65 2.55.65 3.6L8 11l-3.25 1.7.65-3.6-2.65-2.55 3.65-.5z',
  edit: 'M10.25 3.25l2.5 2.5L6 12.5H3.5V10z',
  attach: 'M10.75 5.5 6.5 9.75a1.25 1.25 0 0 0 1.75 1.75l4.5-4.5a2.5 2.5 0 0 0-3.5-3.5L4.75 8a3.75 3.75 0 0 0 5.3 5.3l3.2-3.2',
  check: 'M3.5 8.5l3 3 6-7',
  download: 'M8 3v7.5M5 7.5l3 3 3-3M3 12.75h10',
  refresh: 'M12.5 5.5A5 5 0 0 0 3.2 6.5M3.5 10.5a5 5 0 0 0 9.3-1M12.75 3v2.75H10M3.25 13v-2.75H6',
  bolt: 'M8.75 2.5 4 9h3.75l-.5 4.5L12 7H8.25z',
  play: 'M5 3.5v9l7.5-4.5z',
  user: 'M8 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM3.5 13c.5-2.25 2.25-3.5 4.5-3.5s4 1.25 4.5 3.5',
  key: 'M10 2.75a3.25 3.25 0 0 0-3.1 4.25L3 10.9V13h2.1v-1.25h1.25V10.5H7.6l.9-.9A3.25 3.25 0 1 0 10 2.75zM10.75 5.25h.01',
  database: 'M3.5 4.25C3.5 3.28 5.5 2.5 8 2.5s4.5.78 4.5 1.75v7.5c0 .97-2 1.75-4.5 1.75s-4.5-.78-4.5-1.75zM3.5 4.25C3.5 5.22 5.5 6 8 6s4.5-.78 4.5-1.75M3.5 8c0 .97 2 1.75 4.5 1.75S12.5 8.97 12.5 8',
  keyboard: 'M2.5 4.25h11v7.5h-11zM4.75 6.5h.01M7 6.5h.01M9.25 6.5h.01M11.5 6.5h.01M5.25 9.25h5.5',
  workspace: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  link: 'M6.75 9.25l2.5-2.5M7.5 4.5l.9-.9a2.47 2.47 0 0 1 3.5 3.5l-.9.9M8.5 11.5l-.9.9a2.47 2.47 0 0 1-3.5-3.5l.9-.9',
  filter: 'M3 4h10M5 8h6M7 12h2',
  dot: 'M8 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
};

export function icon(name, { size = 16, className = '' } = {}) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icon ${className}`.trim());
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', PATHS[name] ?? PATHS.dot);
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/** Индикатор приоритета в виде столбиков, как в трекерах задач. */
export function priorityGlyph(priority) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', 14);
  svg.setAttribute('height', 14);
  svg.setAttribute('class', `priority priority-${priority}`);
  svg.setAttribute('aria-hidden', 'true');
  if (priority === 'urgent') {
    const r = document.createElementNS(ns, 'rect');
    Object.entries({ x: 2, y: 2, width: 12, height: 12, rx: 3 }).forEach(([k, v]) => r.setAttribute(k, v));
    const t = document.createElementNS(ns, 'path');
    t.setAttribute('d', 'M8 5v3.5M8 10.75v.25');
    t.setAttribute('stroke', 'var(--bg)');
    t.setAttribute('stroke-width', '1.75');
    t.setAttribute('stroke-linecap', 'round');
    svg.append(r, t);
    return svg;
  }
  const level = { high: 3, medium: 2, low: 1, none: 0 }[priority] ?? 0;
  [[2, 9, 5], [6.5, 6, 8], [11, 3, 11]].forEach(([x, y, hgt], i) => {
    const r = document.createElementNS(ns, 'rect');
    Object.entries({ x, y, width: 3, height: hgt, rx: 1 }).forEach(([k, v]) => r.setAttribute(k, v));
    r.setAttribute('class', i < level ? 'on' : 'off');
    svg.append(r);
  });
  return svg;
}
