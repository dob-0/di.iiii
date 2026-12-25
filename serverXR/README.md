# Control Server

`serverXR` is the Node/Express backend for `di.iiii`. It runs as a Docker container behind Caddy on the production VPS (cPanel's Node.js App model is a documented fallback, not the primary path — see Deploy Notes below), serves the monitor UI, persists space and project data, and is authoritative for edit enforcement, publish state, assets, SSE, and collaborator presence.

Runtime baseline:

- package version: `0.2.0`
- Node baseline: `22.x`

## Start Here

- backend authority: spaces, projects, assets, ops, SSE, presence, and writes
- editors served: `Studio`, the node editor (`src/raw/`), and `V1` (compatibility)
- public unit: `space`
- editable document inside a space: `project`
- live public project pointer: `publishedProjectId`
- public mount path: `/serverXR`

## Mental Model

- `space`
  - the public and management unit
  - owns labels, edit settings, permanence, and published project selection
- `project`
  - the editable document inside a space
  - used by `Studio` and the node editor
- `publishedProjectId`
  - the project shown on the space's public route

Simple product split:

- `V1` uses scene state and scene ops
- `Studio` and the node editor use project documents and project ops
- the backend decides whether a space exists and whether writes are allowed

## Code Map

| Path | Role |
| --- | --- |
| `src/index.js` | app bootstrap, auth session routes, uploads, SSE wiring, and server setup |
| `src/routes/spaceRoutes.js` | space CRUD, publish state, scene endpoints, space assets |
| `src/routes/projectRoutes.js` | project CRUD, project documents, project ops, project assets |
| `src/routes/statusRoutes.js` | monitor, health, status, and release endpoints |
| `src/routes/ndiRoutes.js` | NDI video in at `/ndi` — local runtime only, built on first use |
| `src/ndi/` | the NDI lane: runtime lookup, koffi binding, forked child, ref-counted receivers |
| `src/config.js` | env loading, directory config, auth identity config, CORS setup |
| `src/authAccess.js` | auth roles, labels, and space-scope checks |
| `src/authSession.js` | signed browser session cookies |
| `src/db.js` | SQLite setup, schema migrations, prepared statement cache |
| `src/migrate.js` | first-startup JSON-to-SQLite migration from legacy file storage |
| `src/spaceStore.js` | space persistence and V1 scene storage |
| `src/projectStore.js` | project persistence and project-doc storage |
| `src/socketHandlers.js` | Socket.IO presence and cursor behavior |
| `src/jsonStore.js` | filesystem JSON helpers |

## Quick Start

```bash
cd serverXR
npm install
npm run dev
```

Production start:

```bash
cd serverXR
npm run start
```

## API Surface

Monitor and status:

- `GET /`
- `GET /api/health`
- `GET /api/events`

Agent board (operator-only: non-production + loopback, 404 otherwise — reads the local `~/.claude`):

- `GET /api/agent-board`
- `GET /api/agent-board/session/:sessionId`

AI chat (signed-in accounts only, uses the user's connected Claude key server-side; the browser never talks to Anthropic):

- `GET /api/ai/chats`
- `POST /api/ai/chats`
- `GET /api/ai/chats/:chatId`
- `PATCH /api/ai/chats/:chatId`
- `DELETE /api/ai/chats/:chatId`
- `POST /api/ai/chats/:chatId/messages` (SSE response: `accepted` / `delta` / `done` / `error`)

Local runtime lanes (a local install only — `DI_LOCAL=1`, or any non-production server;
a hosted tier answers 404, and a request from another machine 403 unless
`DI_ALLOW_LAN_DEVICES=1`). Both are built on the first request, never at boot:

- `GET /light/*` — the lighting desk (`src/lighting`, mounted ahead of the JSON parser
  so it reads its own bodies); output is OFF until switched on.
- `GET /ndi/api/summary` · `GET /ndi/api/sources` · `GET /ndi/api/stats`
- `GET /ndi/api/still?name=&w=` — one JPEG from an NDI source (504 if no frame in 3 s)
- `GET /ndi/in.mjpg?name=&w=&fps=` — `multipart/x-mixed-replace`, for an `<img>`

  NDI needs a runtime the person installed; di.iiii never ships one, and the server runs
  the same without it (`summary` then answers 200 with `available:false` and how to fix
  it). See [../docs/architecture/NDI.md](../docs/architecture/NDI.md).
  NDI® is a registered trademark of Vizrt NDI AB — <https://ndi.video>

Browser auth session:

- `GET /api/auth/session`
- `POST /api/auth/session`
- `DELETE /api/auth/session`

Space lifecycle:

- `GET /api/spaces`
- `POST /api/spaces`
- `PATCH /api/spaces/:id`
- `DELETE /api/spaces/:id`
- `POST /api/spaces/:id/touch`

Legacy V1 scene flow:

- `GET /api/spaces/:id/scene`
- `PUT /api/spaces/:id/scene`
- `GET /api/spaces/:id/ops`
- `POST /api/spaces/:id/ops`
- `GET /api/spaces/:id/events`

Space assets:

- `POST /api/spaces/:id/assets`
- `GET /api/spaces/:id/assets/:assetId`

Project flow:

- `GET /api/spaces/:spaceId/projects`
- `POST /api/spaces/:spaceId/projects`
- `GET /api/projects/:projectId`
- `PATCH /api/projects/:projectId`
- `DELETE /api/projects/:projectId`
- `GET /api/projects/:projectId/document`
- `PUT /api/projects/:projectId/document`
- `GET /api/projects/:projectId/ops`
- `POST /api/projects/:projectId/ops`
- `GET /api/projects/:projectId/events`

Project assets (content-addressed):

- `POST /api/projects/:projectId/assets` — sha256-shaped `assetId`s are verified against the file content (400 on mismatch); bytes land once per space in `spaces/<spaceId>/blobs/<sha256>`, the project keeps only an `assets/<sha256>.json` reference. Legacy uuid-style ids stay project-local.
- `PUT /api/projects/:projectId/assets/:assetId` — replication only (`di follow` carrying files): raw bytes stored **verbatim, without the EXIF scrubber**, and only if they hash to the sha256 `assetId` (422 otherwise). Sync key, internal token, or auth off; an ordinary editor gets 403. Emits no op. See `docs/architecture/SPEC_follow_files.md`.
- `GET /api/projects/:projectId/assets/:assetId` — serves a legacy project-local binary first, else the space blob (only while the project holds the reference).
- `GET /api/projects/:projectId/assets/:assetId/meta` — existence + meta probe used by client upload dedupe.
- `DELETE /api/projects/:projectId/assets/:assetId` — removes the project reference only; orphaned blobs are reclaimed by `scripts/gc-space-blobs.mjs` (dry run by default, `--apply` to delete).

Realtime presence:

- `WS <APP_BASE_PATH>/socket.io`

## Auth And Security

The short version:

- production should reject unauthenticated writes unless `REQUIRE_AUTH=false`
- browser editors should log in through `POST /api/auth/session`
- normal browser editing should use the http-only session cookie, not a compiled `VITE_API_TOKEN`
- bearer tokens still exist for automation and backward compatibility

Auth knobs:

- `API_TOKEN`
  - legacy admin token
- `ADMIN_API_TOKEN`
  - dedicated admin token when you want to keep legacy behavior separate
- `EDITOR_API_TOKEN`
  - editor-only writes without admin powers
- `VIEWER_API_TOKEN`
  - low-privilege token for future read-only/session use
- `AUTH_IDENTITIES`
  - structured role entries with optional scope and labels

Behavior rules:

- `editor` can do scene/project authoring work
- `admin` is required for space creation, publishing, settings changes, and destructive admin actions
- tokens and sessions can be limited to specific spaces
- if a space has `allowEdits=false`, mutation routes reject writes with `403`
- a space's `isPublic` lets anyone read it; a project's own `visibility: 'private'` then keeps that one project to the space's members — to anyone else every `/api/projects/:projectId…` route, the space's lists, `/api/resolve`, `/og` previews and a saved bundle behave as if it did not exist (404). Set by the space owner or an admin (`PATCH /api/projects/:projectId {"visibility":"private"}`); the published project cannot be private. See [../docs/architecture/SPEC_project_visibility.md](../docs/architecture/SPEC_project_visibility.md)

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP port the Express app listens on. | `4000` |
| `APP_BASE_PATH` | Public mount path when reverse-proxied. | `/serverXR` |
| `DATA_ROOT` | Folder where scene/project data and uploads are persisted. | `./data` |
| `SPACES_DIR` | Optional override for the spaces directory. | `<DATA_ROOT>/spaces` |
| `UPLOADS_DIR` | Optional override for uploaded assets. | `<DATA_ROOT>/uploads` |
| `SPACE_TTL_MS` | Inactivity window before temporary spaces are pruned. | `2592000000` |
| `API_TOKEN` | Legacy admin token for automation and backward-compatible write access. | _none_ |
| `ADMIN_API_TOKEN` | Optional dedicated admin token when `API_TOKEN` should stay legacy-only. | _none_ |
| `EDITOR_API_TOKEN` | Optional editor token for project/scene writes without space-management powers. | _none_ |
| `EDITOR_ALLOWED_SPACES` | Optional comma-separated editor space scope. Leave unset for all spaces. | all spaces |
| `VIEWER_API_TOKEN` | Optional low-privilege token for future read-only/session use. | _none_ |
| `AUTH_IDENTITIES` | Optional JSON array of `{ token, role, subject?, label? }` identities. | _none_ |
| `AUTH_SESSION_SECRET` | Secret used to sign browser auth sessions. Falls back to an auth token when omitted. | first configured token |
| `REQUIRE_AUTH` | Enforce token/session auth for writes. | `NODE_ENV`-aware |
| `AUTH_SESSION_TTL_MS` | Lifetime for browser edit sessions created through `/api/auth/session`. | `43200000` |
| `AUTH_SESSION_COOKIE_SECURE` | Mark edit-session cookies `Secure`. | `true` in production |
| `AUTH_SESSION_COOKIE_NAME` | Cookie name for edit sessions. | `dii_serverxr_session` |
| `CORS_ORIGINS` | Comma-separated allowlist of origins. | _none_ |
| `MAX_UPLOAD_MB` | Max asset upload size in MB. | `100` |
| `MIN_FREE_DISK_MB` | Free-disk floor below which POST/PUT/PATCH get a `507` instead of writing toward ENOSPC (`0` disables). | `512` |
| `DI_ACCESS_LOG` | `1` (or `all`) writes a request-log line for every answer. Unset, only answers with status 400 and up, and requests that got no answer, get one (`src/accessLog.js`). | errors only |
| `MOONPAY_COMMERCE_PUBLIC_KEY`, `MOONPAY_COMMERCE_SECRET_KEY` | Keys for editions (numbered copies, `src/editions/`). The buyer pays on MoonPay's page; a card is one of the ways there only if the MoonPay account has it. Without the keys the feature is off and answers `503`. | _none_ |
| `MOONPAY_COMMERCE_KEYS_FILE` | Path of a private JSON file `{"public","secret"}`, read when the two above are not both set. | _none_ |
| `MOONPAY_COMMERCE_API_URL` | Another address for the MoonPay Commerce API; https, or loopback for tests. | `https://api.hel.io` |
| `EDITIONS_CHECK_MS` | How often the server looks for edition orders whose payment is due a check (at most 5 per look; each order less often as it gets older). | `15000` |
| `EDITIONS_MOONPAY_PER_MINUTE` | The most calls to MoonPay in one minute, for orders, receipts, the checks above and saving an edition together. Receipts and the checks may use 35/60 of it, so that new orders always get through. Over it nothing is asked and an order keeps its last known state. | `60` |
| `SITE_ORIGIN` | Public origin used in the receipt address of an edition order (and the sitemap). Unset, the request's own host is used. | _none_ |
| `SHARED_ROOT` | Override for shared schema loading. Use this when the dev tier and production keep separate shared folders outside the repo. | repo-local `shared/` fallback |

Security notes:

- in production, unauthenticated writes are rejected unless `REQUIRE_AUTH=false`
- browser editors should use the http-only session flow instead of a compiled `VITE_API_TOKEN`
- bearer-token auth remains available for automation and emergency compatibility
- signed browser sessions now carry `role`, `subject`, and `label`
- `editor` access covers scene/project authoring, while `admin` is required for space creation, project deletion, space settings, publishing, and space deletion
- tokens and sessions can optionally be limited to specific spaces, and scoped credentials are rejected before they can mutate other spaces or projects
- if a space has `allowEdits=false`, scene, asset, and realtime mutations are rejected with `403`

## Runtime Contract

These values matter more than older deploy folklore:

- Docker (production + the dev tier, see Deploy Notes): `DATA_ROOT=/data` (a mounted volume;
  set in `docker-compose.yml`/`Dockerfile`), no `SHARED_ROOT` — `shared/` is baked into
  the image at `/shared` at build time and `sharedRuntime.js` resolves it there by default
- cPanel fallback only: the dev tier (paths still named `-staging`) `DATA_ROOT=/home/distudio/serverXR-staging/data` +
  `SHARED_ROOT=/home/distudio/shared-staging`; production `DATA_ROOT=/home/distudio/serverXR/data`
  + `SHARED_ROOT=/home/distudio/shared`
- `API_TOKEN` stays server-only for normal builds; browser editors create an http-only auth session when a protected write needs it
- prefer a dedicated `EDITOR_API_TOKEN` for day-to-day authoring and reserve admin tokens for space/publish management
- use `EDITOR_ALLOWED_SPACES` or scoped `AUTH_IDENTITIES` entries when an editor should only operate inside named spaces
- the app mount stays `/serverXR` in every environment
- reserve admin tokens for publish and space-management work

If `/serverXR/api/health` fails, check in this order:

1. `docker compose ps` / `docker compose logs server` (cPanel fallback: Passenger `.htaccess` inside the web-root `serverXR/` mount)
2. backend `.env`
3. `DATA_ROOT`
4. `SHARED_ROOT` (cPanel fallback only — see above)
5. then code

## Deploy Notes

Primary path — Docker on the VPS, behind Caddy; full detail in
[docs/deploy/VPS_DOCKER_DEPLOY.md](../docs/deploy/VPS_DOCKER_DEPLOY.md) and
[docs/deploy/LIVE_DEPLOY.md](../docs/deploy/LIVE_DEPLOY.md):

- a pull request merged into `dev` deploys to the dev tier (https://dev.diiii.xyz), one merged into `main` deploys to production
- built from `serverXR/Dockerfile` (`node:22-alpine`), run via `docker-compose.yml` + `docker-compose.prod.yml`
- application root inside the image: `/app`; startup: `node src/index.js`; mount: `/serverXR`

### cPanel Fallback (legacy)

Kept as a documented fallback until its hosting term expires — not the default path.

Recommended cPanel Node.js App settings:

- Node version: `22`
- application root: `serverXR` or `serverXR-staging`
- application URL: `/serverXR`
- startup file: `src/index.js`

Typical restart flow:

```bash
cd ~/serverXR
npm install --omit=dev
cloudlinux-selector restart --json --interpreter nodejs --user "$USER" --app-root serverXR
```

For the dev tier, use `~/serverXR-staging` and `--app-root serverXR-staging`.

Canonical deploy path:

- GitHub publishes prebuilt `cpanel-*` branches
- cPanel `Git Version Control` tracks those branches
- `.cpanel.yml` runs `scripts/cpanel-apply-prebuilt-release.sh`
- `/serverXR` stays owned by the cPanel Node.js App

## For Humans And AI Agents

Use these defaults:

- edit `src/routes/` when the HTTP contract changes
- edit `src/config.js`, `src/authAccess.js`, or `src/authSession.js` when auth behavior changes
- edit `src/spaceStore.js` or `src/projectStore.js` when persistence shape changes
- edit `src/socketHandlers.js` when presence or cursor behavior changes
- update this README when auth, runtime, or deploy truth changes

Avoid these mistakes:

- do not move the public mount away from `/serverXR` without an intentional deploy migration
- do not reintroduce browser-shipped tokens as the normal auth path
- do not treat V1 scene routes as the main future-facing editor contract
- do not describe the backend as optional; it is authoritative for published state and write enforcement

## Storage Notes

- scene and asset data lives under `serverXR/data/spaces/<spaceId>/`
- project data lives under `serverXR/data/spaces/<spaceId>/projects/<projectId>/`
- temporary spaces auto-prune after about 30 days unless `SPACE_TTL_MS` overrides it
- uploaded assets stream directly from the API and preserve MIME type metadata
