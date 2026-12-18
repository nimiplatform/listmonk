# listmonk — Newsletter & Subscriber Studio

listmonk is a local-first newsletter publishing studio, split-pane Markdown/HTML email composer, template manager, and subscriber list workspace. Draft and preview styled email issues offline, organize public and private mailing lists, manage subscribers with custom JSON attributes and CSV import/export, simulate test deliveries, and export production-ready `.html` or `.eml` email files.

## First Steps

1. **Explore the Dashboard immediately** — listmonk opens offline with starter subscriber lists, sample subscribers, three email templates, and four starter campaigns (draft, scheduled, and sent) so you can inspect subscriber growth KPIs, open/click rates, and recent campaign status right away. No sign-in is required.
2. **Compose & preview a newsletter** — Open any campaign (or click **New Campaign**) to edit the **Subject**, **Preview Text**, **Target Lists**, and **Template** in the split-pane **Markdown / HTML** composer. Switch between Desktop and Mobile preview widths and test recipient merge tags (such as `{{ .Subscriber.Name }}`) in the sandboxed live preview.
3. **Simulate test delivery & export** — Use **Test Send** to preview recipient personalization and record a local simulated delivery check, or click **Export HTML** / **Export EML** to download a ready-to-send email HTML file or RFC 5322 `.eml` message for your mail client or SMTP relay.
4. **Manage Lists, Subscribers & Templates** — Create Public or Private lists with Single or Double opt-in policies, filter subscribers by status (`Subscribed`, `Unsubscribed`, `Bounced`) or list membership, edit custom JSON attributes, import or export subscribers via CSV, and customize reusable HTML templates.

## Optional AI Newsletter Editor (Nimi Runtime)

Open the on-demand **AI Editor** drawer from the sidebar or Campaign Composer whenever you want AI assistance routed through your connected Nimi PC (`editor` slot):

- **Draft Issue from Outline** — Turn a topic, tone, and bullet outline into a full Markdown newsletter issue with suggested subject and preview text, then insert it into your campaign with one click.
- **A/B Subject & Preview Optimizer** — Generate 5 distinct subject line and preview text variants for A/B testing and apply any variant to your active campaign with one click.
- **Refine Tone & Clarity** — Tighten, clarify, or adjust the editorial voice of your current campaign draft and apply the revision directly.

If Nimi is not connected or the `editor` slot is not configured yet, triggering an AI action opens Nimi Center to guide setup without clearing or modifying your local campaigns, lists, templates, or subscribers.

## Cross-App Newsletter Integration

When connected to Nimi Runtime, listmonk passively registers the local partner service `io.github.nimiplatform.listmonk.campaigns.v1` (**listmonk · Newsletter Studio**) so permitted Nimi Apps can read campaign draft summaries and subscriber list counts via `campaigns.list_drafts`. Permissions are controlled in Nimi Home, and listmonk unregisters automatically whenever your Nimi session disconnects or is revoked.

## Data & Privacy

- All campaigns, subscriber lists, subscriber profiles (including contact emails and custom JSON attributes), email templates, and test-send simulation logs are stored locally in your browser's `localStorage` on this device.
- No subscriber data is uploaded to third-party servers or external mail relays by this App.
- Only the outline, draft copy, or campaign context you explicitly submit inside the **AI Editor** drawer is sent to your configured Nimi Runtime model.

## Limitations

- This local-first Nimi App runs entirely client-side without requiring a Go server, PostgreSQL database, or live SMTP credentials.
- **Test Send** and **Send Campaign** run local delivery simulations inside the studio; to deliver mail to real recipients, export the compiled `.html` or `.eml` file and dispatch it through your preferred mail server or self-hosted listmonk instance.
- Exported HTML and EML files do not automatically append an AI provenance banner; review AI-assisted copy before publishing.

## Help & Upstream Project

- listmonk Nimi adaptation & issue tracker: https://github.com/nimiplatform/listmonk/issues
- Upstream listmonk project (AGPL-3.0-or-later): https://github.com/knadh/listmonk
- Upstream listmonk documentation: https://listmonk.app/docs
