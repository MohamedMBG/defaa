import { useEffect, useState } from "react";

/**
 * Delays a fast-changing value (a search box) so a query runs once the user
 * pauses rather than on every keystroke. The party search is server-side, so
 * this is what keeps typing from issuing a request per character.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
