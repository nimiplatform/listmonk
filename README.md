> **Independent Nimi adaptation** of [knadh/listmonk](https://github.com/knadh/listmonk)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# listmonk — Real listmonk Newsletter & Mailing-List Companion (Nimi Native Desktop App)

Real **listmonk Newsletter & Mailing-List Companion** (`native` Electron carrier) adapted for Nimi Desktop (AGPL-3.0-or-later License). Connects directly to your own self-hosted listmonk server (`http://` on LAN/loopback or `https://` remote) via the official listmonk REST API (`/api/*`, HTTP `token` / `Basic` authentication) through a scoped main-process proxy. No bundled Go/PostgreSQL/SMTP stack and zero fake/simulated subscriber or campaign data.

## Features

- **Real listmonk REST API Companion**: Connect via Server URL + API Username + API Token (`GET /api/health` & `GET /api/config`), inspect live Campaigns (`GET /api/campaigns`, `GET /api/campaigns/{id}`), create & update real `draft` newsletter campaigns (`POST /api/campaigns`, `PUT /api/campaigns/{id}`), inspect Mailing Lists with live aggregate counts (`GET /api/lists`), browse Templates (`GET /api/templates`) and instance stats (`GET /api/dashboard/counts`), and view paginated read-only Subscriber summaries (`GET /api/subscribers`).
- **Draft-Only Safety Posture & Scoped Main-Process Proxy Security**:
  - Persists credentials inside `userData/listmonk-companion/` strictly using Electron `safeStorage` encryption (never written to disk in plaintext; falls back to in-memory session-only mode when OS encryption is unavailable, and never exposes tokens to the renderer).
  - Strictly restricts traffic to the user-configured listmonk server origin, blocking cloud metadata/link-local hosts and unconfigured origins (`403`).
  - Blocks campaign dispatch/status transitions (`PUT /api/campaigns/{id}/status`), test/transactional sends (`/api/campaigns/{id}/test`, `/api/tx`), non-draft `status`/`send_at` payloads, and subscriber/list/template mutations (`403`) so mass email delivery always stays inside listmonk's own admin UI.
  - Fails closed (`403`, 0 bytes forwarded) on cross-origin redirects carrying a request body (`307`/`308`), and strips `Authorization`/`Cookie` headers on bodyless cross-origin redirects.
- **On-Demand Newsletter Editor Copilot (`Alt+L`, `editor` slot)**: Grounded A/B subject-line brainstorming, Markdown/HTML issue drafting, and past-campaign structure review using live listmonk lists and campaign drafts (strictly excludes raw subscriber email PII; advisory/draft-only).
- **Cross-App Newsletter Integration (`io.github.nimiplatform.listmonk.newsletter.v1`)**: Exposes live listmonk-backed operations (`newsletter.list_campaigns`, `newsletter.list_audiences` with zero subscriber PII, and draft-only `newsletter.create_draft`), failing closed when disconnected or given invalid inputs.

## Upstream Attribution & Baseline

- **Upstream repository**: https://github.com/knadh/listmonk
- **Baseline commit**: `1c53af7`
- **Upstream owner & license**: Kailash Nadh and listmonk contributors, licensed under **AGPL-3.0-or-later** (preserved in [`LICENSE`](./LICENSE)).

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:electron
pnpm exec nimi-app check
```

## License

AGPL-3.0-or-later — see [`LICENSE`](./LICENSE).
