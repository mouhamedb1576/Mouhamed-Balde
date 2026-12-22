export interface SearchableUserEntry {
  key: string;
  uid: string;
  name: string;
  neighborhoods: string[];
  region: string;
  role: 'locataire' | 'bailleur' | 'other';
  roleLabel: string;
  photoUrl: string;
  totalRooms: number;
  availableRooms: number;
  hasVerified: boolean;
  isOfficialBrand: boolean;
  isOfficialManager?: boolean;
  searchAliases?: string[];
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function phoneticNormalizeFr(value: string): string {
  const clean = normalizeSearchText(value);
  if (!clean) return '';
  return clean
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c(?=[aou])/g, 'k')
    .replace(/eau/g, 'o')
    .replace(/au/g, 'o')
    .replace(/ou/g, 'u')
    .replace(/ai|ei/g, 'e')
    .replace(/y/g, 'i')
    .replace(/h/g, '')
    .replace(/([a-z0-9])\1+/g, '$1');
}

export function damerauLevenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp: number[][] = Array.from({ length: la + 1 }, () =>
    new Array<number>(lb + 1).fill(0)
  );
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[la][lb];
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (!needle || needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) {
      ni += 1;
    }
  }
  return ni === needle.length;
}

function maxTypoTolerance(tokenLen: number): number {
  if (tokenLen <= 2) return 0;
  if (tokenLen <= 4) return 1;
  if (tokenLen <= 8) return 2;
  return 3;
}

export interface RankedUserMatch {
  entry: SearchableUserEntry;
  matchType: 'exact' | 'suggestion';
  score: number;
}

