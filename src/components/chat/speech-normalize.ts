// Cleans up pt-BR dictation: maps misheard English/tech words to the canonical
// spelling, collapses elongated vowels and drops hesitation fillers.

// canonical -> misheard variants. Add entries here; each variant also matches its
// plural (variant + "s" -> canonical + "s"). Only list variants that are not real
// Portuguese words ("chá", "chato", "chave" must never be here).
export const DICTATION_VOCAB: Record<string, string[]> = {
  chat: ['xat', 'tchat', 'tchát', 'chét', 'chéti', 'chéte', 'chet', 'xét', 'chati'],
  deck: ['dek', 'déck', 'dék', 'déqui', 'dequi'],
  kanban: ['canban', 'kambam', 'camban'],
  PR: ['pê érre', 'pê erre', 'pi érre', 'pi erre'],
  Tainan: ['taynan', 'tainam'],
};

const LETTER = String.raw`[\p{L}\p{N}]`;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const VOCAB_RULES = Object.entries(DICTATION_VOCAB).map(([canonical, variants]) => ({
  canonical,
  re: new RegExp(
    `(?<!${LETTER})(${variants.map((v) => escape(v).replace(/ /g, '\\s+')).join('|')})(s?)(?!${LETTER})`,
    'giu',
  ),
}));

function applyVocab(text: string): string {
  let out = text;
  for (const { canonical, re } of VOCAB_RULES) {
    out = out.replace(re, (match, _variant: string, plural: string) => {
      const keepsCase = canonical === canonical.toLowerCase();
      const head = keepsCase && /^\p{Lu}/u.test(match) ? canonical[0].toUpperCase() + canonical.slice(1) : canonical;
      return head + plural.toLowerCase();
    });
  }
  return out;
}

const FILLER = '(?:é{2,}|h?ã+h*|ãh+|ahn+|hum+|hmm+|ehh+)';
const FILLER_RE = new RegExp(`(?<!${LETTER})${FILLER}(?!${LETTER})(,?)([ \\t]*)`, 'giu');
const MARK = '\u0000';

function dropFillers(text: string): string {
  const marked = text.replace(FILLER_RE, (_m, _comma: string, _space: string, offset: number, whole: string) => {
    const before = whole.slice(0, offset);
    return /(^\s*|[.!?…]\s+)$/.test(before) ? MARK : '';
  });
  return marked.replace(new RegExp(`${MARK}+(\\s*)(\\p{L})?`, 'gu'), (_m, space: string, letter?: string) =>
    (letter ? space + letter.toUpperCase() : space),
  );
}

// 3+ of the same letter in a row is never Portuguese ("praaa", "genteee"); 2 is
// ("cooperar", "leem"), so it stays. "www" is kept.
function collapseElongation(text: string): string {
  return text.replace(/(?![wW])(\p{L})\1{2,}/giu, '$1');
}

export function normalizeDictation(text: string): string {
  if (!text) return text;
  return applyVocab(collapseElongation(dropFillers(text)));
}

// Spoken marks, longest first so "ponto e vírgula" never loses to "vírgula".
const SPOKEN_MARKS: [string, string][] = [
  ['ponto e vírgula', ';'], ['ponto de interrogação', '?'], ['ponto de exclamação', '!'],
  ['dois pontos', ':'], ['ponto final', '.'], ['reticências', '…'], ['vírgula', ','],
];
const SPOKEN_RE = new RegExp(
  `\\s*(?<!${LETTER})(${SPOKEN_MARKS.map(([w]) => w.replace(/ /g, '\\s+')).join('|')})(?!${LETTER})[,.]?(\\s+|$)`,
  'giu',
);
const markOf = (spoken: string) => SPOKEN_MARKS.find(([w]) => w === spoken.toLowerCase().replace(/\s+/g, ' '))?.[1] ?? '';
const SENTENCE_START_RE = /(^|[.!?…]\s+)(\p{Ll}[\p{Ll}\p{N}]*)(?![\p{L}\p{N}])/gu;
const AFTER_MARK_RE = /([.!?…]\s+)(\p{Ll}[\p{Ll}\p{N}]*)(?![\p{L}\p{N}])/gu;
const MIN_WORDS_FOR_PERIOD = 3;

// The browser engine returns pt-BR with no punctuation at all, and Scribe's realtime
// endpoint documents no punctuation option. Idempotent: text that already has
// marks and capitals passes through unchanged.
export function punctuateDictation(text: string, final = false, startsSentence = true): string {
  if (!text) return text;
  let out = text.replace(SPOKEN_RE, (_m, spoken: string, tail: string) => markOf(spoken) + (tail ? ' ' : ''));
  out = out.replace(startsSentence ? SENTENCE_START_RE : AFTER_MARK_RE, (_m, lead: string, word: string) => lead + word[0].toUpperCase() + word.slice(1));
  const body = out.trim();
  const words = body.split(/\s+/).length;
  if (final && words >= MIN_WORDS_FOR_PERIOD && /[\p{L}\p{N}]$/u.test(body) && !/^[/@!]/.test(body)) out = `${body}.`;
  return out;
}
