export type ColorScheme = 'light' | 'dark';

export type Appearance = 'system' | ColorScheme;

export const CONTRAST_MODES = ['default', 'high'] as const;
export type ContrastMode = (typeof CONTRAST_MODES)[number];

export const THEME_FAMILIES = [
  {
    id: 'neutral',
    name: 'Neutral',
    labelZh: 'Neutral',
    labelEn: 'Neutral',
    light: 'paper',
    dark: 'midnight',
    swatchLight: 'oklch(0.52 0 0)',
    swatchDark: 'oklch(0.66 0 0)',
  },
  {
    id: 'vscode',
    name: 'VS Code',
    labelZh: 'VS Code',
    labelEn: 'VS Code',
    light: 'vscode-light',
    dark: 'vscode',
    swatchLight: 'oklch(0.63 0.17 250)',
    swatchDark: 'oklch(0.63 0.17 250)',
  },
  {
    id: 'nord',
    name: 'Nord',
    labelZh: 'Nord',
    labelEn: 'Nord',
    light: 'nord-light',
    dark: 'nord',
    swatchLight: 'oklch(0.72 0.09 220)',
    swatchDark: 'oklch(0.72 0.09 220)',
  },
  {
    id: 'solarized',
    name: 'Solarized',
    labelZh: 'Solarized',
    labelEn: 'Solarized',
    light: 'solarized',
    dark: 'solarized-dark',
    swatchLight: 'oklch(0.68 0.14 85)',
    swatchDark: 'oklch(0.68 0.14 85)',
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    labelZh: 'GitHub Copilot',
    labelEn: 'GitHub Copilot',
    light: 'copilot-light',
    dark: 'copilot-dark',
    swatchLight: 'oklch(0.54 0.191 257.5)',
    swatchDark: 'oklch(0.54 0.191 257.5)',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    labelZh: 'ChatGPT',
    labelEn: 'ChatGPT',
    light: 'chatgpt-light',
    dark: 'chatgpt-dark',
    swatchLight: 'oklch(0.58 0.14 166)',
    swatchDark: 'oklch(0.68 0.14 166)',
  },
] as const;

export type ThemeFamily = (typeof THEME_FAMILIES)[number];
export type ThemeFamilyId = ThemeFamily['id'];

