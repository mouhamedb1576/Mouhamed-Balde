export const SENEGAL_MOBILE_PREFIXES = ['77', '78', '71', '75', '76', '70'] as const;

export interface SenegalPhoneTextCheckResult {
  hasPhoneNumber: boolean;
  reasonFr: string;
}

const SENEGAL_9_DIGIT_REGEX = /(?:77|78|71|75|76|70)\d{7}/;
const SENEGAL_221_REGEX = /(?:00)?221((?:77|78|71|75|76|70)\d{7})/;

const UNICODE_DIGIT_MAP: Record<string, string> = {
  '０': '0', '１': '1', '２': '2', '３': '3', '４': '4',
  '５': '5', '６': '6', '７': '7', '８': '8', '９': '9',
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '⓪': '0', '①': '1', '②': '2', '③': '3', '④': '4',
  '⑤': '5', '⑥': '6', '⑦': '7', '⑧': '8', '⑨': '9',
};

function normalizeUnicodeDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    out += UNICODE_DIGIT_MAP[ch] ?? ch;
  }
  return out;
}

function normalizeAsciiAndLookalikes(token: string): string {
  // Inside tokens containing digits, map common visual lookalike letters to digits
  const hasDigit = /\d/.test(token);
  if (!hasDigit) return token;
  return token
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8');
}

