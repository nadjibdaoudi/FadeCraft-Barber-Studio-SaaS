// Put this file at: api/send-whatsapp.ts   (the "api" folder is at the ROOT of the repo,
// next to package.json — NOT inside "src").
//
// Sends one WhatsApp message through Meta's WhatsApp Cloud API. The access token stays on the
// server; the browser only sends the recipient, the message text and the template variables.
//
// Required environment variables on Vercel (Settings > Environment Variables):
//   WHATSAPP_ACCESS_TOKEN      permanent Meta system-user token (never prefix with VITE_)
//   WHATSAPP_PHONE_NUMBER_ID   the "Phone number ID" of the business number in Meta
//
// Optional:
//   WHATSAPP_TEMPLATE_NAME     approved template used for business-initiated messages
//                              (recommended: a reminder/confirmation template)
//   WHATSAPP_TEMPLATE_LANG     template language code (default: en)
//   WHATSAPP_DEFAULT_COUNTRY_CODE  country code added to local numbers (default: 213)
//   WHATSAPP_HOURLY_LIMIT      per-user messages per rolling hour (default: 60)
//   WHATSAPP_GRAPH_VERSION     Graph API version (default: v21.0)
//
// Without WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID the endpoint answers
// 503 { code: "not_configured" }. The app then opens WhatsApp with the message pre-filled so
// staff can still send it by hand, and the log says "manual" instead of pretending it was sent.

const AUTH_ERRORS: Record<string, { status: number; error: string }> = {
  no_token: { status: 401, error: 'No sign-in token was sent. Reload the page and sign in again.' },
  no_config: { status: 500, error: 'The server is missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.' },
  bad_token: { status: 401, error: 'Your sign-in session is invalid or expired. Sign out and sign in again.' },
  no_salon: { status: 403, error: 'Your account is not linked to a salon.' },
  unreachable: { status: 502, error: 'Could not verify your account with the database.' }
};

const HOURLY_LIMIT = Math.max(1, Number(process.env.WHATSAPP_HOURLY_LIMIT) || 60);
const DEFAULT_COUNTRY_CODE = String(process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '213').replace(/\D/g, '') || '213';

const supabaseConfig = () => ({
  url: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
  key: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
});

function normalizePhone(raw: unknown): string | null {
  let digits = String(raw ?? '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = DEFAULT_COUNTRY_CODE + digits.slice(1);
  else if (digits.length <= 9) digits = DEFAULT_COUNTRY_CODE + digits;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

// true = this is a signed-in user who belongs to a salon (the database rules decide).
async function checkMember(token: string): Promise<string> {
  const { url, key } = supabaseConfig();
  if (!url || !key) return 'no_config';
  if (!token) return 'no_token';
  try {
    const r = await fetch(`${url}/rest/v1/shop_members?select=role&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` }
    });
    if (r.status === 401 || r.status === 403) return 'bad_token';
    if (!r.ok) return 'unreachable';
    const rows = await r.json();
    return Array.isArray(rows) && rows.length > 0 ? 'ok' : 'no_salon';
  } catch {
    return 'unreachable';
  }
}

function userIdFromToken(token: string): string | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof json?.sub === 'string' && json.sub ? json.sub : null;
  } catch {
    return null;
  }
}

async function countRecentMessages(token: string, userId: string): Promise<number | null> {
  const { url, key } = supabaseConfig();
  if (!url || !key) return null;
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  try {
    const r = await fetch(
      `${url}/rest/v1/usage_logs?select=id&kind=eq.whatsapp&user_id=eq.${encodeURIComponent(userId)}&created_at=gte.${encodeURIComponent(since)}&limit=${HOURLY_LIMIT}`,
      { headers: { apikey: key, Authorization: `Bearer ${token}` } }
    );
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) ? rows.length : null;
  } catch {
    return null;
  }
}

async function recordMessage(token: string, userId: string): Promise<void> {
  const { url, key } = supabaseConfig();
  if (!url || !key) return;
  try {
    await fetch(`${url}/rest/v1/usage_logs`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ user_id: userId, kind: 'whatsapp' })
    });
  } catch {
    // The message already went out; a missing log row must not fail the request.
  }
}

type ProviderResult = { ok: true; id: string | null } | { ok: false; error: string; code?: string };

async function sendViaCloudApi(to: string, message: string, templateParams: string[]): Promise<ProviderResult> {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      code: 'not_configured',
      error: 'WhatsApp is not configured yet (missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID).'
    };
  }

  const version = process.env.WHATSAPP_GRAPH_VERSION || 'v21.0';
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG || 'en';

  const body: Record<string, unknown> = { messaging_product: 'whatsapp', to };

  if (templateName) {
    // Business-initiated messages must use an approved template outside the 24h service window.
    const params = (templateParams.length > 0 ? templateParams : [message]).map((text) => ({
      type: 'text',
      text: String(text).slice(0, 1024)
    }));
    body.type = 'template';
    body.template = {
      name: templateName,
      language: { code: templateLang },
      components: [{ type: 'body', parameters: params }]
    };
  } else {
    body.type = 'text';
    body.text = { preview_url: false, body: message.slice(0, 4096) };
  }

  let res: Response;
  try {
    res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
  } catch (err: any) {
    return { ok: false, error: `Could not reach WhatsApp: ${err?.message || err}` };
  }

  const payload: any = await res.json().catch(() => null);

  if (!res.ok) {
    const providerError = payload?.error;
    const code = providerError?.code;
    let text = typeof providerError?.message === 'string' ? providerError.message : `WhatsApp returned ${res.status}`;
    if (code === 131047) {
      text =
        'WhatsApp only allows free text within 24h of the client writing first. Set WHATSAPP_TEMPLATE_NAME to an approved reminder template to send at any time.';
    } else if (code === 131026 || code === 131051) {
      text = 'The number cannot receive WhatsApp messages (not on WhatsApp or invalid).';
    }
    return { ok: false, error: text, code: code ? String(code) : undefined };
  }

  const id = payload?.messages?.[0]?.id;
  return { ok: true, id: typeof id === 'string' ? id : null };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const member = await checkMember(token);
  if (member !== 'ok') {
    const failure = AUTH_ERRORS[member] || AUTH_ERRORS.unreachable;
    return res.status(failure.status).json({ error: failure.error });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const to = normalizePhone(body.to);
  if (!to) {
    return res.status(400).json({ error: 'The recipient phone number is missing or invalid.' });
  }

  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4096) : '';
  if (!message) {
    return res.status(400).json({ error: 'The message text is empty.' });
  }

  const templateParams = Array.isArray(body.templateParams)
    ? body.templateParams.filter((p: unknown) => typeof p === 'string').slice(0, 10)
    : [];

  const userId = userIdFromToken(token);
  if (userId) {
    const recent = await countRecentMessages(token, userId);
    if (recent !== null && recent >= HOURLY_LIMIT) {
      return res.status(429).json({
        error: `Hourly limit of ${HOURLY_LIMIT} WhatsApp messages reached. Please try again later.`
      });
    }
  }

  const result = await sendViaCloudApi(to, message, templateParams);

  if (!result.ok) {
    if (result.code === 'not_configured') {
      return res.status(503).json({ error: result.error, code: 'not_configured' });
    }
    return res.status(502).json({ error: result.error, code: result.code });
  }

  if (userId) await recordMessage(token, userId);
  return res.status(200).json({ ok: true, id: result.id });
}
