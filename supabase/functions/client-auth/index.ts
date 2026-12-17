// Função legada DESATIVADA por segurança.
// O portal do cliente usa apenas `client-auth-new`.
// Esta versão antiga aceitava ações sem autenticação e não deve mais ser usada.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

serve(() =>
  new Response(JSON.stringify({ error: "Esta função foi desativada. Use client-auth-new." }), {
    status: 410,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  })
);
