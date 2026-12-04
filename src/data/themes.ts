export type AppThemeId = "oled" | "dark" | "sepia" | "light";

export interface AppThemeInfo {
  id: AppThemeId;
  titleArabic: string;
  descriptionArabic: string;
  titleEnglish: string;
  descriptionEnglish: string;
}

export const APP_THEMES: AppThemeInfo[] = [
  {
    id: "oled",
    titleArabic: "أوليد (أسود عميق)",
    descriptionArabic: "شاشة سوداء نقية 100% موفرة للطاقة",
    titleEnglish: "OLED Black",
    descriptionEnglish: "Pure 100% black, battery saving",
  },
  {
    id: "dark",
    titleArabic: "داكن (رمادي كحلي)",
    descriptionArabic: "خلفية داكنة هادئة غير معتمة بالكامل",
    titleEnglish: "Dark Slate",
    descriptionEnglish: "Calm dark navy background",
  },
  {
    id: "sepia",
    titleArabic: "أصفر (راحة العين)",
    descriptionArabic: "ورق مصحف دافئ يقلل إجهاد العين",
    titleEnglish: "Warm Sepia",
    descriptionEnglish: "Warm paper, reduces eye strain",
  },
  {
    id: "light",
    titleArabic: "أبيض (نهاري)",
    descriptionArabic: "خلفية بيضاء نقية مع خطوط واضحة",
    titleEnglish: "Daylight White",
    descriptionEnglish: "Crisp white with dark ink",
  },
];

export interface ThemeColors {
  isDark: boolean;
  background: string;
  cardSurface: string;
  cardBorder: string;
  textPrimary: string;
  textSubtle: string;
  accentEmerald: string;
  accentGold: string;
  pillBackground: string;
  pillBorder: string;
}

export function getThemeColors(theme: AppThemeId): ThemeColors {
  switch (theme) {
    case "oled":
      return {
        isDark: true,
        background: "#000000",
        cardSurface: "#0B0B0E",
        cardBorder: "#1F1F26",
        textPrimary: "#FFFFFF",
        textSubtle: "#A1A1AA",
        accentEmerald: "#10B981",
        accentGold: "#D9A441",
        pillBackground: "#141419",
        pillBorder: "#272732",
      };
    case "dark":
      return {
        isDark: true,
        background: "#15161E",
        cardSurface: "#1E212D",
        cardBorder: "#2E3245",
        textPrimary: "#F3F4F6",
        textSubtle: "#9CA3AF",
        accentEmerald: "#10B981",
        accentGold: "#E5B558",
        pillBackground: "#272B3B",
        pillBorder: "#383D53",
      };
    case "sepia":
      return {
        isDark: false,
        background: "#FBF1D8",
        cardSurface: "#F3E7C8",
        cardBorder: "#DFCFAF",
        textPrimary: "#241B12",
        textSubtle: "#786956",
        accentEmerald: "#0F766E",
        accentGold: "#9E680E",
        pillBackground: "#E9DAC0",
        pillBorder: "#D4C19C",
      };
    case "light":
      return {
        isDark: false,
        background: "#F8FAFC",
        cardSurface: "#FFFFFF",
        cardBorder: "#E2E8F0",
        textPrimary: "#0F172A",
        textSubtle: "#64748B",
        accentEmerald: "#059669",
        accentGold: "#B45309",
        pillBackground: "#F1F5F9",
        pillBorder: "#CBD5E1",
      };
  }
}

export const TAJWEED_DARK_COLORS: readonly string[] = [
  "#FFFFFF", // 0: White (Normal Quran letters)
  "#9D9999", // 1: Grey (Silent letters / Hamzat Wasl)
  "#999999", // 2: Grey (Idgham / Silent)
  "#E30000", // 3: Red (Madd Necessary / Lazim)
  "#FF8E3B", // 4: Orange (Madd Obligatory / Wajib)
  "#FFC1E0", // 5: Pink (Madd Permissible / Jaiz)
  "#26B55D", // 6: Green (Ghunnah / Ikhfaa)
  "#3C84D5", // 7: Blue (Qalqalah)
  "#00DEFF", // 8: Cyan (Iqlab / Tafkheem)
  "#FF5E8E", // 9: Rose (Madd Normal)
  "#009B68", // 10: Emerald (Ayah ornament outer ring / Surah header frame)
  "#AA8A1C", // 11: Gold (Ayah ornament accents / Surah header frame)
  "#2E544F", // 12: Dark Teal (Ayah ornament inner fill)
  "#FFFFFF", // 13: White (Ayah ornament digits / Surah header calligraphy)
  "#FBFFFF", // 14: Pure White
  "#919999", // 15: Grey
  "#CC9E00", // 16: Gold Accent (Surah header)
  "#00B000", // 17: Green Accent
  "#080808", // 18: Deep Dark fill
  "#18322E", // 19: Deep Emerald fill (Surah header background)
];

export const TAJWEED_LIGHT_COLORS: readonly string[] = [
  "#18181B", // 0: Dark Charcoal (Normal Quran letters)
  "#8E8E93", // 1: Grey (Silent letters / Hamzat Wasl)
  "#8E8E93", // 2: Grey (Idgham / Silent)
  "#D60000", // 3: Deep Red (Madd Necessary / Lazim)
  "#E66E00", // 4: Deep Orange (Madd Obligatory / Wajib)
  "#C2185B", // 5: Rose Pink (Madd Permissible / Jaiz)
  "#15803D", // 6: Forest Green (Ghunnah / Ikhfaa)
  "#1D4ED8", // 7: Deep Blue (Qalqalah)
  "#0284C7", // 8: Deep Cyan (Iqlab / Tafkheem)
  "#BE185D", // 9: Deep Rose (Madd Normal)
  "#047857", // 10: Emerald (Ayah ornament outer ring)
  "#B45309", // 11: Gold (Ayah ornament accents)
  "#1E3A34", // 12: Dark Teal (Ayah ornament inner fill)
  "#FFFFFF", // 13: White (Ayah ornament digits inside dark circle)
  "#FFFFFF", // 14: White
  "#8E8E93", // 15: Grey
  "#B45309", // 16: Gold Accent
  "#15803D", // 17: Green Accent
  "#18181B", // 18: Dark fill
  "#132A24", // 19: Deep Emerald fill
];

export function getTajweedColor(colorId: number, isDark = true): string {
  const palette = isDark ? TAJWEED_DARK_COLORS : TAJWEED_LIGHT_COLORS;
  if (colorId >= 0 && colorId < palette.length) {
    return palette[colorId];
  }
  return isDark ? "#FFFFFF" : "#18181B";
}

export function getNormalTextColor(isDark = true): string {
  return isDark ? "#FFFFFF" : "#18181B";
}

export const TAJWEED_RULE_COLORS = [
  "#E30000",
  "#FF8E3B",
  "#FF5E8E",
  "#26B55D",
  "#3C84D5",
  "#00DEFF",
  "#9D9999",
];