const FRENCH_COMPOUND_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bquatre[\s-]+vingt[\s-]+dix[\s-]+neuf\b/g, ' 99 '],
  [/\bquatre[\s-]+vingt[\s-]+dix[\s-]+huit\b/g, ' 98 '],
  [/\bquatre[\s-]+vingt[\s-]+dix[\s-]+sept\b/g, ' 97 '],
  [/\bquatre[\s-]+vingt[\s-]+seize\b/g, ' 96 '],
  [/\bquatre[\s-]+vingt[\s-]+quinze\b/g, ' 95 '],
  [/\bquatre[\s-]+vingt[\s-]+quatorze\b/g, ' 94 '],
  [/\bquatre[\s-]+vingt[\s-]+treize\b/g, ' 93 '],
  [/\bquatre[\s-]+vingt[\s-]+douze\b/g, ' 92 '],
  [/\bquatre[\s-]+vingt[\s-]+onze\b/g, ' 91 '],
  [/\bquatre[\s-]+vingt[\s-]+dix\b/g, ' 90 '],
  [/\bquatre[\s-]+vingt[\s-]+(?:et[\s-]+)?un\b/g, ' 81 '],
  [/\bquatre[\s-]+vingt[\s-]+deux\b/g, ' 82 '],
  [/\bquatre[\s-]+vingt[\s-]+trois\b/g, ' 83 '],
  [/\bquatre[\s-]+vingt[\s-]+quatre\b/g, ' 84 '],
  [/\bquatre[\s-]+vingt[\s-]+cinq\b/g, ' 85 '],
  [/\bquatre[\s-]+vingt[\s-]+six\b/g, ' 86 '],
  [/\bquatre[\s-]+vingt[\s-]+sept\b/g, ' 87 '],
  [/\bquatre[\s-]+vingt[\s-]+huit\b/g, ' 88 '],
  [/\bquatre[\s-]+vingt[\s-]+neuf\b/g, ' 89 '],
  [/\bquatre[\s-]+vingts?\b/g, ' 80 '],
  [/\bsoixante[\s-]+dix[\s-]+neuf\b/g, ' 79 '],
  [/\bsoixante[\s-]+dix[\s-]+huit\b/g, ' 78 '],
  [/\bsoixante[\s-]+dix[\s-]+sept\b/g, ' 77 '],
  [/\bsoixante[\s-]+seize\b/g, ' 76 '],
  [/\bsoixante[\s-]+quinze\b/g, ' 75 '],
  [/\bsoixante[\s-]+quatorze\b/g, ' 74 '],
  [/\bsoixante[\s-]+treize\b/g, ' 73 '],
  [/\bsoixante[\s-]+douze\b/g, ' 72 '],
  [/\bsoixante[\s-]+(?:et[\s-]+)?onze\b/g, ' 71 '],
  [/\bsoixante[\s-]+dix\b/g, ' 70 '],
  [/\bsoixante[\s-]+neuf\b/g, ' 69 '],
  [/\bsoixante[\s-]+huit\b/g, ' 68 '],
  [/\bsoixante[\s-]+sept\b/g, ' 67 '],
  [/\bsoixante[\s-]+six\b/g, ' 66 '],
  [/\bsoixante[\s-]+cinq\b/g, ' 65 '],
  [/\bsoixante[\s-]+quatre\b/g, ' 64 '],
  [/\bsoixante[\s-]+trois\b/g, ' 63 '],
  [/\bsoixante[\s-]+deux\b/g, ' 62 '],
  [/\bsoixante[\s-]+(?:et[\s-]+)?un\b/g, ' 61 '],
  [/\bsoixante\b/g, ' 60 '],
  [/\bcinquante[\s-]+neuf\b/g, ' 59 '],
  [/\bcinquante[\s-]+huit\b/g, ' 58 '],
  [/\bcinquante[\s-]+sept\b/g, ' 57 '],
  [/\bcinquante[\s-]+six\b/g, ' 56 '],
  [/\bcinquante[\s-]+cinq\b/g, ' 55 '],
  [/\bcinquante[\s-]+quatre\b/g, ' 54 '],
  [/\bcinquante[\s-]+trois\b/g, ' 53 '],
  [/\bcinquante[\s-]+deux\b/g, ' 52 '],
  [/\bcinquante[\s-]+(?:et[\s-]+)?un\b/g, ' 51 '],
  [/\bcinquante\b/g, ' 50 '],
  [/\bquarante[\s-]+neuf\b/g, ' 49 '],
  [/\bquarante[\s-]+huit\b/g, ' 48 '],
  [/\bquarante[\s-]+sept\b/g, ' 47 '],
  [/\bquarante[\s-]+six\b/g, ' 46 '],
  [/\bquarante[\s-]+cinq\b/g, ' 45 '],
  [/\bquarante[\s-]+quatre\b/g, ' 44 '],
  [/\bquarante[\s-]+trois\b/g, ' 43 '],
  [/\bquarante[\s-]+deux\b/g, ' 42 '],
  [/\bquarante[\s-]+(?:et[\s-]+)?un\b/g, ' 41 '],
  [/\bquarante\b/g, ' 40 '],
  [/\btrente[\s-]+neuf\b/g, ' 39 '],
  [/\btrente[\s-]+huit\b/g, ' 38 '],
  [/\btrente[\s-]+sept\b/g, ' 37 '],
  [/\btrente[\s-]+six\b/g, ' 36 '],
  [/\btrente[\s-]+cinq\b/g, ' 35 '],
  [/\btrente[\s-]+quatre\b/g, ' 34 '],
  [/\btrente[\s-]+trois\b/g, ' 33 '],
  [/\btrente[\s-]+deux\b/g, ' 32 '],
  [/\btrente[\s-]+(?:et[\s-]+)?un\b/g, ' 31 '],
  [/\btrente\b/g, ' 30 '],
  [/\bvingt[\s-]+neuf\b/g, ' 29 '],
  [/\bvingt[\s-]+huit\b/g, ' 28 '],
  [/\bvingt[\s-]+sept\b/g, ' 27 '],
  [/\bvingt[\s-]+six\b/g, ' 26 '],
  [/\bvingt[\s-]+cinq\b/g, ' 25 '],
  [/\bvingt[\s-]+quatre\b/g, ' 24 '],
  [/\bvingt[\s-]+trois\b/g, ' 23 '],
  [/\bvingt[\s-]+deux\b/g, ' 22 '],
  [/\bvingt[\s-]+(?:et[\s-]+)?un\b/g, ' 21 '],
  [/\bvingt\b/g, ' 20 '],
  [/\bdix[\s-]+neuf\b/g, ' 19 '],
  [/\bdix[\s-]+huit\b/g, ' 18 '],
  [/\bdix[\s-]+sept\b/g, ' 17 '],
  [/\bseize\b/g, ' 16 '],
  [/\bquinze\b/g, ' 15 '],
  [/\bquatorze\b/g, ' 14 '],
  [/\btreize\b/g, ' 13 '],
  [/\bdouze\b/g, ' 12 '],
  [/\bonze\b/g, ' 11 '],
  [/\bdix\b/g, ' 10 '],
  [/\bzeros?\b/g, ' 0 '],
  [/\bun\b/g, ' 1 '],
  [/\bdeux\b/g, ' 2 '],
  [/\btrois\b/g, ' 3 '],
  [/\bquatre\b/g, ' 4 '],
  [/\bcinq\b/g, ' 5 '],
  [/\bsix\b/g, ' 6 '],
  [/\bsept\b/g, ' 7 '],
  [/\bhuit\b/g, ' 8 '],
  [/\bneuf\b/g, ' 9 '],
];

