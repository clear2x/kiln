// src/renderer/src/ipc.ts
import type { KilnApi } from '../../preload';

declare global {
  interface Window {
    kiln: KilnApi;
  }
}

export const api = window.kiln;
