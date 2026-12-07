---
title: Privacy Policy
description: What the Etude app, the website and Etude's server collect, who processes it, how long it's kept and how to delete it.
last-updated: 2026-12-07
---

# Privacy Policy

Etude is run by João Henrique Costa Araujo, a sole proprietor in British Columbia, Canada ("Etude", "we"). He is the person responsible for your personal information. Contact: hello@etude.study.

The short version: the app works without an account. It sends us anonymous error reports when something breaks and anonymous usage telemetry (screens visited, feature clicks and study session stats under a random local ID) unless you turn either off; neither carries your cards, private deck names or anything that identifies you. If you use Sync with a Sync password, your collection is encrypted on your device and we can't read it; without one, it's still encrypted, but we keep the key, so we could. We keep the minimum needed to run accounts and payments, and we don't sell data, show ads or use outside analytics services. The website has no analytics at all.

## 1. The app

The Etude app stores your collection (decks, cards, reviews, media, settings) on your own device. It has no advertising and no outside analytics or crash-reporting service, and it never sends your collection to us. It contacts these services:

| When | The app contacts | What it sends |
|---|---|---|
| you open the Market or install a free deck | GitHub (raw.githubusercontent.com, api.github.com) | a normal web request for the catalogue and its files |
| you install something from the Market, or open its likes and comments | our server (sync.etude.study) | which entry; a download is counted without an account and nothing about you is kept (your address is used only in memory, so you count once a day) |
| the desktop app is open (at most every 10 minutes), and when you install an update | GitHub (api.github.com, github.com) | a normal web request to check for a newer version |
| you turn on AI grading and answer an AI-graded card, ask for feedback, use Edit for me, or use Ask Etude | the AI provider you set up (see below) | the card, your answer (including drawings and images), your message, any file you attach, and the parts of your collection Ask Etude reads to do what you asked |
| you sign in to ChatGPT for AI features, and every few minutes while you're signed in | OpenAI | OpenAI's own sign-in, then a request for the list of models your plan offers; the sign-in token stays on your device |
| you open the Sync plans, subscribe or restore purchases in the iPhone or iPad app | Apple's App Store | the App Store's own requests, plus a random token that links the purchase to your Etude account |
| you open the Sync plans, subscribe or restore purchases in the Android app | Google Play | Google Play's own requests, plus a random identifier that links the purchase to your Etude account |
| something breaks in the app, unless you turned off **Send error reports** | our server (sync.etude.study) | an anonymous error report (below) |
| you leave **Share usage stats** on (on unless you turn it off in setup or Settings) | our server (sync.etude.study) | anonymous usage events and daily feature counts (below) |
| you send a report with **Report a problem with this card** or **Report a bug** / **Suggest an idea** | our server (sync.etude.study) | what you write and the details below (**Feedback you send**) |
| you use an account, Sync or the paid Market | our server (sync.etude.study) | see sections 3 to 5 |

**AI providers.** AI features are off until you choose a provider. You can bring your own provider — OpenRouter, OpenAI (through an API key or your ChatGPT sign-in), or any compatible server, including one on your own computer — in which case content goes straight from your device to that provider under your own account and Etude never receives it. Alternatively, you can choose **Etude AI (hosted)** using your Etude account credits: in that case, the card, your answer, or your Ask Etude message passes through our server (sync.etude.study) to OpenRouter so we can meter credits and forward the response. Unlike Sync with a Sync password, hosted AI requests are decrypted in memory on our server during transit; we do not store your prompts, cards, or answers, and keep only the credit usage ledger (account id, timestamp, purpose, model id, and credits charged). OpenRouter passes each request on to the company that runs the model you picked. That provider's privacy policy applies.

**Error reports and usage telemetry.** Both are anonymous and go to our own server (sync.etude.study, hosted by DigitalOcean in Toronto), even if your Sync uses a server of your own. They're never linked to your Etude account or synced across devices.

- *Error reports* (on unless you turn them off): the kind of error, its message and where in Etude's code it happened, how many times, the app version, and your platform and system version (for example "macOS", "iOS 26.1"). Error reports carry no install or device id. Before anything leaves your device, home-folder paths become `~`, and email addresses, web addresses' query strings, long numbers and anything in quotes are removed, so card and deck text, answers, emails and file names stay out. The server checks this again. We keep each kind of error 90 days after it last happened.
- *Usage stats* (on unless you turn them off, in setup or in Settings → Privacy): anonymous behavioral events from a fixed list — sessions, screens visited, button clicks and impressions, study progress and session drop-off, and sanitized in-deck actions from programmable card types — together with the app version, platform, system version, a random session id and a random local install id stored only on this device. For decks installed from the Market, the public Market slug is included; for private or imported decks, the deck name is replaced on your device with an irreversible salted hash so private deck names, cards, notes and answers never leave your device. You can reset the random install id and hash salt at any time in Settings → Privacy. Legacy daily feature counts are kept 13 months; structured usage events are kept 180 days.
- Your IP address reaches the server with each batch, as with any request. It's used only to limit abuse, in memory, and is never stored or logged with them.
- Turn either off in Settings → Privacy; what's waiting to be sent (and the random install id when usage stats are turned off) is deleted at once. Unsent reports are deleted after 7 days. The `etude` command and agents never send any, and `ETUDE_TELEMETRY=0` turns both off everywhere.

