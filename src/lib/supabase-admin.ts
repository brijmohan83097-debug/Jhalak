import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = String(
  process.env['NEXT_PUBLIC_SUPABASE_URL'] ||
    process.env['SUPABASE_URL'] ||
    'https://giknffyesvkxszcktwsh.supabase.co'
).trim();

const serviceRoleKey = String(process.env['SUPABASE_SERVICE_ROLE_KEY'] || '').trim();

export const isSupabaseAdminConfigured = Boolean(supabaseUrl && serviceRoleKey);

export const supabaseAdmin: SupabaseClient | null = isSupabaseAdminConfigured
  ? createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;

export { supabaseUrl as SUPABASE_ADMIN_URL };
