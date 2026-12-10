export function parseAppOrigin(value: string): string {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid application origin');
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username !== '' ||
    url.password !== '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    value !== url.origin
  ) {
    throw new Error('Invalid application origin');
  }

  return url.origin;
}

export function isAllowedOrigin(origin: string | undefined, allowedOrigin: string): boolean {
  if (!origin) {
    return false;
  }

  return origin === allowedOrigin;
}
