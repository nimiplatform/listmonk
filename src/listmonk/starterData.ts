import type {
  Campaign,
  EmailTemplate,
  ListmonkState,
  Subscriber,
  SubscriberGrowthPoint,
  SubscriberList,
} from './types';

export const STARTER_LISTS: readonly SubscriberList[] = [
  {
    id: 'list_eng_weekly',
    name: 'Product Engineering Weekly',
    type: 'public',
    optin: 'double',
    description:
      'Long-form technical essays on local-first architecture, developer ergonomics, and resilient systems.',
    tags: ['weekly', 'engineering', 'flagship'],
    createdAt: '2026-04-12T09:00:00.000Z',
    updatedAt: '2026-12-10T14:20:00.000Z',
  },
  {
    id: 'list_changelog',
    name: 'Release Notes & Changelogs',
    type: 'public',
    optin: 'single',
    description:
      'Monthly product updates, breaking-change advisories, performance benchmarks, and migration notes.',
    tags: ['releases', 'product'],
    createdAt: '2026-05-03T11:30:00.000Z',
    updatedAt: '2026-12-14T08:15:00.000Z',
  },
  {
    id: 'list_founding_beta',
    name: 'Founding Readers & Beta Guild',
    type: 'private',
    optin: 'double',
    description:
      'Invite-only reader advisory circle receiving early drafts, design RFCs, and roadmap previews.',
    tags: ['vip', 'beta', 'editorial'],
    createdAt: '2026-06-19T16:45:00.000Z',
    updatedAt: '2026-12-16T17:00:00.000Z',
  },
];