export const LIGHT_THEME_CATALOG = [
  { id: "paper", label: "Neutral", labelZh: "Neutral", labelEn: "Neutral", swatch: "oklch(0.52 0 0)" },
  { id: "vscode-light", label: "VS Code", labelZh: "VS Code", labelEn: "VS Code", swatch: "oklch(0.63 0.17 250)" },
  { id: "nord-light", label: "Nord", labelZh: "Nord", labelEn: "Nord", swatch: "oklch(0.72 0.09 220)" },
  { id: "solarized", label: "Solarized", labelZh: "Solarized", labelEn: "Solarized", swatch: "oklch(0.68 0.14 85)" },
  { id: "copilot-light", label: "GitHub Copilot", labelZh: "GitHub Copilot", labelEn: "GitHub Copilot", swatch: "oklch(0.54 0.191 257.5)" },
  { id: "chatgpt-light", label: "ChatGPT", labelZh: "ChatGPT", labelEn: "ChatGPT", swatch: "oklch(0.58 0.14 166)" },
  { id: "absolutely-light", label: "Absolutely Light", labelZh: "Absolutely Light", labelEn: "Absolutely Light", swatch: "oklch(0.62 0.1081 42)" },
  { id: "ayu-light", label: "Ayu Light", labelZh: "Ayu Light", labelEn: "Ayu Light", swatch: "oklch(0.62 0.1619 66.6)" },
  { id: "catppuccin-latte", label: "Catppuccin Latte", labelZh: "Catppuccin Latte", labelEn: "Catppuccin Latte", swatch: "oklch(0.5547 0.2503 297)" },
  { id: "codex-light", label: "Codex Light", labelZh: "Codex Light", labelEn: "Codex Light", swatch: "oklch(0.62 0.1734 251.1)" },
  { id: "everforest-light", label: "Everforest Light", labelZh: "Everforest Light", labelEn: "Everforest Light", swatch: "oklch(0.61 0.1217 125.2)" },
  { id: "github-light", label: "GitHub Light", labelZh: "GitHub Light", labelEn: "GitHub Light", swatch: "oklch(0.5299 0.1906 262.5)" },
  { id: "github-light-high-contrast", label: "GitHub Light High Contrast", labelZh: "GitHub Light High Contrast", labelEn: "GitHub Light High Contrast", swatch: "oklch(0.45 0.1809 260.4)" },
  { id: "gruvbox-light", label: "Gruvbox Light", labelZh: "Gruvbox Light", labelEn: "Gruvbox Light", swatch: "oklch(0.5756 0.08 199.5)" },
  { id: "gruvbox-light-hard", label: "Gruvbox Light Hard", labelZh: "Gruvbox Light Hard", labelEn: "Gruvbox Light Hard", swatch: "oklch(0.4706 0.0816 215.8)" },
  { id: "gruvbox-light-soft", label: "Gruvbox Light Soft", labelZh: "Gruvbox Light Soft", labelEn: "Gruvbox Light Soft", swatch: "oklch(0.5656 0.08 204.5)" },
  { id: "kanagawa-lotus", label: "Kanagawa Lotus", labelZh: "Kanagawa Lotus", labelEn: "Kanagawa Lotus", swatch: "oklch(0.5211 0.0862 261.5)" },
  { id: "linear-light", label: "Linear Light", labelZh: "Linear Light", labelEn: "Linear Light", swatch: "oklch(0.5674 0.1585 275.2)" },
  { id: "material-theme-lighter", label: "Material Lighter", labelZh: "Material Lighter", labelEn: "Material Lighter", swatch: "oklch(0.5655 0.101 182.5)" },
  { id: "min-light", label: "Min Light", labelZh: "Min Light", labelEn: "Min Light", swatch: "oklch(0.5645 0.1633 253.3)" },
  { id: "night-owl-light", label: "Night Owl Light", labelZh: "Night Owl Light", labelEn: "Night Owl Light", swatch: "oklch(0.615 0.1028 186.6)" },
  { id: "notion-light", label: "Notion Light", labelZh: "Notion Light", labelEn: "Notion Light", swatch: "oklch(0.6029 0.1513 252.5)" },
  { id: "one-light", label: "One Light", labelZh: "One Light", labelEn: "One Light", swatch: "oklch(0.602 0.2155 270)" },
  { id: "proof", label: "Proof", labelZh: "Proof", labelEn: "Proof", swatch: "oklch(0.5166 0.08 164.1)" },
  { id: "raycast-light", label: "Raycast Light", labelZh: "Raycast Light", labelEn: "Raycast Light", swatch: "oklch(0.62 0.1907 23.4)" },
  { id: "rose-pine-dawn", label: "Rosé Pine Dawn", labelZh: "Rosé Pine Dawn", labelEn: "Rosé Pine Dawn", swatch: "oklch(0.62 0.1058 23)" },
  { id: "slack-ochin", label: "Slack Ochin", labelZh: "Slack Ochin", labelEn: "Slack Ochin", swatch: "oklch(0.5348 0.113 240.9)" },
  { id: "snazzy-light", label: "Snazzy Light", labelZh: "Snazzy Light", labelEn: "Snazzy Light", swatch: "oklch(0.61 0.1659 149.8)" },
  { id: "vercel-light", label: "Vercel Light", labelZh: "Vercel Light", labelEn: "Vercel Light", swatch: "oklch(0.571 0.2362 260.3)" },
  { id: "vitesse-light", label: "Vitesse Light", labelZh: "Vitesse Light", labelEn: "Vitesse Light", swatch: "oklch(0.4711 0.0946 159.7)" },
  { id: "vscode-plus-light", label: "VS Code Plus Light", labelZh: "VS Code Plus Light", labelEn: "VS Code Plus Light", swatch: "oklch(0.567 0.1546 248.5)" },
  { id: "xcode-light", label: "Xcode Light", labelZh: "Xcode Light", labelEn: "Xcode Light", swatch: "oklch(0.4586 0.3086 265)" },
] as const satisfies readonly { id: string; label: string; labelZh: string; labelEn: string; swatch: string }[];

