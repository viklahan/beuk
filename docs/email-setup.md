# Setting up email for beuk.studio

For V. Beuk works without email today: nothing is sent, nothing is ever
reported as sent, and every page that would mention a message says
"email isn't set up on this server". Email switches on when two settings
are filled in, `SMTP_URL` and `MAIL_FROM`, and the app is restarted. No
code change is needed.

This page covers: choosing a provider, the two settings, the DNS records
for beuk.studio, a mailbox for replies and support, how to test, and a
list of every email Beuk can send.

Provider facts below were checked on **26 October 2026** on each
provider's own pages (linked). Prices and limits change; check the page
before you sign up.

## 1. Choosing a transactional email provider

Beuk sends a small number of account emails (a welcome with a
confirmation link, password resets, change-of-address links). Any
provider with SMTP works. Four that fit:

| Provider | Free | Cheapest paid | SMTP | Notes | Source |
|---|---|---|---|---|---|
| Postmark | 100 emails a month, no overage | Basic: $15.00 a month, from 10,000 emails a month; extra emails $1.80 per 1,000 | `smtp.postmarkapp.com`, ports 25, 2525 or 587 with STARTTLS | Transactional mail only on the default "outbound" stream; known for delivery of account email | [pricing](https://postmarkapp.com/pricing), [SMTP](https://postmarkapp.com/developer/user-guide/send-email-with-smtp) |
| Resend | 3,000 emails a month, at most 100 a day, 3 domains | Pro: $20 a month for 50,000 emails | `smtp.resend.com`; 465 or 2465 implicit TLS, 25, 587 or 2587 STARTTLS; user `resend`, password = API key | Recommends sending from a subdomain | [pricing](https://resend.com/pricing), [SMTP](https://resend.com/docs/send-with-smtp) |
| Amazon SES | New AWS customers get up to $200 of Free Tier credits (6-month free plan; credits used within 12 months) | $0.10 per 1,000 emails, pay as you go | `email-smtp.<region>.amazonaws.com`; 25, 587 or 2587 STARTTLS, 465 or 2465 TLS | New accounts start in a **sandbox**: only verified recipients, 200 messages a day, 1 a second, until production access is granted (AWS answers within 96 hours) | [pricing](https://aws.amazon.com/ses/pricing/), [SMTP](https://docs.aws.amazon.com/ses/latest/dg/smtp-connect.html), [sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) |

I could not read Brevo's pricing page when checking, so it is not in the
table; if you want a fourth option, check it yourself.

A plain suggestion, not a fact about the providers: at launch volumes
the free tiers of Postmark or Resend cover Beuk's account email, and
Postmark's paid plan is the simpler upgrade if delivery matters more
than price. SES is the cheapest at volume but needs the sandbox review
and more DNS work.

**Hetzner blocks outgoing ports 25 and 465 on all cloud servers by
default; port 587 is open** ([Hetzner Cloud FAQ](https://docs.hetzner.com/cloud/servers/faq/)).
So use port **587 with STARTTLS** (`smtp://…:587`), not 465.

Whichever you choose, turn **open and click tracking off** at the
provider. Beuk's emails carry live one-time links (reset, confirm), and
rewritten links send them through the provider's tracking domain first.

## 2. The two settings

Set these in `.env` on the server and restart the app container.

```
SMTP_URL=smtp://USERNAME:PASSWORD@HOST:587
MAIL_FROM=Beuk <hello@mail.beuk.studio>
```

- `SMTP_URL` is a nodemailer connection URL. `smtp://` upgrades with
  STARTTLS when the server offers it; `smtps://` is implicit TLS (port
  465, blocked on Hetzner). Characters such as `@`, `:` or `/` in the
  username or password must be percent-encoded (`@` → `%40`).
  `SMTP_URL` is a secret: Housekeeping scrubs it from every output and
  backups leave it out.
- `MAIL_FROM` is the From address. It must be on a domain the provider
  has verified for you. `hello@mail.beuk.studio` is an example; pick the
  address you want writers to see.

Per provider (replace the capitals; nothing below is a real credential):

| Provider | SMTP_URL |
|---|---|
| Postmark | `smtp://SERVER_TOKEN:SERVER_TOKEN@smtp.postmarkapp.com:587` (Server API Token as both user and password; Postmark then uses its default transactional stream. An SMTP Token's Access Key and Secret Key work too.) |
| Resend | `smtp://resend:API_KEY@smtp.resend.com:587` |
| Amazon SES | `smtp://SMTP_USERNAME:SMTP_PASSWORD@email-smtp.REGION.amazonaws.com:587` (SES SMTP credentials, made in the SES console; they are not your AWS access keys) |

Leave `MAIL_LOG_LINKS` unset in production. It writes the would-be
email, live links included, to the server log when email is not
configured; it is for a local stack only.

## 3. DNS records for beuk.studio

Three kinds of record decide whether mail from beuk.studio is trusted:
SPF (which servers may send), DKIM (a signature on each message), and
DMARC (what receivers should do when the first two don't line up with
the From address).

**Use a sending subdomain** such as `mail.beuk.studio` for Beuk's
email. It keeps the reputation of Beuk's account mail apart from any
mailbox on the root domain. Resend recommends this explicitly.

### SPF and DKIM: provider-specific

**This part comes from the provider, not from this page.** When you add
the domain in the provider's dashboard, it shows the exact records,
names and values. Copy them as shown. What each one usually asks for:

- **Postmark:** a DKIM TXT record (name and value shown on the domain's
  DNS Settings page) and a Return-Path CNAME, by default
  `pm_bounces` → `pm.mtasv.net` ([Postmark: verify a domain](https://postmarkapp.com/support/article/1046-how-do-i-verify-a-domain)).
  The Return-Path is what makes SPF line up.
- **Resend:** the records shown when you add the domain in its
  dashboard ([Resend: domains](https://resend.com/docs/dashboard/domains/introduction)).
- **Amazon SES:** the three DKIM CNAME records SES shows when you verify
  the domain ("Easy DKIM"), and optionally a custom MAIL FROM subdomain so SPF lines
  up with your domain ([SES: verify a domain](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html)).

One rule that holds for all of them: a name can carry only **one** SPF
record (`v=spf1 …`). If a name already has one, merge the provider's
`include:` into it instead of adding a second.

If beuk.studio itself (the root) sends no mail at all, a root SPF record
of `v=spf1 -all` tells receivers so. Don't add it if the support mailbox
in section 4 sends from the root domain; use that mailbox host's SPF
record instead.

### DMARC: start gently, then tighten

DMARC is one TXT record at `_dmarc.beuk.studio` (it covers subdomains
too unless they have their own). Start by only collecting reports:

```
_dmarc.beuk.studio   TXT   "v=DMARC1; p=none; rua=mailto:dmarc@beuk.studio"
```

`p=none` changes nothing about delivery; it asks receivers to send
aggregate reports to the `rua` address. Use an address you read (or a
DMARC report service). Then, once the reports show only your provider
(and your mailbox host) sending as beuk.studio, and they pass:

1. after a couple of weeks of clean reports: `p=quarantine; pct=25`,
   then raise `pct` to 100;
2. after that holds: `p=reject`.

Each step is just an edit of the same TXT record. The DMARC standard is
[RFC 7489](https://www.rfc-editor.org/rfc/rfc7489); SPF is
[RFC 7208](https://www.rfc-editor.org/rfc/rfc7208).

## 4. A mailbox for replies and support

Beuk's account emails come from `MAIL_FROM`; writers will sometimes
reply to them. Two settings decide where writers are told to write:

- `SUPPORT_EMAIL`: the address shown in Help, on the account page, on
  the status page, in the studio (the top bar's Support button and a line
  in Project Settings), and on /compare's "tell us". While it is unset,
  none of these name an address, a person or a reply time, and the
  studio's Support button is hidden.
- `SUPPORT_NAME`, `SUPPORT_REPLY_PROMISE`: optional, shown in Help only
  when set.

The support mailbox needs a mailbox host (whoever hosts your inbox),
separate from the sending provider; sending providers are not inboxes.
Point the root domain's MX records at that host, so an address such as
`help@beuk.studio` receives mail.

Where replies go. The example in section 2 sends from the subdomain
(`hello@mail.beuk.studio`), and nothing in this guide gives
`mail.beuk.studio` an inbox. So:

- With `SUPPORT_EMAIL` set, Beuk adds a `Reply-To:` header with that
  address to every email it sends (src/mailer.ts, `smtpMessage`). A
  writer who presses Reply writes to the support mailbox, not to the
  sending address. This also applies to the Housekeeping test and to
  backup alerts.
- With `SUPPORT_EMAIL` unset, there is no `Reply-To:` and replies go to
  `MAIL_FROM`. If that is a subdomain address, replies have nowhere to
  land unless you give the subdomain an inbox too (MX records for
  `mail.beuk.studio` at a mailbox host, or forwarding there). Check that
  your sending provider allows MX records on the same subdomain before
  adding them; some use the subdomain's MX for bounce handling. The
  plain fix is to set `SUPPORT_EMAIL`.

## 5. Testing

1. Set `SMTP_URL` and `MAIL_FROM`, restart the app.
2. Housekeeping → Mail (`GET /api/housekeeping/mail`) should say
   `SMTP via smtp://HOST:587, from …`.
3. `POST /api/housekeeping/mail/test` sends one email, in the same layout
   writers get, to your own admin address and reports what the SMTP
   server said. A `502` carries the server's reason; nothing is ever
   reported as sent unless the SMTP server accepted it.
4. Run the self-checks: `auth.mail.delivery-state-honest` connects and
   authenticates.
5. Make a throwaway account with an address you can read: you should
   get one email, the welcome with the confirmation link. Open the link
   and press the button.
6. In a mail client, look at the message's headers for
   `dkim=pass`, `spf=pass` and `dmarc=pass` (Gmail: "Show original").

## 6. What Beuk sends

Every email Beuk's code can send. Each is caused by something a writer
or the operator did; Beuk sends no newsletters and no bulk marketing —
the only operator-initiated outreach is the one-off `invite` an admin
sends by hand.
None of these can be turned off by a writer, because each is the only
way that action can work; the operator can turn all of them off by
leaving email unconfigured.

| Email | Trigger | Recipient | Content | Can it be turned off? |
|---|---|---|---|---|
| `welcome` | Creating an account, once, only when email is configured | The new account's address | Subject "Confirm your email address, and welcome to Beuk": the confirmation link (one use, 48 hours), what an account adds (shelf, archive, beta-reader links, the server's EPUBCheck and PDF/X), that writing never needs an account, the plan in plain words, decided exactly as the account page's Plan section decides it (plans off: "not switched on yet", then the 21-day trial and one price; plans on and a trial tracked by the server: when that trial ends; plans on and no trial tracked: no trial mentioned at all). A price only as `BILLING_PRICE_LABEL`, never invented, links to Help and /account | Only by leaving email unconfigured. Without email, nothing is sent |
| `signup-confirm` | "Send the link again" on /account; and, at sign-up on a server without email, the would-be confirmation that is logged (`MAIL_LOG_LINKS`) and never sent | The account's address | Subject "Confirm your email address for Beuk": the confirmation link (one use, 48 hours) and that the shelf works either way | Writer: only by not asking. Never sent without email |
| `email-change-confirm` | Changing the email address on /account (needs the current password) | The NEW address | Subject "Confirm your new email address for Beuk": the link that makes the change (one use, 48 hours) | No: the address cannot change without it. Refused while email is unconfigured |
| `email-change-notice` | The same change, right after the link is sent | The OLD address | Subject "Your Beuk email address is about to change": the new address, no link to confirm, what to do if it wasn't you | No: it is the account's protection |
| `password-reset` | "Forgot password?" in the studio (at most 3 per address per hour) | The address asked for, only if an account has it | Subject "Reset your Beuk password": the reset link (one use, 60 minutes) | Writer: only by not asking |
| `trial-ending` | `TRIAL_REMINDER_DAYS` (default 3) before an account's free trial ends, once per account, only while email is configured and billing is on (src/trial-mail.ts) | The account's address | Subject "Your Beuk trial ends on {date}": when the trial ends, the account page to choose a plan, what stays open and what pauses | `TRIAL_REMINDER_DAYS=0`, or billing off |
| `security-new-sign-in` | A sign-in (password, or password and code) from a device label no other live session of the account has; never at sign-up | The account's address, only when email is configured | Subject "New sign-in to your Beuk account": the device label (such as "Chrome on Windows") and the time, "If this wasn't you, change your password and sign out everywhere", a link to /account. No IP address | No: it is the account's protection |
| `security-two-step-on` | Turning two-step sign-in on (the code that finishes setup) | The account's address, only when email is configured | Subject "Two-step sign-in is on for your Beuk account": what changes at sign-in, keep the recovery codes safe, the "if this wasn't you" line, a link to /account | No |
| `security-two-step-off` | Turning two-step sign-in off (password and a code; a recovery code spent here sends only this one) | The account's address, only when email is configured | Subject "Two-step sign-in is off for your Beuk account": sign-in needs only the password now, the "if this wasn't you" line, a link to /account | No |
| `security-recovery-used` | A recovery code spent at the sign-in code step, or to get new recovery codes | The account's address, only when email is configured | Subject "A recovery code was used on your Beuk account": how many codes are left, the "if this wasn't you" line, a link to /account | No |
| `security-recovery-new` | "Get new recovery codes" (password and a code) | The account's address, only when email is configured | Subject "New recovery codes for your Beuk account": the old codes no longer work, the "if this wasn't you" line, a link to /account | No |
| `security-app-connected` | Approving an app (Claude, say) on the connect screen at /authorize; denying sends nothing | The account's address, only when email is configured | Subject "An app was connected to your Beuk account": the name the app gave itself (one line, quoted), the address it sends you back to, what it may do, "signing out everywhere disconnects every app", the "if this wasn't you" line, a link to /account | No |
| `housekeeping-test` | An admin's `POST /api/housekeeping/mail/test` | That admin's own address | Subject "Beuk test email": one line naming the server and build | Operator only |
| `backup-alert` | A backup self-check turning red, its retry, it turning green again, or an admin's alert test | `ALERT_EMAIL` (the operator), only when set and email is configured | Subjects "Beuk: backups need attention" / "Beuk: backups are working again": check names and their scrubbed detail, no writer data | Leave `ALERT_EMAIL` unset |
| `self-check-probe` | The `auth.mail.delivery-state-honest` self-check | `probe@invalid.example` | Never sent: the check gives it only to an unconfigured mailer, to prove that mailer refuses to claim a delivery | Not an email anyone receives |
| `invite` | An admin sends it from /account/invite (owner-only) | Whoever the admin chooses to invite (not necessarily an account holder), or the admin's own address ("Send it to me first") | Subject "You're one of the first into Beuk": a branded founding-reader invitation — what Beuk does, a link to the studio, and a request to reply with feedback; the gilt-b logo rides inline. The one operator-initiated outreach, sent by hand | Operator only (admin-gated; nothing sent without email) |
| `arc-reader` | A reader asking for an advance copy on an ARC campaign's page, and the author's answer. Only while ARC mail is configured (section 7), and only through `sendArcMail` (src/arc/mail.ts), which checks the opt-outs and the send limits first | The reader's address, as they typed it on the campaign page | Five emails in the reader's language, from `ARC_MAIL_FROM`: `arc-code` (subject "Your code for {title}": the 6-digit code, the link to the page to enter it on, and the name it is for), `arc-ready` ("Your advance copy of {title}": the copy link, the stamp note, "If you'd like to review it after reading, you're welcome to. It's never required."), `arc-pending` (approval mode: the request is waiting for the author), `arc-approved` (the copy link, the stamp note, the same review line), `arc-declined`. Each says why it came and who it is from ("Sent by {author}, through Beuk."), with "Not you?" and "No more email from {author}" links and the one-click `List-Unsubscribe` headers | Yes, by the reader: "No more email from" (that author) or "Not you?" (every author); and by the operator, by leaving ARC mail unconfigured |
| `arc-author-waiting` | A reader confirming their address on an ARC campaign in approval mode (they now wait for the author), at most once a day per campaign (src/arc/claims.ts: the time is marked first, and put back when the email does not go) | The author's account address, by account mail (`MAIL_FROM` / `SMTP_URL`, not the ARC sender) | Subject "A reader is waiting for your approval: {title}" ("Readers are…" for more than one): how many readers are waiting, a link to the studio to approve or decline each one, "Beuk sends this email at most once a day." No reader's name or address | Only by leaving email unconfigured, or by running the campaign in instant mode |
| `agora-invite` | An Agora circle's owner inviting someone to a book (`POST /api/agora/books/:bookId/invites`). Only while `AGORA_ENABLED` is on, and only from an owner on a paid plan (src/agora/invites.ts) | The address the owner typed (not necessarily an account holder) | Subject "{owner} invited you to write {title} with them in Agora": the role offered, the single-use invite link (`/agora/invite/{token}`, `AGORA_INVITE_EXPIRY_DAYS`, default 14), how long it keeps; the Agora wordmark rides inline when its picture is on disk. English-only, in Agora's olive and cream | Only by the owner not sending it, or by leaving `AGORA_ENABLED` off |
| `agora-removed` | An Agora circle's owner removing a member (`DELETE /api/agora/books/:bookId/members/:memberUserId`; src/agora/routes.ts) | The removed member's account address | Subject "{owner} removed you from {title}": that their access ended, that Beuk removes the book from their devices the next time they open it, and that what they wrote stays in the book. English-only | No, while `AGORA_ENABLED` is on: it is the removed writer's notice |
| `agora-assigned` | A circle member assigning a comment to another member (`PATCH /api/agora/books/:bookId/comments/:commentId` with `assignedTo`; src/agora/routes.ts, Part 3). Not when you assign yourself, and at most one per comment and person in 10 minutes | The assignee's account address | Subject "{assigner} assigned you a comment in {title}": who assigned it, the chapter, the comment's own words (at most 200 characters; never the book's text) and a link that opens the book. English-only | No, while `AGORA_ENABLED` is on: it tells a member a comment is theirs |
| `agora-circle-closed` | An Agora circle's owner closing the circle and taking the book back to solo writing (`POST /api/agora/books/:bookId/close`; src/agora/routes.ts) | Each member's account address, the owner's excepted | Subject "The circle for {title} was closed": that {owner} closed the circle and returned the book to solo mode, that Beuk removes the book from their devices the next time they open it, and that what they wrote stays in the book. In the language the owner's browser asked for (its Accept-Language), not the member's | No, while `AGORA_ENABLED` is on: it is each member's notice |
| `agora-book-deleted` | An Agora book's owner deleting the book (`DELETE /api/manuscripts/:id`, through `notifyCircleMembersOfBookDeletion` in src/agora/routes.ts) | Each member's account address, the owner's excepted | Subject "“{title}” was deleted by its owner": that {owner} deleted the book and that Beuk removes it from their devices the next time they open it. English-only | No, while `AGORA_ENABLED` is on: it is each member's notice |
| `agora-owner-deleted` | An Agora book's owner deleting their account, through `notifyCircleMembersOfOwnerDeletion` (src/agora/routes.ts). **Not wired in this port:** nothing in the account deletion calls it yet (src/agora/WIRING.md section 8 is a description, not code), so this email is not sent today | Each circle member's account address | Subject "{owner} deleted their account, and with it {title}": that Beuk removes the book from their devices the next time they open it. English-only | No (once wired) |
| `stripe-receipt` | A successful payment, once billing is live | The paying writer | **Sent by Stripe, not by Beuk.** Beuk sends no receipts of its own. Stripe sends them when "Successful payments" is turned on in the Dashboard under Settings → Business → Customer emails ([Stripe: receipts](https://docs.stripe.com/receipts)); receipts cover subscription payments too | In the Stripe Dashboard |

Writer-facing emails (`welcome`, `signup-confirm`, `email-change-*`,
`password-reset`) and the Housekeeping test share one layout
(src/email/layout.ts): plain text plus simple HTML, no images, no remote
fonts, no tracking pixel, and a footer that says why the email was sent,
who sent it (`MAIL_FROM`) and links to /account. Backup alerts stay plain
text for the operator. Reader emails (`arc-reader`) have their own layout
(src/arc/emails.ts), built with the same escaping: the reader's language,
no account link, and a footer with why, who, "Not you?" and "No more
email from".

A test (tests/email-lifecycle.test.ts) reads every `.send({ … })` call
in `src/` and fails if one has no `email-kind:` marker or if its kind is
missing from this table.

## 7. The ARC sender

ARC campaigns (advance review copies) email readers: people who asked
for a copy on a campaign's page and have no Beuk account. That mail goes
to strangers, so it has its own sender, its own transport and its own
safety rails, kept apart from the account mail above. Three settings,
in `.env`, then restart the app container:

```
ARC_MAIL_FROM=Beuk readers <readers@beuk.studio>
ARC_SMTP_URL=smtp://USERNAME:PASSWORD@HOST:587
ARC_SUPPRESSION_SALT=<at least 32 random characters, e.g. the output of: openssl rand -hex 32>
```

- `ARC_MAIL_FROM` is `Beuk readers <readers@beuk.studio>` (V,
  2026-11-27). **Never change it once readers have it:** they add it to
  Amazon's approved senders for Send to Kindle.
- `ARC_SMTP_URL` is a nodemailer connection URL, as `SMTP_URL` in
  section 2. Use a **separate, sending-only key** at the provider (prod:
  Resend), not the account-mail key, so ARC mail can be revoked or
  throttled without touching password resets. Take the SMTP host, port
  and credential format from the provider's dashboard when you make the
  key; the Resend row in section 1 was checked on 26 October 2026 and
  was not re-checked for this section. Use port 587 on Hetzner (section 1).
  It is a secret: Housekeeping scrubs it and backups leave it out.
- `ARC_SUPPRESSION_SALT` keys the opt-out hashes ("Not you?" and "No
  more email from") and every reader's mail links. It must be **at least
  32 random characters**; a shorter one counts as not set (the panel
  says so) and is never used. **It must never
  change, and it must be kept with the `.env`** (backups leave it out):
  a new or lost salt forgets every opt-out and breaks every link in
  every reader email already sent.

While any of the three is unset (or the salt is too short), no reader email is sent, a claim cannot
be confirmed, and the author's ARC panel says which setting is missing.
Reader mail **never falls back to `MAIL_FROM` or `SMTP_URL`.**

**DNS: nothing new.** The sender is on the root domain, and beuk.studio
is already verified at Resend, so Resend signs `readers@` with the
domain's DKIM key; the SPF and DMARC records of section 3 cover it. One
consequence (from the spec, not measured): ARC mail shares beuk.studio's
sending reputation with account mail. At slice-1 volumes (at most 50
readers a book) that is acceptable; revisit if complaint rates rise.

**Replies** go to `SUPPORT_EMAIL`, exactly as for account mail
(section 4): Beuk adds the same `Reply-To:`. The author's own address is
never exposed.

**What every reader email carries** (src/arc/mail.ts, `sendArcMail`):

- the opt-out check first: an address that pressed "Not you?" gets
  nothing from any author; one that pressed "No more email from" gets
  nothing more from that author. Only SHA-256 of the lower-cased address
  plus the salt is stored, never the address;
- the send limits, counted from what was actually delivered: 100 an hour
  per campaign, 200 an hour and 1,000 a day per author;
- `List-Unsubscribe: <https://…/arc/m/…/stop>` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, the one-click
  unsubscribe of [RFC 8058](https://www.rfc-editor.org/rfc/rfc8058)
  (read 2026-11-27). RFC 8058 needs the URI to be HTTPS (so
  `APP_BASE_URL` must be `https://` in production) and both header
  fields covered by a DKIM signature. Whether Resend's DKIM signature
  covers these two fields: not checked; look for them in the signed
  header list (`h=`) of a received message's `DKIM-Signature`.

There is no Housekeeping test button for the ARC sender yet. The first
real check is a claim on a test campaign with an address you can read:
look at the headers as in section 5, step 6.