export function rankUsersByQuery(
  query: string,
  entries: SearchableUserEntry[]
): {
  exactMatches: RankedUserMatch[];
  fuzzyMatches: RankedUserMatch[];
  spellingSuggestions: string[];
} {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) {
    return { exactMatches: [], fuzzyMatches: [], spellingSuggestions: [] };
  }

  const qTokens = qNorm.split(' ').filter(Boolean);
  const qPhonetic = phoneticNormalizeFr(qNorm);
  const exactMatches: RankedUserMatch[] = [];
  const fuzzyMatches: RankedUserMatch[] = [];
  const suggestionScores = new Map<string, number>();

  const recordSuggestion = (label: string, score: number) => {
    const clean = label.trim();
    if (!clean) return;
    const prev = suggestionScores.get(clean) ?? -Infinity;
    if (score > prev) {
      suggestionScores.set(clean, score);
    }
  };

  for (const entry of entries) {
    const nameNorm = normalizeSearchText(entry.name);
    const nameWords = nameNorm.split(' ').filter(Boolean);
    const areaNorm = normalizeSearchText(entry.neighborhoods.join(' '));
    const roleNorm = normalizeSearchText(entry.roleLabel);
    const regionNorm = normalizeSearchText(entry.region);
    const aliasNorm = normalizeSearchText((entry.searchAliases ?? []).join(' '));
    const fullHaystack = `${nameNorm} ${areaNorm} ${roleNorm} ${regionNorm} ${aliasNorm}`.trim();

    if (nameNorm === qNorm) {
      exactMatches.push({ entry, matchType: 'exact', score: 1000 });
      continue;
    }

    if (nameNorm.startsWith(qNorm)) {
      exactMatches.push({ entry, matchType: 'exact', score: 900 - nameNorm.length * 0.1 });
      recordSuggestion(entry.name, 900 - nameNorm.length * 0.1);
      continue;
    }

    if (nameWords.some((w) => w.startsWith(qNorm))) {
      exactMatches.push({ entry, matchType: 'exact', score: 850 - nameNorm.length * 0.1 });
      recordSuggestion(entry.name, 850 - nameNorm.length * 0.1);
      continue;
    }

    if (qTokens.every((tok) => fullHaystack.includes(tok))) {
      const inNameCount = qTokens.filter((tok) => nameNorm.includes(tok)).length;
      const base = inNameCount === qTokens.length ? 780 : 650 + inNameCount * 30;
      exactMatches.push({ entry, matchType: 'exact', score: base });
      if (inNameCount > 0) {
        recordSuggestion(entry.name, base);
      }
      continue;
    }

    // Orthographic / phonetic / typo-tolerant matching
    let totalFuzzyScore = 0;
    let allTokensMatched = true;

    for (const tok of qTokens) {
      const tokPhonetic = phoneticNormalizeFr(tok);
      let bestTokScore = 0;

      // Compare against full name and individual name words
      const candidates = [
        ...nameWords.map((w, idx) => ({ word: w, raw: entry.name.split(/\s+/)[idx] || w, weight: 1 })),
        { word: nameNorm, raw: entry.name, weight: 1.05 },
      ];

      for (const cand of candidates) {
        if (!cand.word) continue;

        if (cand.word.includes(tok)) {
          bestTokScore = Math.max(bestTokScore, 520 * cand.weight);
          continue;
        }

        const candPhonetic = phoneticNormalizeFr(cand.word);
        if (tokPhonetic && candPhonetic === tokPhonetic) {
          bestTokScore = Math.max(bestTokScore, 500 * cand.weight);
          recordSuggestion(cand.raw, 500);
          continue;
        }
        if (tokPhonetic.length >= 3 && candPhonetic.startsWith(tokPhonetic)) {
          bestTokScore = Math.max(bestTokScore, 470 * cand.weight);
          recordSuggestion(cand.raw, 470);
          continue;
        }

        // Prefix edit distance (handles typos while typing a longer name)
        const prefixSlice = cand.word.slice(0, Math.min(cand.word.length, tok.length + 1));
        const distFull = damerauLevenshtein(tok, cand.word);
        const distPrefix = damerauLevenshtein(tok, prefixSlice);
        const bestDist = Math.min(distFull, distPrefix);
        const allowed = maxTypoTolerance(tok.length);

        if (bestDist <= allowed && tok.length >= 2) {
          const distScore = (440 - bestDist * 75) * cand.weight;
          if (distScore > bestTokScore) {
            bestTokScore = distScore;
            recordSuggestion(cand.raw, distScore);
          }
          continue;
        }

        const distPhonetic = damerauLevenshtein(tokPhonetic, candPhonetic);
        if (tokPhonetic.length >= 3 && distPhonetic <= maxTypoTolerance(tokPhonetic.length)) {
          const pScore = (410 - distPhonetic * 70) * cand.weight;
          if (pScore > bestTokScore) {
            bestTokScore = pScore;
            recordSuggestion(cand.raw, pScore);
          }
          continue;
        }

        if (tok.length >= 3 && isOrderedSubsequence(tok, cand.word)) {
          const ratio = tok.length / cand.word.length;
          if (ratio >= 0.45) {
            const subScore = (300 + ratio * 90) * cand.weight;
            if (subScore > bestTokScore) {
              bestTokScore = subScore;
              recordSuggestion(cand.raw, subScore);
            }
          }
        }
      }

      // Also tolerate minor typos in neighborhood name when single query
      if (bestTokScore === 0 && areaNorm) {
        const areaWords = areaNorm.split(' ').filter(Boolean);
        for (const aw of areaWords) {
          const d = damerauLevenshtein(tok, aw);
          if (tok.length >= 3 && d <= maxTypoTolerance(tok.length)) {
            bestTokScore = Math.max(bestTokScore, 310 - d * 60);
          }
        }
      }

      if (bestTokScore <= 0) {
        allTokensMatched = false;
        break;
      }
      totalFuzzyScore += bestTokScore;
    }

    // Whole-query phonetic/edit fallback (e.g. missing space "mamadoudiallo" -> "Mamadou Diallo")
    if (!allTokensMatched && qNorm.length >= 4) {
      const compactQuery = qNorm.replace(/\s+/g, '');
      const compactName = nameNorm.replace(/\s+/g, '');
      const compactDist = damerauLevenshtein(compactQuery, compactName);
      if (compactDist <= maxTypoTolerance(compactQuery.length)) {
        allTokensMatched = true;
        totalFuzzyScore = 430 - compactDist * 65;
        recordSuggestion(entry.name, totalFuzzyScore);
      } else if (
        qPhonetic.length >= 4 &&
        damerauLevenshtein(qPhonetic.replace(/\s+/g, ''), phoneticNormalizeFr(compactName)) <=
          maxTypoTolerance(qPhonetic.length)
      ) {
        allTokensMatched = true;
        totalFuzzyScore = 390;
        recordSuggestion(entry.name, totalFuzzyScore);
      }
    }

    if (allTokensMatched && totalFuzzyScore > 0) {
      const avgScore = totalFuzzyScore / qTokens.length;
      fuzzyMatches.push({ entry, matchType: 'suggestion', score: avgScore });
      recordSuggestion(entry.name, avgScore);
    }
  }

  exactMatches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.entry.totalRooms !== a.entry.totalRooms) {
      return b.entry.totalRooms - a.entry.totalRooms;
    }
    return a.entry.name.localeCompare(b.entry.name, 'fr');
  });

  fuzzyMatches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.entry.name.localeCompare(b.entry.name, 'fr');
  });

  const spellingSuggestions = Array.from(suggestionScores.entries())
    .filter(([label]) => normalizeSearchText(label) !== qNorm)
    .sort((a, b) => b[1] - a[1])
    .map(([label]) => label)
    .filter((label, idx, arr) => {
      const norm = normalizeSearchText(label);
      return arr.findIndex((other) => normalizeSearchText(other) === norm) === idx;
    })
    .slice(0, 6);

  return { exactMatches, fuzzyMatches, spellingSuggestions };
}

