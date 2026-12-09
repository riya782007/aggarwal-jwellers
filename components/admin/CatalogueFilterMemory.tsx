"use client";
import { useEffect } from "react";
import { CATALOGUE_FILTER_COOKIE } from "@/lib/catalogueFilters";

/** Saves the current Catalogue filters (or forgets them after "Clear") in a cookie the page reads
 *  server-side when it is opened without filters. 30-day cookie, this device only. */
export function CatalogueFilterMemory({ filters, cleared }: { filters: string; cleared: boolean }) {
  useEffect(() => {
    try {
      if (cleared || !filters) {
        document.cookie = `${CATALOGUE_FILTER_COOKIE}=; path=/admin; max-age=0; samesite=lax`;
        if (cleared) window.history.replaceState(null, "", "/admin/catalogue");
      } else {
        document.cookie = `${CATALOGUE_FILTER_COOKIE}=${encodeURIComponent(filters)}; path=/admin; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
      }
    } catch { /* cookies blocked — page still works, just without memory */ }
  }, [filters, cleared]);
  return null;
}
