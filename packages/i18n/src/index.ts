export const supportedLocales = ["fr", "ar"] as const;
export type SupportedLocale = (typeof supportedLocales)[number];

export const defaultLocale: SupportedLocale = "fr";
export const defaultTimezone = "Africa/Casablanca";
export const defaultCurrency = "MAD";

export function directionForLocale(locale: SupportedLocale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}