export function matchesRoomQuery(query: string, searchableFields: string[]): boolean {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) return true;
  const haystack = normalizeSearchText(searchableFields.join(' '));
  const tokens = qNorm.split(' ').filter(Boolean);
  if (tokens.every((tok) => haystack.includes(tok))) return true;

  // Typo tolerance on room search words
  const words = haystack.split(' ').filter(Boolean);
  return tokens.every((tok) => {
    if (haystack.includes(tok)) return true;
    const allowed = maxTypoTolerance(tok.length);
    if (allowed === 0) return false;
    return words.some((w) => {
      const slice = w.slice(0, Math.min(w.length, tok.length + 1));
      return (
        damerauLevenshtein(tok, w) <= allowed ||
        damerauLevenshtein(tok, slice) <= allowed
      );
    });
  });
}

export interface RoomSearchableItem {
  id: string;
  title: string;
  neighborhood: string;
  locationDetails?: string;
  description: string;
  ownerName?: string;
  categoryLabel: string;
  amenities: string[];
  priceMonthFcfa: number;
}

const ROOM_COMMON_TERMS = [
  'Climatisation',
  'Ventilateur',
  'Wifi',
  'Meublé',
  'Douche interne',
  'Carrelage',
  'Compteur individuel',
  'Cuisine équipée',
  'Sécurisé',
  'Chambre',
  'Studio',
  'Suite',
  'Maison',
];

