export function isDevLabEnabled(search = '', isViteDev = false): boolean {
  if (isViteDev) return true;
  const params = new URLSearchParams(search);
  return params.get('dev') === '1';
}

export function isRuntimeDevLabEnabled(): boolean {
  const search = typeof window !== 'undefined' ? window.location.search : '';
  return isDevLabEnabled(search, Boolean(import.meta.env.DEV));
}