function stripToSegmentedDigitChunks(textWithSentinels: string): string[] {
  // Split at hard unit boundaries (`#`) so adjacent prices (e.g. "75 000 FCFA, 75 000 FCFA") do not merge
  return textWithSentinels
    .split('#')
    .map((segment) => segment.replace(/\D/g, ''))
    .filter((digits) => digits.length >= 9);
}

function extractCandidateDigitStreams(rawText: string): string[] {
  const normalizedUnicode = normalizeUnicodeDigits(rawText || '');
  const lowered = normalizedUnicode
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:fcfa|cfa|xof|m2|m²)\b/g, '#');

  // Stream 1: Pure digits across each unit-separated segment (catches spaces, dots, dashes, emojis, newlines)
  const rawSegments = stripToSegmentedDigitChunks(
    normalizedUnicode.replace(/\b(?:fcfa|cfa|xof|m2|m²)\b/gi, '#')
  );

  // Stream 2: Lookalike letter substitution on tokens that mix letters & digits
  const lookalikeNormalized = lowered
    .split(/\s+/)
    .map((tok) => normalizeAsciiAndLookalikes(tok))
    .join(' ');
  const lookalikeSegments = stripToSegmentedDigitChunks(lookalikeNormalized);

  // Stream 3: French written-out numbers converted to digits
  let frenchReplaced = lowered;
  for (const [pattern, replacement] of FRENCH_COMPOUND_REPLACEMENTS) {
    frenchReplaced = frenchReplaced.replace(pattern, replacement);
  }
  const frenchSegments = stripToSegmentedDigitChunks(frenchReplaced);

  return [...rawSegments, ...lookalikeSegments, ...frenchSegments];
}

function hasSenegalPatternInStream(digits: string): boolean {
  if (!digits || digits.length < 9) return false;
  if (SENEGAL_9_DIGIT_REGEX.test(digits)) return true;
  if (SENEGAL_221_REGEX.test(digits)) return true;
  return false;
}

/**
 * Detects Senegalese mobile phone numbers (starting with 77, 78, 71, 75, 76, or 70,
 * 9 digits total), including spaced, punctuated, lookalike, +221, or French-word forms.
 */
export function analyzeTextForSenegalPhoneNumbers(
  rawText: string
): SenegalPhoneTextCheckResult {
  if (!rawText || !rawText.trim()) {
    return { hasPhoneNumber: false, reasonFr: '' };
  }

  const streams = extractCandidateDigitStreams(rawText);
  for (const stream of streams) {
    if (hasSenegalPatternInStream(stream)) {
      return {
        hasPhoneNumber: true,
        reasonFr:
          'Le texte contient un numéro sénégalais à 9 chiffres (77, 78, 71, 75, 76 ou 70), même masqué ou espacé.',
      };
    }
  }

  return { hasPhoneNumber: false, reasonFr: '' };
}
