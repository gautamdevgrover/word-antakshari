"use client";

import { useEffect } from "react";

export function PwaHelper() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore service worker registration errors
      });
    }
  }, []);

  return null;
}
