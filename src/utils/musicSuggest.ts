import type { YouTubeTrackSuggestion } from './youtube';

export interface MusicSuggestionResult {
  correction: string | null;
  suggestions: string[];
}

/** Popular Senegalese, West African, Afrobeat, French & international titles/artists for instant typo-tolerant suggestions. */
const CURATED_MUSIC_SUGGESTIONS: string[] = [
  // Sénégal / Mbalax / Rap Galsen
  "Youssou N'Dour",
  "Youssou N'Dour 7 Seconds",
  "Youssou N'Dour Birima",
  "Youssou N'Dour Immigrés",
  "Wally Seck",
  "Wally Seck Taxawu",
  "Wally Seck Xel",
  "Wally Seck Natural",
  "Wally Seck Diay",
  "Viviane Chidid",
  "Viviane Chidid Wuyuma",
  "Pape Diouf",
  "Pape Diouf Bëgg",
  "Titi",
  "Titi Mbalax",
  "Mia Guissé",
  "Dip Doundou Guiss",
  "Dip Doundou Guiss Calme",
  "Samba Peuzzi",
  "Omzo Dollar",
  "Ngaaka Blindé",
  "Bass Thioung",
  "Baba Maal",
  "Ismaël Lô",
  "Coumba Gawlo",
  "Thione Seck",
  "Carlous",
  "Abiba",
  "Aida Samb",
  "Jeeba",
  "Bril Fight 4",
  "Canabasse",
  "Akhlou Brick",
  "Adiouza",
  "Fata",
  "Dieyla Gueye",
  "Assane Ndiaye",
  "Kine Lam",
  "Omar Pene",
  "Orchestra Baobab",
  // Afrobeats / Afrique
  "Burna Boy",
  "Burna Boy Last Last",
  "Burna Boy City Boys",
  "Burna Boy On The Low",
  "Burna Boy Ye",
  "Wizkid Essence",
  "Wizkid Joro",
  "Davido Unavailable",
  "Davido Fall",
  "Rema Calm Down",
  "Ayra Starr Rush",
  "Ayra Starr Bloody Samaritan",
  "Asake Lonely At The Top",
  "Asake Sungba",
  "Omah Lay Soso",
  "Tems Me & U",
  "CKay Love Nwantiti",
  "Fally Ipupa",
  "Fally Ipupa Tokooos",
  "Kizz Daniel Buga",
  "Olamide",
  "Shatta Wale",
  "Sarkodie",
  "Black Sherif",
  "Diamond Platnumz",
  "Didi B",
  "Himra",
  "Josey",
  "Arafat DJ",
  "Ks Bloom",
  "Tyla Water",
  // Francophone
  "Aya Nakamura Djadja",
  "Aya Nakamura Copines",
  "Gims Bella",
  "Gims Sapés comme jamais",
  "Gims Spider",
  "Dadju Reine",
  "Dadju Jaloux",
  "Tayc Le Temps",
  "Tayc N'y pense plus",
  "Ninho Jefe",
  "Ninho Lettre à une femme",
  "Tiakola Meuda",
  "Tiakola Gasolina",
  "Stromae Alors on danse",
  "Stromae Papaoutai",
  "Soolking Guerilla",
  "Soolking Suavemente",
  "Soolking Zemër",
  "Jul",
  "Damso",
  "Hamza",
  "Booba",
  "SDM Bolide allemand",
  "Werenoi",
  "Gazo",
  "Keblack",
  "Franglish",
  "Ronisia",
  "Imen Es",
  "Vianney",
  "Slimane",
  "Vitaa",
  "Naza",
  // International
  "Akon Lonely",
  "Akon Smack That",
  "Drake",
  "Chris Brown",
  "Rihanna Diamonds",
  "The Weeknd Blinding Lights",
  "Ed Sheeran Shape of You",
  "Bad Bunny",
  "Central Cee",
  "Future",
  "Travis Scott",
  "Beyoncé",
  "Bruno Mars",
  "Bob Marley",
  "Lucky Dube",
  "Alpha Blondy",
  "Tiken Jah Fakoly",
  "Salif Keita",
  "Magic System Premier Gaou",
];

const STARTER_POPULAR_QUERIES: string[] = [
  "Wally Seck",
  "Youssou N'Dour",
  "Viviane Chidid",
  "Burna Boy",
  "Tiakola",
  "Mia Guissé",
  "Dip Doundou Guiss",
  "Tayc",
  "Rema Calm Down",
  "Aya Nakamura",
  "Gims",
  "Asake",
];

export function getPopularStarterQueries(): string[] {
  return STARTER_POPULAR_QUERIES;
}

export function normalizeMusicText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 4) return 99;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function tokenSimilarity(qToken: string, tToken: string): number {
  if (!qToken || !tToken) return 0;
  if (qToken === tToken) return 1;
  if (tToken.startsWith(qToken)) {
    return 0.88 + Math.min(0.1, qToken.length / Math.max(1, tToken.length) * 0.1);
  }
  if (qToken.length >= 3 && tToken.includes(qToken)) return 0.78;
  const dist = levenshteinDistance(qToken, tToken);
  const maxLen = Math.max(qToken.length, tToken.length);
  if (maxLen <= 1) return 0;
  const ratio = 1 - dist / maxLen;
  // Allow 1 typo for short words (3-4 chars), 2 for medium (5-8 chars), 3 for long
  if (dist === 1 && maxLen >= 3) return Math.max(ratio, 0.76);
  if (dist === 2 && maxLen >= 5) return Math.max(ratio, 0.68);
  if (dist === 3 && maxLen >= 9) return Math.max(ratio, 0.62);
  return ratio >= 0.6 ? ratio * 0.85 : 0;
}

