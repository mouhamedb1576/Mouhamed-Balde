export const MAX_ALLOWED_DIGITS = 5;

export function countDigits(text: string): number {
  const matches = (text || '').match(/[0-9]/g);
  return matches ? matches.length : 0;
}

export function hasTooManyDigits(text: string, maxDigits = MAX_ALLOWED_DIGITS): boolean {
  return countDigits(text) > maxDigits;
}

/**
 * Removes any ASCII digits beyond `maxDigits` so users cannot type or paste
 * phone numbers into names or listing descriptions.
 */
export function clampToMaxDigits(text: string, maxDigits = MAX_ALLOWED_DIGITS): string {
  if (!text) return '';
  const safeMax = Math.max(0, maxDigits);
  let seen = 0;
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch >= '0' && ch <= '9') {
      if (seen < safeMax) {
        out += ch;
        seen += 1;
      }
    } else {
      out += ch;
    }
  }
  return out;
}
