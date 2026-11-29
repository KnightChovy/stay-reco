"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

/**
 * MGR-05: the text of a list's own search box, seeded from `?search=` (the header search pushes it onto the page it
 * was typed on). A new header search replaces the box's text and calls `onHeaderSearch`, e.g. to go back to page 1.
 * The page reading it must sit inside `Suspense` (useSearchParams).
 */
export function useUrlSearch(onHeaderSearch?: (search: string) => void) {
  const param = useSearchParams().get("search") ?? "";
  const [search, setSearch] = useState(param);
  const [shownParam, setShownParam] = useState(param);
  if (shownParam !== param) {
    setShownParam(param);
    setSearch(param);
    onHeaderSearch?.(param);
  }
  return [search, setSearch] as const;
}
