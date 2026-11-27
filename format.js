import { plural, dayKey, DAY } from '../core/util.js';

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

export function relativeTime(ts, now = Date.now()) {
  const diff = Math.max(0, now - ts);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} ${plural(min, ['минуту', 'минуты', 'минут'])} назад`;
  const hours = Math.floor(min / 60);
  if (hours < 24 && dayKey(ts) === dayKey(now)) return `${hours} ${plural(hours, ['час', 'часа', 'часов'])} назад`;
  if (dayKey(ts) === dayKey(now - DAY)) return `вчера в ${timeOf(ts)}`;
  return dateShort(ts);
}

export const timeOf = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export function dateShort(ts) {
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${sameYear ? '' : ` ${d.getFullYear()}`}`;
}

export function dateLong(ts) {
  const d = new Date(ts);
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function dayHeading(ts, now = Date.now()) {
  if (dayKey(ts) === dayKey(now)) return 'Сегодня';
  if (dayKey(ts) === dayKey(now - DAY)) return 'Вчера';
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

export function dueLabel(iso, now = Date.now()) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  const today = dayKey(now);
  if (iso === today) return 'Сегодня';
  if (iso === dayKey(now + DAY)) return 'Завтра';
  if (iso === dayKey(now - DAY)) return 'Вчера';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;
}

export const number = (n, digits = 0) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: digits });

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Я';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

export function greeting(now = Date.now()) {
  const h = new Date(now).getHours();
  if (h < 5) return 'Доброй ночи';
  if (h < 12) return 'Доброе утро';
  if (h < 18) return 'Добрый день';
  return 'Добрый вечер';
}
