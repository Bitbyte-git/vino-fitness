import { lazy } from 'react';
import { safeSessionStorage } from './safeStorage';

/**
 * Resilient lazy loader for Vite / React code-split chunks.
 * Automatically recovers from "Failed to fetch dynamically imported module"
 * errors caused by new deployments or purged chunk hashes on production CDNs (Vercel).
 */
export function lazyRetry(componentImport, key = '') {
  return lazy(async () => {
    const sessionKey = `retry_chunk_${key || 'general'}`;
    try {
      const component = await componentImport();
      // Clear reload guard on successful load
      safeSessionStorage.removeItem(sessionKey);
      return component;
    } catch (error) {
      const isDynamicImportError =
        error?.message?.includes('Failed to fetch dynamically imported module') ||
        error?.message?.includes('error loading dynamically imported module') ||
        error?.message?.includes('does not provide an export named') ||
        error?.message?.includes('Loading chunk') ||
        error?.message?.includes('Unexpected token') ||
        error?.name === 'ChunkLoadError';

      if (isDynamicImportError) {
        const lastReload = safeSessionStorage.getItem(sessionKey);
        const now = Date.now();

        // If not reloaded within the last 15 seconds, reload the page to fetch the fresh bundle
        if (!lastReload || now - parseInt(lastReload, 10) > 15000) {
          safeSessionStorage.setItem(sessionKey, String(now));
          window.location.reload();
          return new Promise(() => {}); // Keep Suspense active until reload completes
        }
      }

      // If persistent, bubble error to ErrorBoundary
      throw error;
    }
  });
}