**Feedback you send.** Only when you press Send in a report (a card from a Market deck, a bug or an idea), the app sends our server what you wrote, the kind of report, the app version, platform, system version, interface language and the screen you were on, and the email address for a reply if you give one. A report about a card from a Market deck also carries that deck's public slug and version, the card's id in the deck, its card type, the side that was showing and the card's fields (public Market content). Reports about your own or imported decks never include their cards, names or notes. A report isn't linked to your Etude account, device or install id; your IP address is used only in memory to limit abuse. We use reports to fix decks and the app, and the email only to answer you. Open reports are kept until we deal with them; resolved or dismissed ones are deleted a year after their last change. To have one deleted sooner, write to hello@etude.study with the reference the app showed.

**Card types.** Card types, including ones from the Market, run in a sandbox that can't reach the internet. They can only load files from Etude itself.

## 2. The website

etude.study is a static site hosted on GitHub Pages. It sets no cookies and runs no analytics. GitHub receives your IP address and browser details when you load it, as any web host does. While you read it, your browser also asks GitHub's API for the project's star count and loads the Market catalogue from GitHub ([GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)). Links to YouTube and Ko-fi take you to those sites; the website doesn't embed them.

## 3. Accounts and Sync: what we collect

An account is optional. You need one only for Sync and the paid Market.

| Data | Why | How long |
|---|---|---|
| Your email address | to sign you in (sign-in links) and send service email | while your account exists |
| Display name (optional) | shown to buyers if you're a creator, and next to comments you post on the Market | while your account exists |
| Market comments you post: the text, the deck, theme or card type it's on, and when | shown to everyone with your display name, so people can talk about what's on the Market | until you delete the comment or your account |
| Likes and dislikes: which Market entries you voted on | to show each entry's totals (others see the totals, not your votes) | until you change them or delete your account |
| Reports and blocks: comments you reported and why, people you blocked, and, if an admin stops you from commenting, that and the reason | to hide abuse until an admin looks at it, and to hide people you don't want to see | until you delete your account |
| Devices: the name you give each one, how it signed in, when it was added, last used and last signed in | so you can see and revoke them | until you delete the account |
| Passkey public keys | to verify passkey sign-ins (we never get the private key) | until you remove the passkey or delete the account |
| Sign-in requests: your email address, IP address and time, with the link itself stored only as a hash | to make each link work once and limit abuse | deleted a day after the link expires (links last 15 minutes) |
| Email change requests: old and new address, IP address and time, with the link stored only as a hash | to confirm the new address | deleted a day after the link expires |
| A security log of sign-ins and account events: account id, IP address, time, and for sign-in attempts a hash of the email address | to detect abuse and investigate incidents | 12 months, also after you delete your account |
| **Your encrypted collection** (encrypted changes, encrypted media and your wrapped keys), with its size, upload times and which of your devices uploaded each change | to sync your devices | see section 5 |
| Subscription status from Polar (active, plan tier, renewal or end date, Polar customer id) | to turn Sync on and off and set your storage and monthly credit quota | while your account exists |
| AI credit wallet and usage ledger (monthly and prepaid credit balances, credit pack purchases, timestamp, purpose, model id, credits charged, and a salted hash of your email/device key for one-time welcome credits) | to meter hosted AI credits and prevent duplicate welcome-credit claims | while your account exists (salted welcome-claim hashes are kept to prevent repeat claims; no card content is stored) |
| For Sync bought in the iPhone or iPad app: Apple's transaction id and original transaction id, the product (monthly or yearly), its status and renewal or end date, linked to your Etude account through a random token the app passes to Apple | to turn Sync on and off for the right account | while your account exists |
| For Sync bought in the Android app: Google Play's purchase token and order id, the product (monthly or yearly), its status and renewal or end date, linked to your Etude account | to give your account Sync and handle renewals, cancellations and refunds | while the account exists |
| Paid Market orders: deck, price, fee, tax, billing country, Stripe payment ids or Polar order ids | to deliver purchases, handle refunds and meet tax law | 6 years after the sale, as Canadian tax law requires |
| Creators: Stripe connected-account id, country, whether the account can sell | to send your buyers' payments to your Stripe account | while you sell, then 6 years for tax |
| Emails you send to hello@etude.study | to answer you | as long as needed to help you |

**What we can't see, with a Sync password.** Sync encrypts your collection on your device with a key that only your devices hold. That key is protected by your Sync password, your recovery key or your passkey, and we never receive any of them. The server stores only ciphertext. We cannot read your decks, cards, answers, reviews, media or deck names, and we can't hand them to anyone, including in response to a legal demand. What the server can see is how much you store, how many changes you upload and when.

