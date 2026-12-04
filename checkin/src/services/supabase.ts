/**
 * CampusPass Supabase Client Configuration
 * Stage S1: Database & SDK Initialization
 * 
 * Target Backend: Supabase Auth, PostgreSQL, Storage, Edge Functions, RLS.
 * 
 * CRITICAL SECURITY INVARIANTS:
 * 1. ONLY public anonymous (anon) key is permitted here.
 * 2. NEVER import, expose, or reference the Supabase service-role key in frontend code.
 *    The service-role key completely bypasses PostgreSQL Row-Level Security (RLS).
 * 3. In the absence of valid production credentials, the application gracefully operates
 *    in Transparent Demo Mode using LocalStorage fallback without throwing unhandled exceptions.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';

const normalizeEnvValue = (val: string | undefined): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

// Read Vite environment variables
const rawSupabaseUrl = normalizeEnvValue(import.meta.env.VITE_SUPABASE_URL);
const rawSupabaseAnonKey = normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

// Hard security check: Verify service role key is not accidentally provided
if (
  typeof window !== 'undefined' && 
  Boolean((import.meta.env as Record<string, string | undefined>).VITE_SUPABASE_SERVICE_ROLE_KEY)
) {
  console.error(
    '[CampusPass Security Violation] VITE_SUPABASE_SERVICE_ROLE_KEY detected in frontend environment! ' +
    'The service-role key bypasses all Row-Level Security (RLS) policies. Remove it immediately from client files.'
  );
  throw new Error('FATAL SECURITY VIOLATION: Supabase service_role key must never be exposed to the client application.');
}

/**
 * Validates whether real, non-placeholder Supabase credentials are configured.
 */
export const isSupabaseConfigured: boolean = Boolean(
  rawSupabaseUrl &&
  rawSupabaseAnonKey &&
  rawSupabaseUrl.trim() !== '' &&
  rawSupabaseAnonKey.trim() !== '' &&
  rawSupabaseUrl !== 'https://your-project-id.supabase.co' &&
  rawSupabaseAnonKey !== 'your-supabase-anon-key-here' &&
  (rawSupabaseUrl.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(rawSupabaseUrl))
);

let clientInstance: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  try {
    clientInstance = createClient(rawSupabaseUrl, rawSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
      global: {
        headers: {
          'x-client-info': 'campuspass-web@1.0.0',
        },
      },
    });
    console.info('[CampusPass] Supabase production client initialized successfully.');
  } catch (error) {
    console.warn('[CampusPass] Failed to initialize Supabase client:', error);
    clientInstance = null;
  }
} else {
  console.info('[CampusPass] Supabase credentials not configured. Transparent Demo Mode active (LocalStorage fallback enabled).');
}

/**
 * Exported Supabase client singleton (or null when running in Demo Mode).
 */
export const supabase: SupabaseClient | null = clientInstance;

/**
 * Accessor function that returns the client if configured or throws a clear error if required in production context.
 */
export function getSupabase(): SupabaseClient {
  if (!clientInstance) {
    throw new Error(
      'Supabase client is not configured. Please supply valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY ' +
      'in .env.local, or verify that the application is operating in Demo Mode.'
    );
  }
  return clientInstance;
}

/**
 * Returns the configured Supabase public URL and anon/publishable key for Edge Function calls.
 * Never exposes service-role keys.
 */
export function getSupabasePublicConfig(): { url: string; anonKey: string } {
  return {
    url: rawSupabaseUrl.replace(/\/+$/, ''),
    anonKey: rawSupabaseAnonKey,
  };
}