export const STARTER_TEMPLATES: readonly EmailTemplate[] = [
  {
    id: 'tpl_classic_clean',
    name: 'listmonk Classic Clean',
    description:
      'Crisp minimalist card on a subtle neutral frame with listmonk cobalt (#0055d4) links and clean footer.',
    isDefault: true,
    createdAt: '2026-04-12T09:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    html: `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{ .Campaign.Subject }}</title>
    <style>
      body {
        background-color: #f0f1f3;
        font-family: 'Helvetica Neue', 'Segoe UI', Helvetica, Arial, sans-serif;
        font-size: 15px;
        line-height: 26px;
        margin: 0;
        color: #27272a;
      }
      .gutter { padding: 26px 16px; }
      .wrap {
        background-color: #ffffff;
        padding: 34px 36px;
        max-width: 560px;
        margin: 0 auto;
        border-radius: 8px;
        border: 1px solid #e4e4e7;
      }
      .masthead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 18px;
        margin-bottom: 22px;
        border-bottom: 1px solid #e4e4e7;
        font-size: 13px;
        color: #71717a;
      }
      .brand-dot {
        display: inline-block;
        width: 11px;
        height: 11px;
        border-radius: 999px;
        border: 3px solid #0055d4;
        vertical-align: middle;
        margin-right: 7px;
      }
      .brand-name {
        font-weight: 700;
        color: #09090b;
        letter-spacing: -0.01em;
      }
      a { color: #0055d4; }
      .button {
        background: #0055d4;
        border-radius: 6px;
        text-decoration: none !important;
        color: #ffffff !important;
        font-weight: 600;
        padding: 10px 24px;
        display: inline-block;
      }
      .footer {
        text-align: center;
        font-size: 12px;
        color: #71717a;
        max-width: 560px;
        margin: 18px auto 0 auto;
      }
      .footer a { color: #71717a; margin: 0 8px; }
    </style>
  </head>
  <body>
    <div class="gutter">
      <div class="wrap">
        <div class="masthead">
          <span><span class="brand-dot"></span><span class="brand-name">Signal &amp; Craft</span></span>
          <span>Prepared for {{ .Subscriber.Name }}</span>
        </div>
        {{ template "content" . }}
      </div>
      <div class="footer">
        <p>
          Sent to {{ .Subscriber.Email }} &middot;
          <a href="{{ MessageURL }}">View in browser</a>
          <a href="{{ UnsubscribeURL }}">Unsubscribe</a>
        </p>
      </div>
    </div>
  </body>
</html>`,
  },
  {
    id: 'tpl_editorial_digest',
    name: 'Minimal Editorial Digest',
    description:
      'Warm paper reading layout with serif display typography for essays, founder letters, and weekly digests.',
    isDefault: false,
    createdAt: '2026-05-15T12:00:00.000Z',
    updatedAt: '2026-11-28T09:30:00.000Z',
    html: `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{ .Campaign.Subject }}</title>
    <style>
      body {
        background-color: #f6f4ef;
        font-family: Georgia, 'Times New Roman', serif;
        font-size: 16px;
        line-height: 28px;
        margin: 0;
        color: #1c1917;
      }
      .frame {
        max-width: 580px;
        margin: 28px auto;
        background: #fffdf9;
        padding: 40px 42px;
        border-top: 3px solid #0055d4;
        border-bottom: 1px solid #e7e5e4;
      }
      .kicker {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.14em;
        color: #0055d4;
        margin: 0 0 10px 0;
        font-weight: 700;
      }
      .footer {
        max-width: 580px;
        margin: 16px auto 32px auto;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 12px;
        color: #78716c;
        text-align: center;
      }
      .footer a { color: #57534e; margin: 0 6px; }
    </style>
  </head>
  <body>
    <div class="frame">
      <p class="kicker">Signal &amp; Craft Editorial Dispatch</p>
      {{ template "content" . }}
    </div>
    <div class="footer">
      Delivered to {{ .Subscriber.Email }} &middot;
      <a href="{{ MessageURL }}">Web archive</a> &middot;
      <a href="{{ UnsubscribeURL }}">Manage subscription</a>
    </div>
  </body>
</html>`,
  },
  {
    id: 'tpl_dark_tech',
    name: 'Dark Tech Dispatch',
    description:
      'High-contrast slate newsletter theme tailored for changelogs, release engineering notes, and code snippets.',
    isDefault: false,
    createdAt: '2026-07-08T15:00:00.000Z',
    updatedAt: '2026-12-03T18:10:00.000Z',
    html: `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{{ .Campaign.Subject }}</title>
    <style>
      body {
        background-color: #0b0f17;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
        font-size: 15px;
        line-height: 25px;
        margin: 0;
        color: #e2e8f0;
      }
      .shell { padding: 28px 16px; }
      .card {
        max-width: 580px;
        margin: 0 auto;
        background: #131a26;
        border: 1px solid #243045;
        border-radius: 10px;
        padding: 32px 34px;
      }
      .badge {
        display: inline-block;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: #60a5fa;
        background: rgba(96, 165, 250, 0.14);
        padding: 3px 10px;
        border-radius: 999px;
        margin-bottom: 18px;
      }
      a { color: #60a5fa !important; }
      .footer {
        max-width: 580px;
        margin: 16px auto 0 auto;
        text-align: center;
        font-size: 12px;
        color: #64748b;
      }
      .footer a { color: #94a3b8 !important; margin: 0 8px; }
    </style>
  </head>
  <body>
    <div class="shell">
      <div class="card">
        <div class="badge">Release Dispatch &middot; {{ .Subscriber.FirstName }}</div>
        {{ template "content" . }}
      </div>
      <div class="footer">
        {{ .Subscriber.Email }} &middot;
        <a href="{{ MessageURL }}">View online</a> &middot;
        <a href="{{ UnsubscribeURL }}">Unsubscribe</a>
      </div>
    </div>
  </body>
</html>`,
  },
];

export const STARTER_SUBSCRIBERS: readonly Subscriber[] = [
  {
    id: 'sub_01',
    email: 'elena.rostova@northstar.dev',
    name: 'Elena Rostova',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_changelog', 'list_founding_beta'],
    attribs: { role: 'Staff Engineer', plan: 'pro', region: 'US-West', company: 'Northstar Labs' },
    createdAt: '2026-07-02T10:15:00.000Z',
    updatedAt: '2026-12-02T10:15:00.000Z',
  },
  {
    id: 'sub_02',
    email: 'marcus.chen@latticecloud.io',
    name: 'Marcus Chen',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_changelog'],
    attribs: { role: 'Principal Architect', plan: 'team', region: 'US-East', company: 'Lattice Cloud' },
    createdAt: '2026-07-14T14:22:00.000Z',
    updatedAt: '2026-11-29T09:10:00.000Z',
  },
  {
    id: 'sub_03',
    email: 'priya.nair@kestrel.systems',
    name: 'Priya Nair',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_founding_beta'],
    attribs: { role: 'VP Engineering', plan: 'enterprise', region: 'APAC', company: 'Kestrel Systems' },
    createdAt: '2026-07-29T07:40:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
  },
  {
    id: 'sub_04',
    email: 'jonas.lindqvist@nordicstack.se',
    name: 'Jonas Lindqvist',
    status: 'subscribed',
    listIds: ['list_eng_weekly'],
    attribs: { role: 'Systems Programmer', plan: 'free', region: 'EU-North', rust: true },
    createdAt: '2026-08-05T16:05:00.000Z',
    updatedAt: '2026-11-18T11:30:00.000Z',
  },
  {
    id: 'sub_05',
    email: 'sofia.alvarez@verbena.design',
    name: 'Sofia Alvarez',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_changelog'],
    attribs: { role: 'Design Engineer', plan: 'pro', region: 'EU-West', company: 'Verbena Studio' },
    createdAt: '2026-08-19T13:50:00.000Z',
    updatedAt: '2026-12-04T08:45:00.000Z',
  },
  {
    id: 'sub_06',
    email: 'kenji.takahashi@kanazawa.jp',
    name: 'Kenji Takahashi',
    status: 'subscribed',
    listIds: ['list_changelog', 'list_founding_beta'],
    attribs: { role: 'Tech Lead', plan: 'team', region: 'APAC', company: 'Kanazawa Soft' },
    createdAt: '2026-09-01T04:10:00.000Z',
    updatedAt: '2026-12-09T06:20:00.000Z',
  },
  {
    id: 'sub_07',
    email: 'claire.dubois@atelier-web.fr',
    name: 'Claire Dubois',
    status: 'subscribed',
    listIds: ['list_eng_weekly'],
    attribs: { role: 'Frontend Lead', plan: 'pro', region: 'EU-Central', company: 'Atelier Web' },
    createdAt: '2026-09-12T15:00:00.000Z',
    updatedAt: '2026-11-22T15:00:00.000Z',
  },
  {
    id: 'sub_08',
    email: 'david.okafor@harborpay.ng',
    name: 'David Okafor',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_changelog'],
    attribs: { role: 'Platform Engineer', plan: 'team', region: 'EMEA', company: 'HarborPay' },
    createdAt: '2026-09-25T11:18:00.000Z',
    updatedAt: '2026-12-11T09:50:00.000Z',
  },
  {
    id: 'sub_09',
    email: 'hannah.meyers@cedarworks.co',
    name: 'Hannah Meyers',
    status: 'subscribed',
    listIds: ['list_founding_beta'],
    attribs: { role: 'Founder', plan: 'pro', region: 'US-Central', cohort: 'founding-2026' },
    createdAt: '2026-10-03T18:30:00.000Z',
    updatedAt: '2026-12-12T17:12:00.000Z',
  },
  {
    id: 'sub_10',
    email: 'mateo.silva@pampadata.ar',
    name: 'Mateo Silva',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_changelog'],
    attribs: { role: 'Data Engineer', plan: 'free', region: 'LATAM', company: 'PampaData' },
    createdAt: '2026-10-16T20:05:00.000Z',
    updatedAt: '2026-12-05T14:40:00.000Z',
  },
  {
    id: 'sub_11',
    email: 'linnea.berg@fjordmetrics.no',
    name: 'Linnea Berg',
    status: 'subscribed',
    listIds: ['list_eng_weekly'],
    attribs: { role: 'Staff SRE', plan: 'team', region: 'EU-North', company: 'Fjord Metrics' },
    createdAt: '2026-10-28T09:12:00.000Z',
    updatedAt: '2026-12-06T09:12:00.000Z',
  },
  {
    id: 'sub_12',
    email: 'arjun.mehta@prismdb.in',
    name: 'Arjun Mehta',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_founding_beta'],
    attribs: { role: 'Storage Engineer', plan: 'pro', region: 'APAC', company: 'PrismDB' },
    createdAt: '2026-11-04T06:45:00.000Z',
    updatedAt: '2026-12-13T11:00:00.000Z',
  },
  {
    id: 'sub_13',
    email: 'nora.klein@bauhauscode.de',
    name: 'Nora Klein',
    status: 'subscribed',
    listIds: ['list_changelog'],
    attribs: { role: 'Product Manager', plan: 'team', region: 'EU-Central', company: 'Bauhaus Code' },
    createdAt: '2026-11-18T12:20:00.000Z',
    updatedAt: '2026-12-14T10:05:00.000Z',
  },
  {
    id: 'sub_14',
    email: 'tomasz.kowalski@balticdev.pl',
    name: 'Tomasz Kowalski',
    status: 'subscribed',
    listIds: ['list_eng_weekly', 'list_changelog'],
    attribs: { role: 'Backend Engineer', plan: 'pro', region: 'EU-East', company: 'BalticDev' },
    createdAt: '2026-12-01T14:33:00.000Z',
    updatedAt: '2026-12-16T15:20:00.000Z',
  },
  {
    id: 'sub_15',
    email: 'rachel.bennett@oldmail.example',
    name: 'Rachel Bennett',
    status: 'unsubscribed',
    listIds: ['list_eng_weekly'],
    attribs: { role: 'Engineering Manager', region: 'US-East', reason: 'digest_frequency' },
    createdAt: '2026-07-19T17:00:00.000Z',
    updatedAt: '2026-11-02T08:15:00.000Z',
  },
  {
    id: 'sub_16',
    email: 'owen.gallagher@celticops.ie',
    name: 'Owen Gallagher',
    status: 'unsubscribed',
    listIds: ['list_changelog'],
    attribs: { role: 'DevOps Lead', region: 'EU-West' },
    createdAt: '2026-08-22T10:00:00.000Z',
    updatedAt: '2026-11-25T19:40:00.000Z',
  },
  {
    id: 'sub_17',
    email: 'alex.deprecated@legacycorp.invalid',
    name: 'Alex Mercer',
    status: 'bounced',
    listIds: ['list_eng_weekly'],
    attribs: { bounce_type: 'hard', smtp_code: 550 },
    createdAt: '2026-06-30T11:00:00.000Z',
    updatedAt: '2026-10-14T03:20:00.000Z',
  },
  {
    id: 'sub_18',
    email: 'samira.expired@sunset-app.invalid',
    name: 'Samira Haddad',
    status: 'bounced',
    listIds: ['list_changelog'],
    attribs: { bounce_type: 'hard', smtp_code: 554 },
    createdAt: '2026-08-11T09:30:00.000Z',
    updatedAt: '2026-11-09T04:10:00.000Z',
  },
];

export const STARTER_CAMPAIGNS: readonly Campaign[] = [
  {
    id: 'cmp_issue_48_draft',
    name: 'Issue #48 — Local-First Sync Architecture',
    subject: 'Issue #48: Why Local-First Drafts Outlive Every Network Hiccup',
    previewText:
      'Three practical patterns for zero-latency writing studios, CRDT-free snapshots, and clean export pipelines.',
    fromEmail: 'Signal & Craft Dispatch <dispatch@signalcraft.dev>',
    status: 'draft',
    format: 'markdown',
    templateId: 'tpl_classic_clean',
    listIds: ['list_eng_weekly', 'list_founding_beta'],
    tags: ['weekly', 'architecture', 'local-first'],
    scheduledAt: null,
    sentAt: null,
    metrics: { sent: 0, opens: 0, clicks: 0, bounces: 0 },
    createdAt: '2026-12-16T09:20:00.000Z',
    updatedAt: '2026-12-18T14:40:00.000Z',
    body: `# Why Local-First Drafts Outlive Every Network Hiccup

Hi {{ .Subscriber.FirstName }},

Most publishing tools treat your browser as a thin terminal to a remote database. The moment Wi-Fi drops on a train or a VPN renegotiates, your cursor freezes and two paragraphs vanish.

In this week's issue of **Signal & Craft**, we unpack three architectural habits that make modern writing studios feel instant:

## 1. Persist every keystroke locally first
- Keep canonical working state in fast local storage with explicit schema versions.
- Treat network sync and AI assistance as **on-demand layers**, never hard gates on opening a draft.

## 2. Keep preview rendering completely isolated
> Never execute untrusted scripts inside an email preview pane. Always sanitize raw HTML and render inside an empty-attribute sandboxed iframe.

## 3. Export standard portable artifacts
Whether you send through a self-hosted **listmonk** instance or archive editions in Git, one-click \`.html\` and RFC 5322 \`.eml\` exports keep your publication independent of any single vendor.

[[Read the full architecture notes]](https://listmonk.app/docs)

---

Hit reply and tell us what publishing workflow bottleneck you want us to tackle in Issue #49.

Warmly,  
**The Signal & Craft Editorial Desk**`,
  },
  {
    id: 'cmp_dec_changelog_scheduled',
    name: 'December Release Changelog',
    subject: 'Release Notes: Faster CSV Imports, Custom Attribs & EML Export',
    previewText:
      'Everything shipped this month: RFC-4180 CSV importer, template variable previews, and dark mode polish.',
    fromEmail: 'Signal & Craft Releases <releases@signalcraft.dev>',
    status: 'scheduled',
    format: 'html',
    templateId: 'tpl_dark_tech',
    listIds: ['list_changelog'],
    tags: ['changelog', 'release'],
    scheduledAt: '2026-12-22T15:00',
    sentAt: null,
    metrics: { sent: 0, opens: 0, clicks: 0, bounces: 0 },
    createdAt: '2026-12-14T11:00:00.000Z',
    updatedAt: '2026-12-17T16:10:00.000Z',
    body: `<h1 style="margin:0 0 12px 0;font-size:22px;color:#f8fafc;">December Release Notes</h1>
<p style="margin:0 0 16px 0;color:#cbd5e1;">Hello {{ .Subscriber.FirstName }}, here is what landed in the studio this month for your team at <strong>{{ .Subscriber.Attribs.company }}</strong>:</p>
<ul style="margin:0 0 18px 0;padding-left:20px;color:#e2e8f0;">
  <li style="margin-bottom:8px;"><strong>RFC-4180 CSV Import &amp; Export</strong> — Handles quoted JSON attributes, duplicate merge modes, and instant validation reports.</li>
  <li style="margin-bottom:8px;"><strong>Split-Pane Live Email Preview</strong> — Inspect desktop (600px) and mobile (375px) layouts side by side with real merge-tag interpolation.</li>
  <li style="margin-bottom:8px;"><strong>Portable EML Export</strong> — Download complete multipart/alternative <code>.eml</code> messages ready for any mail relay.</li>
</ul>
<p style="margin:20px 0 0 0;">
  <a href="https://listmonk.app" class="button" style="display:inline-block;background:#3b82f6;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:600;">Explore full changelog</a>
</p>`,
  },
  {
    id: 'cmp_issue_47_sent',
    name: 'Issue #47 — Designing Calm Developer Tools',
    subject: 'Issue #47: Designing Calm, High-Density Developer Tools',
    previewText:
      'Why restraint, crisp typography, and zero-chrome defaults beat dashboards packed with status banners.',
    fromEmail: 'Signal & Craft Dispatch <dispatch@signalcraft.dev>',
    status: 'sent',
    format: 'markdown',
    templateId: 'tpl_editorial_digest',
    listIds: ['list_eng_weekly', 'list_founding_beta'],
    tags: ['weekly', 'design'],
    scheduledAt: null,
    sentAt: '2026-12-09T14:00:00.000Z',
    metrics: { sent: 4820, opens: 2612, clicks: 617, bounces: 18 },
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-09T14:05:00.000Z',
    body: `# Designing Calm, High-Density Developer Tools

Hi {{ .Subscriber.FirstName }},

Great developer software respects your attention budget. Instead of wrapping every view in banners, badges, and onboarding modals, calm tools let the primary workspace breathe.

## Three principles we keep returning to
1. **Density without clutter** — Align numeric KPIs in tabular numerals and keep table borders whisper-light.
2. **Progressive disclosure** — Keep optional helpers and AI editors one click away in a slide-over drawer.
3. **Predictable keyboard & export flows** — Never lock creative work inside a proprietary format.

[[Browse the design field notes]](https://listmonk.app)`,
  },
  {
    id: 'cmp_issue_46_sent',
    name: 'Issue #46 — Cutting Email HTML Payload by 60%',
    subject: 'Issue #46: How We Cut Newsletter HTML Payload by 60%',
    previewText:
      'Avoiding Gmail 102 KiB clipping with clean inline styles, semantic tables, and zero redundant wrappers.',
    fromEmail: 'Signal & Craft Dispatch <dispatch@signalcraft.dev>',
    status: 'sent',
    format: 'markdown',
    templateId: 'tpl_classic_clean',
    listIds: ['list_eng_weekly', 'list_changelog'],
    tags: ['weekly', 'email-engineering'],
    scheduledAt: null,
    sentAt: '2026-12-02T14:00:00.000Z',
    metrics: { sent: 4610, opens: 2379, clicks: 503, bounces: 22 },
    createdAt: '2026-11-28T09:15:00.000Z',
    updatedAt: '2026-12-02T14:02:00.000Z',
    body: `# How We Cut Newsletter HTML Payload by 60%

Hi {{ .Subscriber.FirstName }},

Gmail silently clips messages whose HTML exceeds **102 KiB**, hiding your footer and unsubscribe link behind a collapsed ellipsis.

By moving from bloated drag-and-drop table soup to a clean Markdown-to-HTML compiler and a minimalist 2 KiB base template, our average issue dropped from 94 KiB to **14 KiB**—and open-to-click completion rose by 11%.

- Keep inline styles concise and repeatable
- Avoid base64-embedded hero images inside HTML mail
- Always ship a clean \`text/plain\` MIME sibling in your \`.eml\` payload`,
  },
];

export const STARTER_GROWTH_HISTORY: readonly SubscriberGrowthPoint[] = [
  { month: 'Jul', totalSubscribers: 3420, newSubscribers: 310, unsubscribed: 28 },
  { month: 'Aug', totalSubscribers: 3785, newSubscribers: 402, unsubscribed: 37 },
  { month: 'Sep', totalSubscribers: 4110, newSubscribers: 364, unsubscribed: 39 },
  { month: 'Oct', totalSubscribers: 4460, newSubscribers: 392, unsubscribed: 42 },
  { month: 'Nov', totalSubscribers: 4725, newSubscribers: 318, unsubscribed: 53 },
  { month: 'Dec', totalSubscribers: 5040, newSubscribers: 356, unsubscribed: 41 },
];

export function createStarterState(): ListmonkState {
  return {
    version: 1,
    lists: STARTER_LISTS,
    subscribers: STARTER_SUBSCRIBERS,
    templates: STARTER_TEMPLATES,
    campaigns: STARTER_CAMPAIGNS,
    testSendLog: [
      {
        id: 'test_seed_01',
        campaignId: 'cmp_issue_48_draft',
        campaignName: 'Issue #48 — Local-First Sync Architecture',
        recipientEmail: 'elena.rostova@northstar.dev',
        recipientName: 'Elena Rostova',
        subject: 'Issue #48: Why Local-First Drafts Outlive Every Network Hiccup',
        simulatedAt: '2026-12-18T14:42:00.000Z',
        byteLength: 3942,
      },
    ],
    growthHistory: STARTER_GROWTH_HISTORY,
    theme: 'auto',
  };
}