**Without a Sync password.** If you choose to sync without a password, the server keeps your collection's key, wrapped with a key only the server holds, and gives it to your devices after you sign in. Your collection is still encrypted on your device and stored as ciphertext, but this isn't end-to-end: Etude could read it, a valid legal demand could require us to hand it over readable, and anyone who takes over your email account could sign in and see it. You can add a Sync password at any time in Settings → Sync; the server's copy of the key is deleted in the same step.

**Payments.** Card details go to Polar (Sync and decks sold by Etude) or Stripe (decks sold by creators) directly. We never see or store your card number. In the Android app, Google Play sells Sync and handles the payment under [Google's privacy policy](https://policies.google.com/privacy). In the iPhone and iPad app, Apple sells Sync and handles the payment under [its own privacy policy](https://www.apple.com/legal/privacy/); from Apple's signed record of each purchase we keep only what's listed above, and we never get your card, your name or your Apple Account. On the website, Polar is the merchant of record for Sync, so it also processes your name, address and payment data as an independent controller under [its own privacy policy](https://polar.sh/legal/privacy).

## 4. Who processes data for us

| Provider | What it does | Where |
|---|---|---|
| DigitalOcean | hosts the server, database and encrypted storage, its backups, and the anonymous error reports and usage telemetry | Toronto, Canada |
| OpenRouter | processes hosted Etude AI requests forwarded by our server (only if you choose Etude AI) | United States |
| Resend | sends sign-in and account email (your address and the message) | United States |
| Porkbun and Google | Porkbun forwards mail sent to hello@etude.study to a Gmail inbox, where it's read and stored | United States |
| Polar | sells and bills Sync subscriptions bought on the website and decks sold by Etude (merchant of record) | United States |
| Apple | sells and bills Sync bought in the iPhone and iPad app, and tells our server when those subscriptions renew, end or are refunded | United States |
| Google | sells and bills Sync bought in the Android app (Google Play), and tells our server when those subscriptions renew, end or are refunded | United States |
| Stripe | processes payments for decks sold by creators, on the creators' Stripe accounts | United States and Canada |
| GitHub | hosts the website, the free Market and app downloads | United States |

Some of these are outside Canada, so your information may be processed under the laws of other countries. Each provider is bound by its contract with us to protect it and use it only to provide its service.

We don't sell or rent personal information, and we don't share it for advertising. We disclose it only to the providers above, when the law requires it, or to protect users and the service from fraud or abuse.

## 5. Deleting your data

- **Delete your account** in the app (Settings → Account → Delete account), on your account page at sync.etude.study/account, or by writing to hello@etude.study from the address on the account. In the app and on the web you need to have signed in within the last 10 minutes. Deleting immediately removes your email address, display name, devices, passkeys, pending sign-in and email-change links, your subscription link (Polar, App Store or Google Play) and your entire encrypted collection from the server. Paid Market orders are kept for tax purposes, detached from you, with only a hash of your email address so a tax or refund question can be matched to the order. A creator's listings are hidden. The security log keeps its rows until their 12 months are up.
- **When Sync ends** (you cancel or a payment lapses), we keep your encrypted data for 90 days so you can come back, then delete it.
- **Backups** of the server are encrypted and kept for at most 35 days, so deleted data is gone from them within 35 days.
- Deleting your account doesn't touch the collection on your devices. To remove that, uninstall the app, or on a computer delete the `.etude` folder in your home folder.

## 6. Your rights

You can ask us to access, correct, export or delete your personal information, or ask questions about how we handle it, by writing to hello@etude.study. We answer within 30 days. Once you're signed in you can also do most of it yourself: change your email or display name, see and revoke devices, download a copy of your account data, and delete your account. Your collection lives on your devices, and you can export any deck as a pack at any time.

If you're in Canada, you can also complain to the Office of the Privacy Commissioner of Canada or, in British Columbia, the Office of the Information and Privacy Commissioner for BC. If you're in the EU or UK, the legal bases we rely on are performing our contract with you (accounts, Sync, purchases), legal obligation (tax records), legitimate interest (security logs, anonymous error reports and first-party anonymous usage telemetry, which you can turn off at any time in setup or Settings → Privacy), and you can complain to your local data protection authority.

## 7. Security

Sync data is end-to-end encrypted when you use a Sync password; without one, it's encrypted with a key the server keeps (section 3). Sign-in links and device tokens are stored only as hashes, and a device's sign-in expires after 90 days without use. Connections to our server use HTTPS. Access to the server is limited to Etude's operator. If a breach puts your information at real risk, we'll tell you and the authorities the law requires us to tell.

## 8. Children

The services are for people 13 and older. We don't knowingly collect information from younger children; if you believe a child under 13 has an account, write to us and we'll delete it.

## 9. Changes

If we change this policy in a way that matters, we'll email account holders before it takes effect and update the date above.
