# WhatsApp reminders and receipts

The app sends everything through Meta's **WhatsApp Cloud API**, never from the browser.
`api/send-whatsapp.ts` holds the access token and calls Graph API.

## What works right now

Without any Meta credentials the app stays honest and usable:

- the server answers `503 { code: "not_configured" }`;
- the app opens `https://wa.me/<phone>?text=...` with the message pre-filled;
- the reminder log stores the entry as **manual**, never as sent or delivered.

So staff can already send confirmations, reminders, "your chair is ready" buzzers and receipts
by tapping send in WhatsApp.

## Fully automatic sending (one-time setup)

1. Create a Meta app at <https://developers.facebook.com/apps> and add the **WhatsApp** product.
2. Add a business phone number. It must not be active in the normal WhatsApp app; use a second
   SIM (or migrate the number, which removes it from the phone app).
3. Create a **permanent** system-user token with `whatsapp_business_messaging` permission.
4. Copy the **Phone number ID** of that number.
5. Set these Vercel environment variables (Production and Preview), then redeploy:

   | Variable | Value |
   | --- | --- |
   | `WHATSAPP_ACCESS_TOKEN` | the permanent token |
   | `WHATSAPP_PHONE_NUMBER_ID` | the phone number ID |
   | `WHATSAPP_TEMPLATE_NAME` | optional but recommended, see below |
   | `WHATSAPP_TEMPLATE_LANG` | `en` or `ar` |
   | `WHATSAPP_DEFAULT_COUNTRY_CODE` | `213` |

6. For messages the client did not start (confirmations, reminders, receipts), Meta only allows
   **approved templates** outside the 24-hour service window. Create one template in Meta with
   body variables, e.g.

   ```
   Hi {{1}}, your appointment with {{2}} is confirmed for {{3}}. Reply STOP to opt out.
   ```

   and set `WHATSAPP_TEMPLATE_NAME` to its name. Without a template, first messages to a new
   client fail with error `131047`; the app shows the provider message in the reminder log.

Local Algerian numbers such as `0664603307` are normalised to `213664603307` before sending.

## Limits

- `WHATSAPP_HOURLY_LIMIT` (default 60) caps messages per user per rolling hour; the count uses
  `usage_logs` rows with `kind = 'whatsapp'`.
- Every message is checked against the caller's Supabase token and salon membership first.
- The token never reaches the browser: only `/api/send-whatsapp` reads it.
