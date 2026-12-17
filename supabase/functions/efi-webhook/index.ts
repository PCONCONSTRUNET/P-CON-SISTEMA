import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { internalHeaders, serviceRoleKey } from "../_shared/security.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const getSupabaseAdmin = () => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = serviceRoleKey();
  return createClient(supabaseUrl, supabaseKey);
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = getSupabaseAdmin();

    let body: Record<string, any> = {};
    try {
      body = await req.json();
    } catch (_) {
      // corpo vazio ok
    }

    // A EFI Bank envia notificações de Pix no formato:
    // { pix: [ { txid, valor, horario, endToEndId, infoPagador, ... } ] }
    const pixList: any[] = Array.isArray(body.pix) ? body.pix : [];

    if (pixList.length === 0) {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // SEGURANÇA: o corpo do webhook NÃO é confiável — qualquer pessoa pode chamar esta URL.
    // Para cada txid recebido consultamos a cobrança na própria EFI (efi-pay check-status,
    // que usa OAuth + mTLS). Só a resposta da EFI decide se está paga; o check-status
    // também executa a baixa da assinatura / link / proposta.
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const txids = Array.from(
      new Set(pixList.map((p: any) => String(p?.txid || "").trim()).filter(Boolean)),
    ).slice(0, 20);

    for (const txid of txids) {
      const { data: paymentRecord } = await supabase
        .from("payments")
        .select("id, status")
        .eq("transaction_id", txid)
        .maybeSingle();

      if (!paymentRecord) {
        console.warn("[efi-webhook] Payment not found for txid:", txid);
        continue;
      }
      if (paymentRecord.status === "paid") continue;

      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/efi-pay?action=check-status`, {
          method: "POST",
          headers: await internalHeaders(),
          body: JSON.stringify({ _action: "check-status", paymentId: txid }),
        });
        const result = await res.json().catch(() => ({}));
        console.log("[efi-webhook] Verified with EFI:", txid, "→", result?.status || res.status);
      } catch (err) {
        console.error("[efi-webhook] Failed to verify txid with EFI:", txid, err);
      }
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("[efi-webhook] Error:", error.message);
    return new Response(
      JSON.stringify({ error: "Erro interno" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
