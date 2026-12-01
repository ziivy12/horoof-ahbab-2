// Keep question keys canonical; use the requested forms only in visible labels.
export const displayLetter = (letter?: string): string =>
  letter === 'ا' ? 'أ' : letter === 'ه' ? 'هـ' : letter || '';

// Empty when the game server also serves the pages; set PUBLIC_API_ORIGIN at build time when it does not.
export const API_ORIGIN=String(import.meta.env.PUBLIC_API_ORIGIN||'').replace(/\/$/,'');
