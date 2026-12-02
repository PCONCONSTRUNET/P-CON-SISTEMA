import crypto from 'crypto';

const APP_BASE_URL = 'https://www.pconassinantes.site';
const ONESIGNAL_API_URL = 'https://api.onesignal.com/notifications';

const categoryEmojis = {
  referrals: '🎁',
  payments: '💰',
  affiliates: '👥',
  general: '🔔',
};

function resolveTargetUrl(category, type) {
  if (type === 'test') return `${APP_BASE_URL}/notifications`;
  if (typeof type === 'string' && type.startsWith('subscription_')) {
    return `${APP_BASE_URL}/subscriptions`;
  }
  if (category === 'referrals') return `${APP_BASE_URL}/referrals`;
  if (category === 'payments') return `${APP_BASE_URL}/payments`;
  return `${APP_BASE_URL}/notifications`;
}

function safeEqual(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function callOneSignal(restKey, payload) {
  const response = await fetch(ONESIGNAL_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Key ${restKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const text = await response.text();
  let parsed = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  return { ok: response.ok, status: response.status, data: parsed };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-push-secret');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const webhookSecret = process.env.PUSH_WEBHOOK_SECRET || '';
  const providedSecret = req.headers['x-push-secret'] || '';
  if (!webhookSecret || !safeEqual(providedSecret, webhookSecret)) {
    return res.status(401).json({ error: 'Unauthorized push webhook call' });
  }

  const appId = process.env.ONESIGNAL_APP_ID || '';
  const restKey = process.env.ONESIGNAL_REST_API_KEY || process.env.ONESIGNAL_REST_KEY || '';
  if (!appId || !restKey) {
    return res.status(500).json({ error: 'OneSignal credentials not configured on server' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const record = body?.record || (body?.title ? body : null);

    if (!record) {
      return res.status(400).json({ error: 'Payload inválido: campo "record" ausente.' });
    }

    const title = String(record.title || 'P-CON CONSTRUNET');
    const message = String(record.message || 'Nova notificação recebida.');
    const category = String(record.category || 'general');
    const type = String(record.type || 'general');
    const emoji = categoryEmojis[category] || '🔔';
    const targetUrl = resolveTargetUrl(category, type);
    const hasEmojiPrefix = /^\p{Extended_Pictographic}/u.test(title.trim());
    const headingText = hasEmojiPrefix ? title : `${emoji} ${title}`;

    const basePayload = {
      app_id: appId,
      target_channel: 'push',
      name: `pcon_${type}_${record.id || Date.now()}`,
      headings: { en: headingText, pt: headingText },
      contents: { en: message, pt: message },
      chrome_web_icon: `${APP_BASE_URL}/pwa-192x192.png`,
      chrome_web_badge: `${APP_BASE_URL}/pwa-192x192.png`,
      firefox_icon: `${APP_BASE_URL}/pwa-192x192.png`,
      web_url: targetUrl,
      data: {
        category,
        type,
        notification_id: record.id ?? null,
        metadata: record.metadata ?? null,
      },
      web_push_topic: type === 'test' ? `pcon-test-${Date.now()}` : `pcon-${record.id || Date.now()}`,
      priority: 10,
      ttl: 86400,
    };

    const subscriptionIds = Array.isArray(body?.subscriptionIds)
      ? body.subscriptionIds.filter((s) => typeof s === 'string' && s.trim().length > 0)
      : [];

    // 1. Tenta enviar para o alias 'admin-user' (ou IDs explícitos de teste)
    const primaryPayload =
      subscriptionIds.length > 0
        ? { ...basePayload, include_subscription_ids: subscriptionIds }
        : { ...basePayload, include_aliases: { external_id: ['admin-user'] } };

    let attempt = await callOneSignal(restKey, primaryPayload);
    if (!attempt.ok) {
      console.error('[send-push] OneSignal API error:', attempt.status, attempt.data);
      return res.status(502).json({
        error: 'OneSignal API error',
        status: attempt.status,
        details: attempt.data,
      });
    }

    // 2. Fallback de resiliência caso 'admin-user' ainda não tenha alias sincronizado no OneSignal
    const errorsRaw = attempt.data?.errors;
    const errorsArr = Array.isArray(errorsRaw) ? errorsRaw : [];
    const hasInvalidAlias = Boolean(
      errorsRaw && typeof errorsRaw === 'object' && !Array.isArray(errorsRaw) && errorsRaw.invalid_aliases
    );
    const noRecipients =
      !attempt.data?.id ||
      hasInvalidAlias ||
      errorsArr.some((msg) => /not subscribed|no subscribed/i.test(String(msg)));

    let usedFallbackSegment = false;
    if (noRecipients) {
      const fallbackAttempt = await callOneSignal(restKey, {
        ...basePayload,
        included_segments: ['Total Subscriptions'],
      });
      if (fallbackAttempt.ok) {
        attempt = fallbackAttempt;
        usedFallbackSegment = true;
      }
    }

    console.log('[send-push] OneSignal result:', {
      id: attempt.data?.id,
      recipients: attempt.data?.recipients,
      errors: attempt.data?.errors,
      usedFallbackSegment,
    });

    return res.status(200).json({
      ok: true,
      usedFallbackSegment,
      onesignal: attempt.data,
    });
  } catch (err) {
    console.error('[send-push] Erro interno:', err);
    return res.status(500).json({
      error: 'Erro interno ao enviar push',
      message: err?.message || String(err),
    });
  }
}
