import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const cache = new Map<string, ReturnType<typeof createClient<Database>>>();

/**
 * Cliente Supabase para páginas de link de pagamento.
 * Envia o token do link no header `x-link-token`, que o banco usa para
 * permitir que o pagador finalize APENAS o pagamento daquele link.
 */
export function linkScopedClient(linkToken: string) {
  const existing = cache.get(linkToken);
  if (existing) return existing;
  const client = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: `pcon-link-${linkToken}` },
    global: { headers: { 'x-link-token': linkToken } },
  });
  cache.set(linkToken, client);
  return client;
}