export const DARK_THEME_CATALOG = [
  { id: "midnight", label: "Neutral", labelZh: "Neutral", labelEn: "Neutral", swatch: "oklch(0.66 0 0)" },
  { id: "vscode", label: "VS Code", labelZh: "VS Code", labelEn: "VS Code", swatch: "oklch(0.63 0.17 250)" },
  { id: "nord", label: "Nord", labelZh: "Nord", labelEn: "Nord", swatch: "oklch(0.72 0.09 220)" },
  { id: "solarized-dark", label: "Solarized", labelZh: "Solarized", labelEn: "Solarized", swatch: "oklch(0.68 0.14 85)" },
  { id: "copilot-dark", label: "GitHub Copilot", labelZh: "GitHub Copilot", labelEn: "GitHub Copilot", swatch: "oklch(0.54 0.191 257.5)" },
  { id: "chatgpt-dark", label: "ChatGPT", labelZh: "ChatGPT", labelEn: "ChatGPT", swatch: "oklch(0.68 0.14 166)" },
  { id: "absolutely-dark", label: "Absolutely Dark", labelZh: "Absolutely Dark", labelEn: "Absolutely Dark", swatch: "oklch(0.667 0.1081 42)" },
  { id: "aurora-x", label: "Aurora X", labelZh: "Aurora X", labelEn: "Aurora X", swatch: "oklch(0.7363 0.1354 268.5)" },
  { id: "ayu-dark", label: "Ayu Dark", labelZh: "Ayu Dark", labelEn: "Ayu Dark", swatch: "oklch(0.7968 0.1298 82.2)" },
  { id: "ayu-mirage", label: "Ayu Mirage", labelZh: "Ayu Mirage", labelEn: "Ayu Mirage", swatch: "oklch(0.8 0.1325 82.7)" },
  { id: "catppuccin-frappe", label: "Catppuccin Frappé", labelZh: "Catppuccin Frappé", labelEn: "Catppuccin Frappé", swatch: "oklch(0.742 0.1044 265.7)" },
  { id: "catppuccin-macchiato", label: "Catppuccin Macchiato", labelZh: "Catppuccin Macchiato", labelEn: "Catppuccin Macchiato", swatch: "oklch(0.7497 0.1101 263.8)" },
  { id: "catppuccin-mocha", label: "Catppuccin Mocha", labelZh: "Catppuccin Mocha", labelEn: "Catppuccin Mocha", swatch: "oklch(0.7871 0.1187 304.8)" },
  { id: "codex-dark", label: "Codex Dark", labelZh: "Codex Dark", labelEn: "Codex Dark", swatch: "oklch(0.682 0.1734 251.1)" },
  { id: "dracula", label: "Dracula", labelZh: "Dracula", labelEn: "Dracula", swatch: "oklch(0.7546 0.1831 346.8)" },
  { id: "dracula-soft", label: "Dracula Soft", labelZh: "Dracula Soft", labelEn: "Dracula Soft", swatch: "oklch(0.742 0.1485 301.9)" },
  { id: "everforest-dark", label: "Everforest Dark", labelZh: "Everforest Dark", labelEn: "Everforest Dark", swatch: "oklch(0.7732 0.0906 125.8)" },
  { id: "github-dark", label: "GitHub Dark", labelZh: "GitHub Dark", labelEn: "GitHub Dark", swatch: "oklch(0.64 0.2023 259.7)" },
  { id: "github-dark-dimmed", label: "GitHub Dark Dimmed", labelZh: "GitHub Dark Dimmed", labelEn: "GitHub Dark Dimmed", swatch: "oklch(0.6841 0.152 255.1)" },
  { id: "github-dark-high-contrast", label: "GitHub Dark High Contrast", labelZh: "GitHub Dark High Contrast", labelEn: "GitHub Dark High Contrast", swatch: "oklch(0.7625 0.1261 250.4)" },
  { id: "gruvbox-dark", label: "Gruvbox Dark", labelZh: "Gruvbox Dark", labelEn: "Gruvbox Dark", swatch: "oklch(0.645 0.0939 145.3)" },
  { id: "gruvbox-dark-hard", label: "Gruvbox Dark Hard", labelZh: "Gruvbox Dark Hard", labelEn: "Gruvbox Dark Hard", swatch: "oklch(0.6927 0.08 169.8)" },
  { id: "gruvbox-dark-soft", label: "Gruvbox Dark Soft", labelZh: "Gruvbox Dark Soft", labelEn: "Gruvbox Dark Soft", swatch: "oklch(0.7251 0.1429 77.7)" },
  { id: "houston", label: "Houston", labelZh: "Houston", labelEn: "Houston", swatch: "oklch(0.8 0.1496 171.8)" },
  { id: "kanagawa-dragon", label: "Kanagawa Dragon", labelZh: "Kanagawa Dragon", labelEn: "Kanagawa Dragon", swatch: "oklch(0.7035 0.08 228.4)" },
  { id: "kanagawa-wave", label: "Kanagawa Wave", labelZh: "Kanagawa Wave", labelEn: "Kanagawa Wave", swatch: "oklch(0.6937 0.0951 263.7)" },
  { id: "linear-dark", label: "Linear Dark", labelZh: "Linear Dark", labelEn: "Linear Dark", swatch: "oklch(0.6412 0.1588 276.5)" },
  { id: "lobster", label: "Lobster", labelZh: "Lobster", labelEn: "Lobster", swatch: "oklch(0.6909 0.1987 23.9)" },
  { id: "material", label: "Material", labelZh: "Material", labelEn: "Material", swatch: "oklch(0.7912 0.08 188.2)" },
  { id: "material-theme-ocean", label: "Material Ocean", labelZh: "Material Ocean", labelEn: "Material Ocean", swatch: "oklch(0.7441 0.1311 264.3)" },
  { id: "material-theme-palenight", label: "Material Palenight", labelZh: "Material Palenight", labelEn: "Material Palenight", swatch: "oklch(0.7427 0.1348 311.1)" },
  { id: "matrix", label: "Matrix", labelZh: "Matrix", labelEn: "Matrix", swatch: "oklch(0.8 0.2609 146)" },
  { id: "min-dark", label: "Min Dark", labelZh: "Min Dark", labelEn: "Min Dark", swatch: "oklch(0.7267 0.1367 299.1)" },
  { id: "monokai", label: "Monokai", labelZh: "Monokai", labelEn: "Monokai", swatch: "oklch(0.8 0.2044 127.3)" },
  { id: "night-owl", label: "Night Owl", labelZh: "Night Owl", labelEn: "Night Owl", swatch: "oklch(0.7341 0.1311 269.3)" },
  { id: "notion-dark", label: "Notion Dark", labelZh: "Notion Dark", labelEn: "Notion Dark", swatch: "oklch(0.64 0.1513 252.5)" },
  { id: "og", label: "OG", labelZh: "OG", labelEn: "OG", swatch: "oklch(0.64 0.1242 169.5)" },
  { id: "one-dark", label: "One Dark", labelZh: "One Dark", labelEn: "One Dark", swatch: "oklch(0.7304 0.1213 245.3)" },
  { id: "oscurange", label: "Oscurange", labelZh: "Oscurange", labelEn: "Oscurange", swatch: "oklch(0.8 0.095 56.1)" },
  { id: "plastic", label: "Plastic", labelZh: "Plastic", labelEn: "Plastic", swatch: "oklch(0.7204 0.1213 250.3)" },
  { id: "poimandres", label: "Poimandres", labelZh: "Poimandres", labelEn: "Poimandres", swatch: "oklch(0.8 0.1253 176.5)" },
  { id: "raycast-dark", label: "Raycast Dark", labelZh: "Raycast Dark", labelEn: "Raycast Dark", swatch: "oklch(0.7003 0.1907 23.4)" },
  { id: "rose-pine", label: "Rosé Pine", labelZh: "Rosé Pine", labelEn: "Rosé Pine", swatch: "oklch(0.8 0.08 21.1)" },
  { id: "rose-pine-moon", label: "Rosé Pine Moon", labelZh: "Rosé Pine Moon", labelEn: "Rosé Pine Moon", swatch: "oklch(0.7651 0.0967 21.9)" },
  { id: "sentry", label: "Sentry", labelZh: "Sentry", labelEn: "Sentry", swatch: "oklch(0.6515 0.197 287.3)" },
  { id: "slack-dark", label: "Slack Dark", labelZh: "Slack Dark", labelEn: "Slack Dark", swatch: "oklch(0.768 0.1305 223.2)" },
  { id: "synthwave-84", label: "Synthwave '84", labelZh: "Synthwave '84", labelEn: "Synthwave '84", swatch: "oklch(0.7691 0.1889 339.1)" },
  { id: "temple", label: "Temple", labelZh: "Temple", labelEn: "Temple", swatch: "oklch(0.8 0.2009 114)" },
  { id: "tokyo-night", label: "Tokyo Night", labelZh: "Tokyo Night", labelEn: "Tokyo Night", swatch: "oklch(0.719 0.1322 264.2)" },
  { id: "vercel-dark", label: "Vercel Dark", labelZh: "Vercel Dark", labelEn: "Vercel Dark", swatch: "oklch(0.64 0.188 259.8)" },
  { id: "vesper", label: "Vesper", labelZh: "Vesper", labelEn: "Vesper", swatch: "oklch(0.8 0.0877 60.7)" },
  { id: "vitesse-dark", label: "Vitesse Dark", labelZh: "Vitesse Dark", labelEn: "Vitesse Dark", swatch: "oklch(0.64 0.0854 164)" },
  { id: "vscode-plus-dark", label: "VS Code Plus Dark", labelZh: "VS Code Plus Dark", labelEn: "VS Code Plus Dark", swatch: "oklch(0.6657 0.1806 254.6)" },
  { id: "xcode-dark", label: "Xcode Dark", labelZh: "Xcode Dark", labelEn: "Xcode Dark", swatch: "oklch(0.64 0.1924 265.9)" },
] as const satisfies readonly { id: string; label: string; labelZh: string; labelEn: string; swatch: string }[];

