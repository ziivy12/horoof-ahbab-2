// Keep question keys canonical; use the requested forms only in visible labels.
export const displayLetter = (letter?: string): string =>
  letter === 'ا' ? 'أ' : letter === 'ه' ? 'هـ' : letter || '';
