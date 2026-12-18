# listmonk (Nimi App)

Local-first Newsletter & Subscriber Studio adapted from [knadh/listmonk](https://github.com/knadh/listmonk) for the Nimi App ecosystem (`managed-web` + `web`).

## Upstream Provenance

- **Upstream Repository**: https://github.com/knadh/listmonk
- **Baseline Commit**: `1c53af7`
- **License**: GNU Affero General Public License v3.0 (`LICENSE`)
- **Adaptation Scope**: Pruned upstream Go/PostgreSQL server stack and Alpine/Buefy SSR templates into a clean, local-first React 18 + TypeScript + Vite 6 + Tailwind v4 studio persisted in browser `localStorage`, preserving listmonk's minimalist publishing workflow, `#0055d4` visual identity, template variables, and adding on-demand Nimi AI editing (`editor` slot) plus passive cross-app `integration.provide` (`io.github.nimiplatform.listmonk.campaigns.v1`).

## Features

- **Dashboard**: Subscriber growth KPIs, active lists breakdown, sent/scheduled/draft campaign counts, weighted open/click rates, SVG analytics charts, and recent campaign status table.
- **Campaign Composer & Studio**: Full CRUD for Draft, Scheduled, and Sent campaigns with Subject, Preview Text, Target Lists, Template Picker, Markdown/HTML split-pane editor with XSS-safe sandboxed `<iframe sandbox="">` live preview (Desktop/Mobile toggle & live subscriber merge-tag interpolation), test-send preview simulation, and **Export Ready HTML** / **Export EML** (RFC 5322 MIME multipart/alternative).
- **Subscribers, Lists & Templates**: CRUD for Public/Private lists (Single/Double opt-in), searchable/filterable subscribers table (`Subscribed`, `Unsubscribed`, `Bounced`) with validated custom JSON attributes, RFC-4180 CSV import & export, and customizable email templates library.
- **On-Demand Nimi AI (`editor` slot)**: Slide-over AI Newsletter Editor drawer with `<nimi-model-pill slot-id="editor" />`, 1-click issue drafting from bullet outlines, 5 A/B subject + preview variants with 1-click apply, and draft tone/clarity refinement.
- **Cross-App Integration (`integration.provide`)**: Passively registers `io.github.nimiplatform.listmonk.campaigns.v1` (`campaigns.list_drafts`, `effect: 'read'`, `retryPolicy: 'none'`, `supportsCancel: false`).

## Development Scripts

```bash
pnpm install
pnpm run sync
pnpm run test
pnpm run build
pnpm run build:web
pnpm run check
pnpm run pack
```
