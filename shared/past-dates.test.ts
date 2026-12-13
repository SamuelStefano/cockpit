import { describe, expect, it } from 'vitest';
import { pastDates, pastDatesInQuestions } from './past-dates';

const sp = (iso: string) => Date.parse(`${iso}-03:00`);
const NOW = sp('2026-12-13T11:00:00');
const past = (text: string, asked = sp('2026-12-08T10:00:00'), now = NOW) => pastDates(text, asked, now);

describe('pastDates', () => {
  it('finds a date and time that already passed', () => {
    expect(past('Qua 09/12, 17h30')).toEqual(['09/12, 17h30']);
  });

  it('ignores today and the future, but not an hour already gone today', () => {
    expect(past('13/12 ou 20/12')).toEqual([]);
    expect(past('13/12 às 10:00 ou 13/12 às 12h')).toEqual(['13/12 às 10:00']);
  });

  it('uses the Sao Paulo day', () => {
    expect(past('12/12', undefined, Date.parse('2026-12-13T02:00:00Z'))).toEqual([]);
  });

  it('resolves the year from when the question was asked', () => {
    expect(past('05/01', sp('2026-12-28T10:00:00'), sp('2026-12-30T10:00:00'))).toEqual([]);
    expect(past('28/12', sp('2026-12-27T10:00:00'), sp('2027-01-03T10:00:00'))).toEqual(['28/12']);
    expect(past('09/12/2027 e 09/12/26')).toEqual(['09/12/26']);
  });

  it('skips what is not a date', () => {
    for (const text of ['suporte 24/7', 'metade 1/2', 'passaram 10/12 testes', 'v1.09/12', '31/02', 'src/09/12', '50/60']) {
      expect(past(text), text).toEqual([]);
    }
  });

  it('needs two digits on both sides without a cue', () => {
    const asked = sp('2026-01-01T10:00:00');
    for (const text of ['nota 8/10', 'fase 3/10 concluída', '5/12 aulas prontas', '05/1']) {
      expect(past(text, asked), text).toEqual([]);
    }
    expect(past('qua 9/12')).toEqual(['9/12']);
  });

  it('warns only when the date passed on or after the day of the question', () => {
    expect(past('No dia 07/12 você aprovou X. Mantém?')).toEqual([]);
    expect(past('08/12')).toEqual(['08/12']);
  });

  it('accepts a one digit month after a date cue', () => {
    expect(past('dia 9/1', sp('2027-01-02T10:00:00'), sp('2027-01-10T10:00:00'))).toEqual(['9/1']);
  });

  it('reads question and option texts without repeating', () => {
    const questions = [{ question: 'Quando?', header: 'h', multiSelect: false, options: [{ label: 'Qua 09/12', description: 'ou 10/12' }, { label: 'Qua 09/12' }] }];
    expect(pastDatesInQuestions(questions, sp('2026-12-08T10:00:00'), NOW)).toEqual(['09/12', '10/12']);
  });
});