function scoreCandidate(normQuery: string, queryTokens: string[], candidate: string): number {
  const normCand = normalizeMusicText(candidate);
  if (!normCand || !normQuery) return 0;

  if (normCand === normQuery) return 120;
  if (normCand.startsWith(normQuery)) return 105 - Math.min(18, normCand.length - normQuery.length);
  if (normCand.includes(normQuery)) return 88 - Math.min(18, normCand.indexOf(normQuery) * 0.4);

  const candTokens = normCand.split(' ').filter(Boolean);
  if (candTokens.length === 0 || queryTokens.length === 0) return 0;

  let totalScore = 0;
  let strongMatches = 0;
  for (const qt of queryTokens) {
    let best = 0;
    for (const ct of candTokens) {
      const s = tokenSimilarity(qt, ct);
      if (s > best) best = s;
      if (best >= 0.99) break;
    }
    if (best >= 0.64) strongMatches++;
    totalScore += best;
  }

  const coverage = totalScore / queryTokens.length;
  // Require at least half the tokens to reasonably match
  if (strongMatches === 0 || (queryTokens.length >= 2 && strongMatches < queryTokens.length * 0.5)) {
    return 0;
  }

  // Whole-string edit similarity boost for misspelled full names like "yousou ndur"
  const wholeDist = levenshteinDistance(normQuery, normCand.slice(0, Math.max(normQuery.length + 3, normCand.length)));
  const wholeBoost =
    wholeDist <= 2 && Math.abs(normQuery.length - normCand.length) <= 3
      ? 24 - wholeDist * 6
      : 0;

  // Slightly prefer concise titles when scores tie
  const lengthPenalty = Math.max(0, candTokens.length - queryTokens.length) * 1.4;
  return coverage * 78 + wholeBoost - lengthPenalty;
}

function cleanTrackCandidate(title: string): string {
  return title
    .replace(/\([^)]*(official|officiel|video|clip|audio|lyrics|hd|4k|visualizer)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(official|officiel|video|clip|audio|lyrics|hd|4k|visualizer)[^\]]*\]/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
}

/**
 * Combines live YouTube autocomplete suggestions, fetched track titles/artists,
 * and typo-tolerant fuzzy matching over popular regional & international songs.
 */
export function buildSpellingSuggestions(
  rawQuery: string,
  remoteSuggestions: string[],
  tracks: YouTubeTrackSuggestion[]
): MusicSuggestionResult {
  const trimmed = rawQuery.trim();
  const normQuery = normalizeMusicText(trimmed);
  if (normQuery.length < 2) {
    return { correction: null, suggestions: [] };
  }

  const queryTokens = normQuery.split(' ').filter(Boolean);
  const scored = new Map<string, { label: string; score: number }>();

  const register = (rawLabel: string, bonus: number) => {
    const label = rawLabel.replace(/\s+/g, ' ').trim().slice(0, 72);
    if (!label) return;
    const key = normalizeMusicText(label);
    if (!key) return;
    const base = scoreCandidate(normQuery, queryTokens, label);
    const finalScore = base > 0 ? base + bonus : bonus >= 26 ? bonus : 0;
    if (finalScore <= 38) return;
    const existing = scored.get(key);
    if (!existing || finalScore > existing.score) {
      scored.set(key, { label, score: finalScore });
    }
  };

  // 1. Live YouTube autocomplete gets a strong trust bonus (handles every artist/song worldwide)
  remoteSuggestions.forEach((s, idx) => {
    register(s, 30 - Math.min(10, idx * 1.2));
  });

  // 2. Curated Senegal / Afro / French / international catalog catches typos immediately
  for (const item of CURATED_MUSIC_SUGGESTIONS) {
    register(item, 14);
  }

  // 3. Cleaned titles & authors from YouTube results refine spelling naturally
  tracks.slice(0, 10).forEach((t, idx) => {
    const cleanTitle = cleanTrackCandidate(t.title);
    if (cleanTitle.length >= 3) {
      register(cleanTitle, 8 - idx * 0.5);
    }
  });

  const sorted = Array.from(scored.values()).sort((a, b) => b.score - a.score);

  // Detect a helpful "Vouliez-vous dire : ..." correction when spelling differs meaningfully
  let correction: string | null = null;
  for (const entry of sorted) {
    const normEntry = normalizeMusicText(entry.label);
    if (normEntry === normQuery) continue;
    // Skip pure suffix extensions (user is still typing e.g. "wally" -> "wally seck")
    if (normEntry.startsWith(normQuery)) continue;
    // Only suggest correction if the entry is close in length & clearly strong
    const dist = levenshteinDistance(normQuery, normEntry);
    if (
      entry.score >= 70 &&
      ((dist >= 1 && dist <= 4 && Math.abs(normEntry.length - normQuery.length) <= 4) ||
        entry.score >= 92)
    ) {
      correction = entry.label;
      break;
    }
  }

  const suggestions = sorted
    .filter((entry) => normalizeMusicText(entry.label) !== normQuery)
    .slice(0, 8)
    .map((entry) => entry.label);

  return { correction, suggestions };
}
