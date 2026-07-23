export class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

export function providerError(res, text) {
  return new ProviderError(`upstream ${res.status}: ${(text || '').slice(0, 200)}`, res.status);
}

export async function safeText(res) {
  try {
    return await res.text();
  } catch {
    return '';
  }
}
