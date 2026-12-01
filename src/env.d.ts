/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
declare const __PACK_ID__: 'kanto' | 'placeholder';
interface ImportMetaEnv {
  readonly VITE_PACK?: 'kanto' | 'placeholder';
  readonly VITE_API_BASE?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}
