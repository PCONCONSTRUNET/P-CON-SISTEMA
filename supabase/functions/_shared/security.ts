// Funções de segurança compartilhadas pelas Edge Functions.
//
// Três tipos de chamador são aceitos nas funções protegidas:
//  1. Admin logado no painel (JWT do Supabase Auth + registro em public.admin_users)
//  2. Chamadas internas (cron do banco, Vercel, outras Edge Functions) que enviam
//     o header `x-internal-secret` igual ao segredo INTERNAL_FUNCTION_SECRET
//  3. A própria service_role key (ex.: scripts administrativos)
//
// Qualquer outro chamador recebe 401.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const ALLOWED_ORIGINS = [
  "https://www.pconassinantes.site",
  "https://pconassinantes.site",
];

/**
 * Chave de servidor do Supabase.
 * Prefere a nova "secret key" (sb_secret_..., em SUPABASE_SECRET_KEYS) e só usa a
 * service_role legada como reserva. Assim dá para DESATIVAR as chaves legadas
 * no painel (necessário porque a service_role antiga vazou) sem quebrar nada.
 */
export function serviceRoleKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const key = parsed?.default || Object.values(parsed || {})[0];
      if (typeof key === "string" && key) return key;
    } catch {
      if (raw.startsWith("sb_secret_")) return raw;
    }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

export function getAdminSupabase() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    serviceRoleKey(),
    { auth: { persistSession: false } },
  );
}

/** Comparação em tempo constante para segredos. */
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function bearerToken(req: Request): string {
  const header = req.headers.get("authorization") || "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

// Segredo interno: vem da variável INTERNAL_FUNCTION_SECRET ou, se ela não
// existir, do Vault do banco (RPC get_internal_function_secret, só service_role).
let cachedInternalSecret: string | null = null;
export async function getInternalSecret(): Promise<string> {
  const fromEnv = Deno.env.get("INTERNAL_FUNCTION_SECRET") || "";
  if (fromEnv) return fromEnv;
  if (cachedInternalSecret !== null) return cachedInternalSecret;
  try {
    const { data, error } = await getAdminSupabase().rpc("get_internal_function_secret");
    if (error) throw error;
    cachedInternalSecret = typeof data === "string" ? data : "";
  } catch (err) {
    console.error("[security] Não foi possível ler INTERNAL_FUNCTION_SECRET do Vault:", err);
    return "";
  }
  return cachedInternalSecret;
}

/** true se a chamada veio de um processo interno confiável. */
export async function isInternalRequest(req: Request): Promise<boolean> {
  const provided = req.headers.get("x-internal-secret") || "";
  if (provided) {
    const expected = await getInternalSecret();
    if (expected && safeEqual(provided, expected)) return true;
  }

  const token = bearerToken(req);
  const candidates = [serviceRoleKey(), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""].filter(Boolean);
  return candidates.some((k) => safeEqual(token, k));
}

/** true se o JWT da requisição pertence a um usuário da tabela admin_users. */
export async function isAdminRequest(req: Request): Promise<boolean> {
  const token = bearerToken(req);
  if (!token) return false;

  const supabase = getAdminSupabase();
  const { data: userData, error } = await supabase.auth.getUser(token);
  if (error || !userData?.user) return false;

  const { data: adminRow } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  return !!adminRow;
}

/** Retorna uma Response 401 se o chamador não for admin nem interno; senão null. */
export async function requireAdminOrInternal(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (await isInternalRequest(req)) return null;
  if (await isAdminRequest(req)) return null;
  return new Response(JSON.stringify({ error: "Não autorizado" }), {
    status: 401,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Headers internos para uma Edge Function chamar outra. */
export async function internalHeaders(): Promise<Record<string, string>> {
  return {
    "Content-Type": "application/json",
    "x-internal-secret": await getInternalSecret(),
    "apikey": serviceRoleKey(),
  };
}

/** CORS restrito ao domínio do sistema (com fallback para localhost em dev). */
export function corsFor(req: Request, extraHeaders = ""): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const allowed = ALLOWED_ORIGINS.includes(origin) || isLocal ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Vary": "Origin",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-internal-secret" + (extraHeaders ? `, ${extraHeaders}` : ""),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
}

/**
 * Rate limit simples por chave (IP + ação) usando a tabela security_rate_limits.
 * Retorna true se a requisição deve ser bloqueada.
 */
export async function isRateLimited(
  supabase: ReturnType<typeof getAdminSupabase>,
  key: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("security_hit_rate_limit", {
    p_key: key,
    p_max: maxAttempts,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("[rate-limit] erro (liberando):", error.message);
    return false;
  }
  return data === true;
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}