export function rankRoomsByQuery<T extends RoomSearchableItem>(
  query: string,
  items: T[],
  categoryLabels: Record<string, string>,
  neighborhoodNames: string[]
): {
  exactIds: Set<string>;
  fuzzyMatches: Array<{ item: T; score: number }>;
  spellingSuggestions: string[];
} {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) {
    return { exactIds: new Set<string>(), fuzzyMatches: [], spellingSuggestions: [] };
  }

  const qTokens = qNorm.split(' ').filter(Boolean);
  const qPhonetic = phoneticNormalizeFr(qNorm);

  // Build deduplicated spelling dictionary from categories, Kolda neighborhoods, room titles, amenities & common terms
  const dictionary = new Map<string, { raw: string; norm: string; words: string[]; priority: number }>();
  const addCandidate = (raw: string, priority: number) => {
    const clean = raw.trim();
    if (!clean || clean.length < 3) return;
    const norm = normalizeSearchText(clean);
    if (!norm) return;
    const existing = dictionary.get(norm);
    if (!existing || priority > existing.priority) {
      dictionary.set(norm, {
        raw: clean,
        norm,
        words: norm.split(' ').filter(Boolean),
        priority,
      });
    }
  };

  Object.values(categoryLabels).forEach((lbl) => addCandidate(lbl, 1.15));
  neighborhoodNames.forEach((n) => addCandidate(n.split(',')[0].trim(), 1.2));
  ROOM_COMMON_TERMS.forEach((t) => addCandidate(t, 1.05));
  items.forEach((item) => {
    addCandidate(item.neighborhood.split(',')[0].trim(), 1.15);
    addCandidate(item.title, 0.95);
    item.amenities.forEach((am) => addCandidate(am, 1.0));
  });

  // Score dictionary candidates against user typing for orthographic/phonetic spelling suggestions
  const suggestionScores = new Map<string, number>();
  for (const cand of dictionary.values()) {
    if (cand.norm === qNorm) continue;

    let bestScore = 0;
    if (cand.norm.startsWith(qNorm)) {
      bestScore = Math.max(bestScore, 780 * cand.priority);
    } else if (cand.words.some((w) => w.startsWith(qNorm))) {
      bestScore = Math.max(bestScore, 700 * cand.priority);
    } else if (qNorm.length >= 3 && cand.norm.includes(qNorm)) {
      bestScore = Math.max(bestScore, 610 * cand.priority);
    }

    // Phonetic or typo-tolerant match per typed token (and whole query)
    for (const tok of qTokens) {
      if (tok.length < 2) continue;
      const tokPh = phoneticNormalizeFr(tok);
      const allowed = maxTypoTolerance(tok.length);

      for (const word of cand.words) {
        if (word.startsWith(tok)) {
          bestScore = Math.max(bestScore, 640 * cand.priority);
          continue;
        }
        const wordPh = phoneticNormalizeFr(word);
        if (tokPh.length >= 3 && (wordPh === tokPh || wordPh.startsWith(tokPh))) {
          bestScore = Math.max(bestScore, 590 * cand.priority);
          continue;
        }
        const prefixSlice = word.slice(0, Math.min(word.length, tok.length + 1));
        const dFull = damerauLevenshtein(tok, word);
        const dPref = damerauLevenshtein(tok, prefixSlice);
        const dMin = Math.min(dFull, dPref);
        if (allowed > 0 && dMin <= allowed) {
          bestScore = Math.max(bestScore, (550 - dMin * 90) * cand.priority);
        } else if (
          tokPh.length >= 3 &&
          damerauLevenshtein(tokPh, wordPh) <= maxTypoTolerance(tokPh.length)
        ) {
          bestScore = Math.max(bestScore, 460 * cand.priority);
        }
      }
    }

    if (bestScore === 0 && qPhonetic.length >= 3) {
      const candPh = phoneticNormalizeFr(cand.norm);
      if (candPh.startsWith(qPhonetic)) {
        bestScore = 540 * cand.priority;
      } else {
        const d = damerauLevenshtein(qPhonetic, candPh);
        if (d <= maxTypoTolerance(qPhonetic.length)) {
          bestScore = (480 - d * 75) * cand.priority;
        }
      }
    }

    if (bestScore > 0) {
      suggestionScores.set(cand.raw, bestScore);
    }
  }

  const spellingSuggestions = Array.from(suggestionScores.entries())
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .map(([raw]) => raw)
    .filter((label, idx, arr) => {
      const norm = normalizeSearchText(label);
      return arr.findIndex((other) => normalizeSearchText(other) === norm) === idx;
    })
    .slice(0, 6);

  // Compute exact matches vs fuzzy fallback room matches (when exact filters/words miss phonetically)
  const exactIds = new Set<string>();
  const fuzzyMatches: Array<{ item: T; score: number }> = [];

  for (const item of items) {
    const fields = [
      item.title,
      item.neighborhood,
      item.locationDetails || '',
      item.description,
      item.ownerName || '',
      item.categoryLabel,
      item.amenities.join(' '),
      String(item.priceMonthFcfa),
    ];
    if (matchesRoomQuery(query, fields)) {
      exactIds.add(item.id);
      continue;
    }

    const haystackNorm = normalizeSearchText(fields.join(' '));
    const words = haystackNorm.split(' ').filter(Boolean);
    let itemScore = 0;
    let matchedTokens = 0;

    for (const tok of qTokens) {
      if (tok.length < 3) continue;
      const tokPh = phoneticNormalizeFr(tok);
      let tokBest = 0;
      for (const w of words) {
        if (w.includes(tok)) {
          tokBest = Math.max(tokBest, 500);
          continue;
        }
        const wPh = phoneticNormalizeFr(w);
        if (tokPh && (wPh === tokPh || wPh.startsWith(tokPh))) {
          tokBest = Math.max(tokBest, 430);
          continue;
        }
        const d = damerauLevenshtein(tok, w);
        const tol = Math.max(1, maxTypoTolerance(tok.length) + 1);
        if (d <= tol) {
          tokBest = Math.max(tokBest, 380 - d * 65);
        } else if (tokPh.length >= 3 && damerauLevenshtein(tokPh, wPh) <= maxTypoTolerance(tokPh.length)) {
          tokBest = Math.max(tokBest, 340);
        } else if (tok.length >= 4 && isOrderedSubsequence(tok, w) && tok.length / w.length >= 0.55) {
          tokBest = Math.max(tokBest, 260);
        }
      }
      if (tokBest > 0) {
        matchedTokens += 1;
        itemScore += tokBest;
      }
    }

    if (matchedTokens > 0 && itemScore > 0) {
      fuzzyMatches.push({ item, score: itemScore / qTokens.length });
    }
  }

  fuzzyMatches.sort((a, b) => b.score - a.score);

  return { exactIds, fuzzyMatches: fuzzyMatches.slice(0, 12), spellingSuggestions };
}

