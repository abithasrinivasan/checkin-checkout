/**
 * Application Configuration for Checkout CampusPass
 */

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');

export const APP_CONFIG = {
  APP_NAME: 'CampusPass Checkout',
  APP_VERSION: '1.0.0',
  DEFAULT_GATE_ID: import.meta.env.VITE_DEFAULT_GATE_ID || 'gate-01',
  DEFAULT_GATE_NAME: import.meta.env.VITE_DEFAULT_GATE_NAME || 'North Main Gate',
  LAN_IP: import.meta.env.VITE_LAN_IP || '192.168.0.3',
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  VERIFY_VISITOR_TOKEN_URL:
    (import.meta.env.VITE_VERIFY_VISITOR_TOKEN_URL || '').trim() ||
    (supabaseUrl ? `${supabaseUrl}/functions/v1/verify-visitor-token` : ''),
};

