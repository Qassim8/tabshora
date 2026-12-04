/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "mock" (default) or "http". */
  readonly VITE_DATA_SOURCE?: "mock" | "http";
  /** Base URL of the Node.js API when VITE_DATA_SOURCE=http. */
  readonly VITE_API_URL?: string;
  /** 0..1 chance that a mock call fails with a network error. */
  readonly VITE_MOCK_FAIL_RATE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
