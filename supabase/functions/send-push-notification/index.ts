// ================================================================
// Supabase Edge Function: send-push-notification
// ================================================================
// Mantida em sincronia com /api/send-push para envios diretos via OneSignal REST API.
// ================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const APP_BASE_URL = 'https://www.pconassinantes.site';
const ONESIGNAL_APP_ID = Deno.env.get('ONESIGNAL_APP_ID') ?? '';
const ONESIGNAL_REST_KEY =
  Deno.env.get('ONESIGNAL_REST_API_KEY') ?? Deno.env.get('ONESIGNAL_REST_KEY') ?? '';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const categoryEmojis: Record<string, string> = {
  referrals: '🎁',
  payments: '💰',
  affiliates: '👥',
  general: '🔔',
};

const resolveTargetUrl = (category: string, type?: string): string => {
  if (type === 'test') return `${APP_BASE_URL}/notifications`;
  if (type && type.startsWith('subscription_')) return `${APP_BASE_URL}/subscriptions`;
  if (category === 'referrals') return `${APP_BASE_URL}/referrals`;
  if (category === 'payments') return `${APP_BASE_URL}/payments`;
  return `${APP_BASE_URL}/notifications`;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_KEY) {
      return new Response(
        JSON.stringify({ error: 'ONESIGNAL_APP_ID ou ONESIGNAL_REST_API_KEY ausente.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json();
    const record = body?.record;

    if (!record) {
      return new Response(
        JSON.stringify({ error: 'Payload inválido: campo "record" ausente.' }),
        { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const {
      title = 'P-CON CONSTRUNET',
      message = 'Nova notificação recebida.',
      category = 'general',
      type = 'general',
    } = record;

    const emoji = categoryEmojis[category] ?? '🔔';
    const targetUrl = resolveTargetUrl(category, type);
    const hasEmojiPrefix = /^\p{Extended_Pictographic}/u.test(String(title).trim());
    const headingText = hasEmojiPrefix ? String(title) : `${emoji} ${title}`;

    const basePayload = {
      app_id: ONESIGNAL_APP_ID,
      target_channel: 'push',
      headings: { en: headingText, pt: headingText },
      contents: { en: String(message), pt: String(message) },
      chrome_web_icon: `${APP_BASE_URL}/pwa-192x192.png`,
      chrome_web_badge: `${APP_BASE_URL}/pwa-192x192.png`,
      firefox_icon: `${APP_BASE_URL}/pwa-192x192.png`,
      web_url: targetUrl,
      data: {
        category,
        type,
        notification_id: record.id ?? null,
      },
      web_push_topic: `pcon-${record.id ?? Date.now()}`,
      priority: 10,
      ttl: 86400,
    };

    const callOneSignal = async (payload: Record<string, unknown>) => {
      const response = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: {
          Authorization: `Key ${ONESIGNAL_REST_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      return { response, result };
    };

    let { response, result } = await callOneSignal({
      ...basePayload,
      include_aliases: { external_id: ['admin-user'] },
    });

    if (!response.ok) {
      console.error('[send-push] OneSignal API error:', result);
      return new Response(
        JSON.stringify({ error: 'OneSignal API error', details: result }),
        { status: 502, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const errorsRaw = result?.errors;
    const errorsArr = Array.isArray(errorsRaw) ? errorsRaw : [];
    const hasInvalidAlias = Boolean(
      errorsRaw && typeof errorsRaw === 'object' && !Array.isArray(errorsRaw) && errorsRaw.invalid_aliases
    );
    const noRecipients =
      !result?.id ||
      hasInvalidAlias ||
      errorsArr.some((msg: unknown) => /not subscribed|no subscribed/i.test(String(msg)));

    if (noRecipients) {
      const fallback = await callOneSignal({
        ...basePayload,
        included_segments: ['Total Subscriptions'],
      });
      if (fallback.response.ok) {
        result = fallback.result;
      }
    }

    return new Response(
      JSON.stringify({ ok: true, onesignal: result }),
      { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[send-push] Erro interno:', err);
    return new Response(
      JSON.stringify({ error: 'Erro interno da função', message: String(err) }),
      { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }
});
