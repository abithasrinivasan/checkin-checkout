/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_VERIFY_VISITOR_TOKEN_URL?: string;
  readonly VITE_DEFAULT_GATE_ID?: string;
  readonly VITE_DEFAULT_GATE_NAME?: string;
  readonly VITE_LAN_IP?: string;
  readonly VITE_APP_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