export type LightPaletteId = (typeof LIGHT_THEME_CATALOG)[number]['id'];
export type DarkPaletteId = (typeof DARK_THEME_CATALOG)[number]['id'];
export type PaletteId = LightPaletteId | DarkPaletteId;

export interface ThemeCatalogEntry<T extends string = PaletteId> {
  id: T;
  label: string;
  swatch: string;
}

export const LIGHT_THEMES: readonly LightPaletteId[] = LIGHT_THEME_CATALOG.map((entry) => entry.id);
export const DARK_THEMES: readonly DarkPaletteId[] = DARK_THEME_CATALOG.map((entry) => entry.id);
export const ALL_PALETTES: readonly PaletteId[] = [...LIGHT_THEMES, ...DARK_THEMES];

const PALETTE_LABELS: Record<PaletteId, string> = Object.fromEntries(
  [...LIGHT_THEME_CATALOG, ...DARK_THEME_CATALOG].map((entry) => [entry.id, entry.label]),
) as Record<PaletteId, string>;

export const APPEARANCES: readonly Appearance[] = ['system', 'light', 'dark'];

export interface AppearancePreferences {
  appearance: Appearance;
  contrast: ContrastMode;
  lightTheme: LightPaletteId;
  darkTheme: DarkPaletteId;
  reduceMotion: boolean;
}

