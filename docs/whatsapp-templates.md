# WhatsApp automation — setup & templates

WhatsApp only lets a business start a conversation with a **pre-approved template**. Everything BhojSetu sends
(signup OTP, welcome, follow-ups, demo confirmation) is therefore a template message. Until the credentials below
are set, all of it is dormant: signup still works (email code only; the phone is saved but marked *unverified*),
and the follow-up cron skips WhatsApp.

## 1. Credentials (WhatsApp Business Cloud API, Meta)

Set on the host (Hostinger env vars), then redeploy:

| Variable | Value |
|---|---|
| `WHATSAPP_PHONE_NUMBER_ID` | Phone-number ID of the sender number (Meta Business Manager → WhatsApp → API setup) |
| `WHATSAPP_ACCESS_TOKEN` | A **permanent** system-user token (the temporary 24 h token will stop working) |
| `WHATSAPP_TEMPLATE_LANG` | Optional, default `en` — must match the language you submit the templates in |
| `WHATSAPP_*_TEMPLATE` | Optional name overrides (see table) if Meta forces you to rename a rejected template |

The sender number cannot be the same number that is logged into the normal WhatsApp / WhatsApp Business app unless
you migrate it to the API. Use a fresh number or migrate `+91 97178 21824`.

## 2. Templates to create (names are the defaults)

All follow-up templates take the same three variables: `{{1}}` restaurant name, `{{2}}` demo-booking link,
`{{3}}` stop-messages link. Keep the body text close to this wording — Meta approves plain, specific text faster.

| Name (env override) | Category | Body |
|---|---|---|
| `bhojsetu_signup_otp` (`WHATSAPP_OTP_TEMPLATE`) | **Authentication** | Standard auth template: `{{1}} is your verification code.` + *Copy code* button (URL button, 1 variable). Set code-expiry 10 minutes. |
| `bhojsetu_welcome_demo` (`WHATSAPP_WELCOME_TEMPLATE`) | Marketing | Welcome to BhojSetu, {{1}}! 🎉 Your 7-day free trial has started. Want a quick 15-minute walkthrough so you start taking orders today? Book a free demo: {{2}}  — Stop messages: {{3}} |
| `bhojsetu_setup_menu` (`WHATSAPP_SETUP_MENU_TEMPLATE`) | Marketing | Hi! {{1}} isn't set up on BhojSetu yet. Photograph your paper menu and we'll read it for you — takes about 10 minutes. Stuck? Book a free 15-minute demo: {{2}}  — Stop messages: {{3}} |
| `bhojsetu_first_orders` (`WHATSAPP_FIRST_ORDERS_TEMPLATE`) | Marketing | Ready for your first online order at {{1}}? Share your ordering link and QR on your tables. Want us to walk you through it? Book a free demo: {{2}}  — Stop messages: {{3}} |
| `bhojsetu_two_days_left` (`WHATSAPP_TWO_DAYS_LEFT_TEMPLATE`) | Marketing | {{1}}: your BhojSetu free trial ends in 2 days. Book a free demo to see what you can still set up: {{2}}  — Stop messages: {{3}} |
| `bhojsetu_trial_ended` (`WHATSAPP_TRIAL_ENDED_TEMPLATE`) | Marketing | {{1}}: your BhojSetu free trial has ended. Pick a plan to keep your ordering page live, or book a quick call and we'll help: {{2}}  — Stop messages: {{3}} |
| `bhojsetu_welcome_offer` (`WHATSAPP_WELCOME_OFFER_TEMPLATE`) | Marketing | {{1}}: get ₹100 off your first BhojSetu plan with code WELCOME100. Questions? Book a free call: {{2}}  — Stop messages: {{3}} |
| `bhojsetu_demo_confirmed` (`WHATSAPP_DEMO_CONFIRMED_TEMPLATE`) | Utility | Hi {{1}}, your BhojSetu demo request for {{2}} (IST) is received. Our team will message you to confirm. |

Notes
- The `{{2}}`/`{{3}}` links are long signed URLs; give Meta a realistic sample (e.g. `https://bhojsetu.in/book-demo?t=abc123`).
- Marketing templates are billed per conversation by Meta (a few rupees each in India); authentication and utility are cheaper.
- Every marketing message goes only to owners who **ticked the WhatsApp box at signup AND confirmed the number with a code**, and each one carries a stop link. Paying, the stop link, or *Stop* in Super Admin → Follow-ups ends the sequence.

## 3. When messages go out

- **At signup (verified + opted in):** `bhojsetu_welcome_demo`.
- **Daily cron** (`/api/cron/trial-followups`, same job as the email sequence; keep the 04:30 UTC ≈ 10:00 IST schedule):
  day 1 setup nudge · day 3 first-order nudge · 2 days before trial end · trial end · 3 days after trial end (WELCOME100).
  Day 1/3 messages are skipped if the menu is already set up / a demo is already booked.
- `GET /api/cron/trial-followups?dry=1` (with the cron `Authorization: Bearer` header) lists who *would* be messaged under `whatsapp.details`.

## 4. Existing restaurants

Restaurants that signed up before this change have no phone number and no consent on file, so they are not messaged on WhatsApp.
