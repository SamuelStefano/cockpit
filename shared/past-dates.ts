import type { ToolQuestion } from './protocol';

const TIME_ZONE = 'America/Sao_Paulo';
const DATE_RE = /(?<![\d/.,-])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/%]|[.,-]\d)(?:\s*(?:,|às|as)?\s*(\d{1,2})(?:h(\d{2})?|:(\d{2}))(?![\p{L}\d]))?/gu;
const CUE_RE = /(?<!\p{L})(?:seg|ter|qua|qui|sex|s[aá]b|dom|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|dia|data|prazo)(?:-feira)?[\s,:(]*$/iu;
const COUNT_RE = /^\s*(?:testes?|tests?|checks?|itens|items|pontos|PRs|arquivos|passos|bots)(?!\p{L})/iu;

const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function wallClock(ms: number) {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return { year: p.year, day: Date.UTC(p.year, p.month - 1, p.day), minutes: p.hour * 60 + p.minute };
}

function calendarDay(year: number, month: number, day: number): number | null {
  const at = Date.UTC(year, month - 1, day);
  const d = new Date(at);
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? at : null;
}

// Only weekdays, times and connectors may sit around a date for the text to be nothing but dates.
const DATE_FILLER_RE = /(?<![\p{L}\d])(?:(?:seg|ter|qua|qui|sex|s[aá]b|dom|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)(?:-feira)?|dia|às|as|e|ou|\d{1,2}(?:h(?:\d{2})?|:\d{2}))(?![\p{L}\d])/giu;

export function isOnlyDates(text: string): boolean {
  const rest = text.replace(DATE_RE, ' ');
  return rest !== text && !/[\p{L}\d]/u.test(rest.replace(DATE_FILLER_RE, ' '));
}

// A date without a year means the occurrence closest to when it was written.
function datesIn(text: string, writtenAt: number, now: number) {
  const written = wallClock(writtenAt);
  const today = wallClock(now);
  const found: { text: string; day: number; written: number; passed: boolean }[] = [];
  for (const m of text.matchAll(DATE_RE)) {
    const [whole, dd, mm, yy, hh, afterH, afterColon] = m;
    const cued = CUE_RE.test(text.slice(0, m.index));
    if (!yy && !cued && (dd.length < 2 || mm.length < 2 || COUNT_RE.test(text.slice(m.index + whole.length)))) continue;
    if (dd === '24' && mm === '7' && !yy) continue;
    const years = yy ? [yy.length === 2 ? 2000 + Number(yy) : Number(yy)] : [written.year - 1, written.year, written.year + 1];
    const days = years.map((y) => calendarDay(y, Number(mm), Number(dd))).filter((d): d is number => d !== null);
    if (!days.length) continue;
    const day = days.reduce((a, b) => (Math.abs(b - written.day) < Math.abs(a - written.day) ? b : a));
    const minutes = hh === undefined ? null : Number(hh) * 60 + Number(afterH ?? afterColon ?? 0);
    const passed = day < today.day || (day === today.day && minutes !== null && minutes < today.minutes);
    found.push({ text: whole.trim(), day, written: written.day, passed });
  }
  return found;
}

// A date already past when asked is left out: the question knew.
export function pastDates(text: string, writtenAt: number, now: number): string[] {
  return datesIn(text, writtenAt, now).filter((d) => d.passed && d.day >= d.written).map((d) => d.text);
}

export function hasUpcomingDate(text: string, writtenAt: number, now: number): boolean {
  return datesIn(text, writtenAt, now).some((d) => !d.passed);
}

export function pastDatesInQuestions(questions: readonly ToolQuestion[], writtenAt: number, now: number): string[] {
  const texts = questions.flatMap((q) => [q.header, q.question, q.deadline, ...q.options.flatMap((o) => [o.label, o.description])]);
  return [...new Set(texts.flatMap((t) => (t ? pastDates(t, writtenAt, now) : [])))];
}