export const DEFAULT_APPEARANCE_PREFERENCES: AppearancePreferences = {
  appearance: 'system',
  contrast: 'default',
  lightTheme: 'paper',
  darkTheme: 'midnight',
  reduceMotion: false,
};

export function isAppearance(value: unknown): value is Appearance {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function isContrastMode(value: unknown): value is ContrastMode {
  return value === 'default' || value === 'high';
}

// Legacy persisted 'colorful' preference maps to 'high'.
export function normalizeContrastMode(value: unknown): ContrastMode {
  if (value === 'high' || value === 'colorful' || value === true) {
    return 'high';
  }
  return 'default';
}

export function isLightPalette(value: unknown): value is LightPaletteId {
  return typeof value === 'string' && (LIGHT_THEMES as readonly string[]).includes(value);
}

export function isDarkPalette(value: unknown): value is DarkPaletteId {
  return typeof value === 'string' && (DARK_THEMES as readonly string[]).includes(value);
}

export function isPaletteId(value: unknown): value is PaletteId {
  return isLightPalette(value) || isDarkPalette(value);
}

export function isThemeFamilyId(value: unknown): value is ThemeFamilyId {
  return typeof value === 'string' && THEME_FAMILIES.some((f) => f.id === value);
}

export function themeScheme(palette: PaletteId): ColorScheme {
  return isLightPalette(palette) ? 'light' : 'dark';
}

export function resolveScheme(appearance: Appearance, prefersDark: boolean): ColorScheme {
  if (appearance === 'system') return prefersDark ? 'dark' : 'light';
  return appearance;
}

export function resolvePalette(
  prefs: Pick<AppearancePreferences, 'appearance' | 'lightTheme' | 'darkTheme'>,
  prefersDark: boolean,
): PaletteId {
  return resolveScheme(prefs.appearance, prefersDark) === 'dark'
    ? prefs.darkTheme
    : prefs.lightTheme;
}

export function paletteLabel(palette: PaletteId, _locale?: 'zh' | 'en'): string {
  return PALETTE_LABELS[palette] ?? palette;
}

export const themeLabel = paletteLabel;

export function themeFamilyOf(palette: PaletteId): ThemeFamily | undefined {
  return THEME_FAMILIES.find((f) => f.light === palette || f.dark === palette);
}

export function themeFamilyById(id: ThemeFamilyId): ThemeFamily {
  return THEME_FAMILIES.find((f) => f.id === id) ?? THEME_FAMILIES[0];
}

export function themeFamilyLabel(id: ThemeFamilyId, _locale?: 'zh' | 'en'): string {
  return themeFamilyById(id).name;
}
