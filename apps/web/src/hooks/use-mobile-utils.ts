export const MOBILE_BREAKPOINT = 768;
export const TABLET_BREAKPOINT = 1024;

export function isMobileViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < MOBILE_BREAKPOINT;
}

export function isTabletViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < TABLET_BREAKPOINT && window.innerWidth >= MOBILE_BREAKPOINT;
}

export function isDesktopViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth >= TABLET_BREAKPOINT;
}

export function getViewportSize(): { width: number; height: number } {
  if (typeof window === "undefined") return { width: 0, height: 0 };
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

export function isTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  return (
    (typeof window !== "undefined" && "ontouchstart" in window) ||
    navigator.maxTouchPoints > 0 ||
    ("msMaxTouchPoints" in navigator &&
      (navigator as { msMaxTouchPoints: number }).msMaxTouchPoints > 0)
  );
}
