/** Resolve a runtime asset path relative to the current document, not the host root. */
export const assetUrl = (p: string): string =>
  new URL(p.replace(/^\/+/, ''), document.baseURI).href
