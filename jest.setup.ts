import { TextDecoder, TextEncoder } from 'node:util';

import { configure } from '@testing-library/dom';
import '@testing-library/jest-dom';

if (typeof globalThis.TextEncoder === 'undefined') {
  Object.defineProperty(globalThis, 'TextEncoder', {
    value: TextEncoder,
    configurable: true,
    writable: true,
  });
}

if (typeof globalThis.TextDecoder === 'undefined') {
  Object.defineProperty(globalThis, 'TextDecoder', {
    value: TextDecoder,
    configurable: true,
    writable: true,
  });
}

if (typeof window !== 'undefined') {
  configure({ asyncUtilTimeout: 3_000 });
}

if (typeof globalThis.Response === 'undefined') {
  class PolyfillResponse {
    readonly ok: boolean;
    readonly status: number;
    readonly headers: { get(name: string): string | null };
    private readonly bodyText: string;

    constructor(body: string, init?: { status?: number; headers?: Record<string, string> }) {
      this.status = init?.status ?? 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.bodyText = body;
      const headerEntries = Object.entries(init?.headers ?? {}).map(
        ([name, value]) => [name.toLowerCase(), value] as const
      );
      this.headers = {
        get: (name) =>
          headerEntries.find(([headerName]) => headerName === name.toLowerCase())?.[1] ?? null,
      };
    }

    async json(): Promise<unknown> {
      return JSON.parse(this.bodyText);
    }

    async text(): Promise<string> {
      return this.bodyText;
    }
  }

  Object.defineProperty(globalThis, 'Response', {
    value: PolyfillResponse,
    configurable: true,
    writable: true,
  });
}

if (typeof globalThis.fetch === 'undefined') {
  Object.defineProperty(globalThis, 'fetch', {
    value: () => Promise.reject(new Error('Unmocked fetch call in jsdom test')),
    configurable: true,
    writable: true,
  });
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  class PolyfillResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: PolyfillResizeObserver,
    configurable: true,
    writable: true,
  });
}

if (typeof HTMLElement !== 'undefined') {
  const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  const originalClientHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'clientHeight'
  );

  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      const measured = originalClientWidth?.get?.call(this) ?? 0;
      if (measured === 0 && this.classList?.contains('recharts-responsive-container')) {
        return 640;
      }
      return measured;
    },
  });

  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      const measured = originalClientHeight?.get?.call(this) ?? 0;
      if (measured === 0 && this.classList?.contains('recharts-responsive-container')) {
        return 224;
      }
      return measured;
    },
  });
}
