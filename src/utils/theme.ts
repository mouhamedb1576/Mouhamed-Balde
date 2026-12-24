export type AppThemeId = 'emerald-night' | 'instagram-dark' | 'sage' | 'sand' | 'white';

export interface AppThemeOption {
  id: AppThemeId;
  name: string;
  mood: string;
  isDark: boolean;
  themeColor: string;
  preview: {
    canvas: string;
    surface: string;
    surfaceSoft: string;
    border: string;
    ink: string;
    inkMuted: string;
    primary: string;
    accent: string;
  };
}

export const THEME_STORAGE_KEY = 'lk-theme';
export const DEFAULT_THEME_ID: AppThemeId = 'emerald-night';
export const THEME_CHANGE_EVENT = 'lk-theme-change';

export const APP_THEMES: AppThemeOption[] = [
  {
    id: 'emerald-night',
    name: 'Nuit Émeraude',
    mood: 'Sombre profond & reposant',
    isDark: true,
    themeColor: '#07130E',
    preview: {
      canvas: '#07130E',
      surface: '#0E2019',
      surfaceSoft: '#163227',
      border: '#204235',
      ink: '#ECF7F1',
      inkMuted: '#A3BEB1',
      primary: '#146B52',
      accent: '#6EE7B7',
    },
  },
  {
    id: 'instagram-dark',
    name: 'Noir Instagram',
    mood: 'Noir pur OLED & contraste net',
    isDark: true,
    themeColor: '#000000',
    preview: {
      canvas: '#000000',
      surface: '#121212',
      surfaceSoft: '#262626',
      border: '#363636',
      ink: '#F5F5F5',
      inkMuted: '#A8A8A8',
      primary: '#0095F6',
      accent: '#4BB4FF',
    },
  },
  {
    id: 'sage',
    name: 'Sauge & Pierre',
    mood: 'Vert doux & apaisant',
    isDark: false,
    themeColor: '#ECF3EF',
    preview: {
      canvas: '#ECF3EF',
      surface: '#FFFFFF',
      surfaceSoft: '#E0ECE5',
      border: '#C2D4CA',
      ink: '#13201B',
      inkMuted: '#465A51',
      primary: '#0F4C3A',
      accent: '#0F4C3A',
    },
  },
  {
    id: 'sand',
    name: 'Sable & Or',
    mood: 'Chaud, solaire & élégant',
    isDark: false,
    themeColor: '#F6F1E7',
    preview: {
      canvas: '#F6F1E7',
      surface: '#FFFDF8',
      surfaceSoft: '#E6DEC9',
      border: '#C9BA9B',
      ink: '#201A12',
      inkMuted: '#584C3D',
      primary: '#0F4C3A',
      accent: '#C27803',
    },
  },
  {
    id: 'white',
    name: 'Blanc Pur',
    mood: 'Clair, net & classique',
    isDark: false,
    themeColor: '#F7F9F8',
    preview: {
      canvas: '#F7F9F8',
      surface: '#FFFFFF',
      surfaceSoft: '#E8EFEA',
      border: '#C6D3CC',
      ink: '#13201B',
      inkMuted: '#465A51',
      primary: '#0F4C3A',
      accent: '#146B52',
    },
  },
];

const THEME_BY_ID = new Map<string, AppThemeOption>(
  APP_THEMES.map((theme) => [theme.id, theme])
);

export function isValidThemeId(value: unknown): value is AppThemeId {
  return typeof value === 'string' && THEME_BY_ID.has(value);
}

export function getThemeOption(id: AppThemeId): AppThemeOption {
  return THEME_BY_ID.get(id) ?? APP_THEMES[0];
}

export function getStoredTheme(): AppThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME_ID;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(saved)) return saved;
  } catch {
    // Ignore storage access errors (private browsing, blocked storage)
  }
  return DEFAULT_THEME_ID;
}

export function applyAppTheme(themeId: AppThemeId): AppThemeOption {
  const option = getThemeOption(themeId);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (root.dataset.theme !== option.id) {
      root.dataset.theme = option.id;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && metaTheme.getAttribute('content') !== option.themeColor) {
      metaTheme.setAttribute('content', option.themeColor);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, option.id);
    } catch {
      // Ignore storage access errors
    }
    window.dispatchEvent(new CustomEvent<AppThemeId>(THEME_CHANGE_EVENT, { detail: option.id }));
  }
  return option;
}
