import { useI18n } from "@/lib/i18n";

/**
 * The approved DEFAA logo artwork supplied by the product owner. The navy
 * mark is used on light surfaces and the white mark on dark ones.
 */
export function DefaaMark({
  className = "h-9 w-9",
  variant = "auto",
}: {
  className?: string;
  /** Use white when the mark sits on a navy brand surface. */
  variant?: "auto" | "navy" | "white";
}) {
  const navyClassName = variant === "auto" ? "dark:hidden" : variant === "navy" ? "" : "hidden";
  const whiteClassName =
    variant === "auto" ? "hidden dark:block" : variant === "white" ? "" : "hidden";

  return (
    <span className={`relative block ${className}`} aria-hidden="true">
      <img
        src="/brand/defaa-logo-navy.png"
        alt=""
        className={`h-full w-full object-contain ${navyClassName}`}
      />
      <img
        src="/brand/defaa-logo-white.png"
        alt=""
        className={`h-full w-full object-contain ${whiteClassName}`}
      />
    </span>
  );
}

/**
 * Horizontal lockup: symbol + Arabic wordmark, with DEFAA as the quiet
 * second line. Arabic stays visually dominant (brand §2).
 */
export function DefaaLockup({
  className = "",
  markClassName = "h-10 w-10",
  tone = "light",
}: {
  className?: string;
  markClassName?: string;
  /** `light` sits on light surfaces, `navy` on the navy sidebar/brand panel. */
  tone?: "light" | "navy";
}) {
  const { t } = useI18n();
  const primary = tone === "navy" ? "text-navy-foreground" : "text-foreground";
  const secondary = tone === "navy" ? "text-navy-muted" : "text-muted-foreground";

  return (
    <div className={`flex items-center gap-3 ${className}`} dir="rtl">
      <DefaaMark className={`${markClassName} shrink-0 object-contain`} />
      <div className="min-w-0 leading-none">
        <div className={`text-display truncate text-xl font-semibold tracking-tight ${primary}`}>
          {t("app.brand")}
        </div>
        <div className={`text-wordmark-latin mt-1.5 truncate text-[10px] ${secondary}`}>
          {t("app.brand.latin")}
        </div>
      </div>
    </div>
  );
}
