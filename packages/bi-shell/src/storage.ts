export interface DomainStorage {
  readonly get: (key: string) => string | null;
  readonly set: (key: string, value: string) => void;
  readonly remove: (key: string) => void;
}

export function createDomainStorage(prefix: string): DomainStorage {
  const resolveKey = (key: string): string => `${prefix}:${key}`;
  return {
    get(key: string): string | null {
      if (typeof window === 'undefined' || !window.localStorage) {
        return null;
      }
      return window.localStorage.getItem(resolveKey(key));
    },
    set(key: string, value: string): void {
      if (typeof window === 'undefined' || !window.localStorage) {
        return;
      }
      window.localStorage.setItem(resolveKey(key), value);
    },
    remove(key: string): void {
      if (typeof window === 'undefined' || !window.localStorage) {
        return;
      }
      window.localStorage.removeItem(resolveKey(key));
    },
  };
}
