# listmonk — Real listmonk Newsletter & Mailing-List Companion

listmonk for Nimi Desktop is a **Real listmonk Newsletter & Mailing-List Companion** that connects directly to your own self-hosted listmonk instance (`http://` on LAN/loopback or `https://` over the internet) via the official listmonk REST API (`/api/*`) using HTTP API Token (`Authorization: token <username>:<token>`) or HTTP Basic authentication. It does **not** bundle a Go backend, PostgreSQL database, or SMTP mail server, and ships zero fake demo subscribers, lists, or campaigns.

For safety, this companion is strictly **read + campaign draft management only**: you can inspect live campaigns, mailing lists, templates, and paginated subscriber summaries, and create or edit `draft` newsletter campaigns on your server—while starting a live mass email dispatch (`PUT /api/campaigns/{id}/status`) or mutating subscriber lists is blocked by the companion proxy and remains under your explicit review inside listmonk's own admin web console.

## First Steps

1. **Create an API User in Your listmonk Server** — Sign in to your self-hosted listmonk admin UI, open **Users → API Users**, create an API user with campaign/list/template read and campaign draft management permissions, and copy the **Username** and **API Token**.
2. **Connect to Your listmonk Server** — Enter your listmonk server URL (for example, `http://127.0.0.1:9000`, `http://192.168.1.50:9000`, or `https://newsletter.example.com`), your API Username, and your API Token. Click **Test Connection** to verify live server health (`GET /api/health`) and instance configuration (`GET /api/config`), then click **Connect & Save**.
3. **Inspect Live Lists, Campaigns, Templates & Draft New Issues** — Browse real campaigns (`GET /api/campaigns`), mailing lists with live subscriber counts (`GET /api/lists`), reusable templates (`GET /api/templates`), and paginated read-only subscriber summaries (`GET /api/subscribers`). Create (`POST /api/campaigns`) or refine (`PUT /api/campaigns/{id}`) real `draft` campaigns with Markdown/HTML editing and a sandboxed live preview, then open your listmonk admin UI whenever you are ready to test-send or start mass delivery.
4. **Switch or Disconnect Anytime** — Click **Switch Server** or **Disconnect** in the sidebar to delete the saved server credentials and immediately revoke the proxy origin allowlist.

## On-Demand Newsletter Editor Copilot (`Alt+L`)

Press **`Alt+L`** or click **AI Editor** while connected to open the on-demand Nimi AI assistant powered by the required `editor` (`text.generate`) model slot:

- **Subject A/B Lab** — Generates 5 distinct A/B subject lines and editorial angles grounded in your active draft campaign, target list names and aggregate audience counts, and recent campaign subjects.
- **Draft Newsletter Issue** — Writes a complete Markdown or HTML newsletter draft from your bullet outline or brief, aligned with your real listmonk lists and past campaign cadence.
- **Campaign Structure Review** — Reviews clarity, pacing, CTA placement, and subject-body alignment for the active draft against recent campaigns on your server.

**Advisory & Privacy Guardrails:**
- Subscriber email addresses and individual subscriber records are **never** included in AI prompts; only aggregate list counts, list descriptions, and campaign metadata/drafts are provided, and any incidental email address pattern is redacted before prompting.
- AI output is strictly advisory: clicking **Insert Body into Draft** or **Apply Subject Line** populates the local draft editor for your review, never auto-saves without your explicit **Save Draft** click, and can never trigger campaign delivery.
- If Nimi Runtime is not connected or the `editor` slot is not configured yet, triggering the AI Editor guides you to Nimi Center while leaving your listmonk server session and open draft untouched.

## Cross-App Newsletter Integration

When connected to Nimi Runtime, listmonk Companion registers `io.github.nimiplatform.listmonk.newsletter.v1` backed live by your connected listmonk server:

- `newsletter.list_campaigns` (`read`) — Reads live campaign summaries (status, subject, lists, delivery/open/click stats; no subscriber PII) via `GET /api/campaigns`.
- `newsletter.list_audiences` (`read`) — Reads live mailing list metadata and aggregate subscriber counts via `GET /api/lists` (strictly zero subscriber email PII).
- `newsletter.create_draft` (`write`) — Creates a `draft` regular newsletter campaign via `POST /api/campaigns` (rejects `send_at` scheduling and any non-draft status; never sends mail).

All operations fail closed when no listmonk server is connected or when inputs are invalid.

## Data Handling, Network & Storage

- **Direct Server Traffic via Scoped Main-Process Proxy** — All listmonk API requests pass through an Electron main-process proxy restricted strictly to your configured listmonk server origin. Credentials (`Authorization: token <username>:<token>` or `Basic`) are injected solely in the main process (client-supplied `Authorization` and `Cookie` headers are never forwarded) and never exposed to renderer storage. Unconfigured hosts, cloud metadata endpoints, path traversal or percent-encoded obfuscation, campaign dispatch transitions (`/api/campaigns/{id}/status`, `/api/campaigns/{id}/test`, `/api/tx`), subscriber/list mutations, non-draft or non-regular/non-email campaign writes, and cross-origin redirects carrying request bodies (`307`/`308` POST/PUT) are rejected (`403`/`400`, zero bytes forwarded). Credential headers (`Authorization`, `Cookie`) are stripped on any bodyless cross-origin redirect.
- **Local App Storage** — Connection settings and the proxy origin allowlist are stored under your Nimi Host Electron `userData` directory in `listmonk-companion/connection.json` (API token encrypted with Electron `safeStorage`; never persisted to disk in plaintext—when OS encryption is unavailable, the token is kept in memory for the current session only and requires reconnecting on next launch) and `listmonk-companion/proxy-allowlist.json`.
- **Zero Telemetry** — listmonk Companion collects no analytics or crash telemetry.

## Limitations

- This app is a native desktop companion client and **does not bundle a listmonk server, PostgreSQL database, or SMTP relay**; you must run or have access to an existing self-hosted listmonk instance.
- By design, starting or scheduling mass email delivery (`PUT /api/campaigns/{id}/status`), sending test emails, and mutating subscribers/lists/templates are disabled in this companion and must be performed directly in your listmonk admin web console.
- Drafts saved to your listmonk server do not automatically insert an AI provenance notice; always review AI-assisted copy before publishing in listmonk.

## Help & Upstream Project

- listmonk Nimi Companion issues: [Nimi Issues](https://github.com/nimiplatform/nimi/issues)
- Upstream listmonk project (AGPL-3.0-or-later): https://github.com/knadh/listmonk
- Official listmonk API documentation: https://listmonk.app/docs/apis/apis/
