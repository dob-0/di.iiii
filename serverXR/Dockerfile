# Build from repo root: docker build -f serverXR/Dockerfile -t dii-server .
# Pinned by digest (audit #26): a floating tag can silently change under us on
# rebuild; re-pin deliberately (see docs/deploy/VPS_DOCKER_DEPLOY.md) rather than
# letting the base image drift. Tag kept alongside the digest for readability.
FROM node:24-alpine@sha256:a34ab6d7f6f4813f4d0c5469d74685604b962fbdbf5793a7bc7b4998ecb867c8

# Run as non-root user
RUN addgroup -S app && adduser -S app -G app

WORKDIR /app

# Install production deps first — cached unless package files change
COPY serverXR/package.json serverXR/package-lock.json ./
RUN npm ci --omit=dev

# Copy server source
COPY serverXR/src/ ./src/
COPY serverXR/public/ ./public/

# The tool behind "save this space to a file" and "open a file" -- the space
# routes spawn scripts/space-bundle.mjs, so it has to be in the image, beside
# the server as in an installed runtime. It finds the server at ./src when
# there is no serverXR/ above it. Without this line both routes answer 500 on
# every hosted tier (they did, from the day they shipped to 2026-09-17).
COPY scripts/space-bundle.mjs ./scripts/space-bundle.mjs

# The tool that moves one project into a different space (CONTRIBUTING.md,
# "Moving one project into a different space"). Nothing spawns it; it is here
# so a hosted tier can be reorganised with the image it already runs, e.g.
#   docker run --rm -v <tier>_data:/data <image> node scripts/project-move.mjs <id> --to <space> --data-root /data
# with the server container stopped.
COPY scripts/project-move.mjs ./scripts/project-move.mjs

# Bake in shared schema files (sceneSchema.cjs, projectSchema.cjs)
# sharedRuntime.js resolves these at /shared — no mount needed
COPY shared/ /shared/

# The public level of the one context, served at /ai/context with no key
# (serverXR/src/aiContext.js). /app/src is serverXR/src, so
# ../../docs/ai/public resolves to /docs/ai/public here as it does in the repo.
COPY docs/ai/public/context.md /docs/ai/public/context.md

# di Create's kinds (serverXR/src/createRoutes.js reads kinds.d, or a merged
# kinds.json beside it). /app/src is serverXR/src, so ../../services/create-gpu/kinds.d
# resolves here as in the repo. Only the JSON: the Modal app's Python stays out.
# kinds.d must hold at least one committed file, or this COPY fails the build.
COPY services/create-gpu/kinds.d/ /services/create-gpu/kinds.d/

# The wiki's articles, read by the og route for the card of each /wiki/{id}
# (serverXR/src/wikiIndex.js). Same relative path as in the repo: /app/src is
# serverXR/src, so ../../src/wiki resolves to /src/wiki here as it does there.
COPY src/wiki/wikiContent.js /src/wiki/wikiContent.js

# The public bundle of the one context: llms.txt and the /ai/*.md files
# (serverXR/src/aiPublic.js). Same relative path as in the repo: /app/src is
# serverXR/src, so ../../docs/ai/public resolves to /docs/ai/public here.
COPY docs/ai/public/ /docs/ai/public/

# Release metadata for GET /api/health -- lets a deployed host self-report
# what commit is actually running (releaseInfo.js reads this from the
# WORKDIR). Defaults are placeholders for local `docker build` without
# --build-arg; the CI workflows pass the real values.
ARG GIT_COMMIT=unknown
ARG GIT_REF=unknown
ARG DEPLOY_ENV=unknown
ARG BUILD_TIME=unknown
RUN printf '{"deployEnv":"%s","sourceRef":"%s","gitCommit":"%s","releaseId":"%s","generatedAt":"%s"}\n' \
    "${DEPLOY_ENV}" "${GIT_REF}" "${GIT_COMMIT}" "${GIT_COMMIT}" "${BUILD_TIME}" > release.json

ENV NODE_ENV=production
ENV PORT=4000
ENV APP_BASE_PATH=/serverXR
ENV DATA_ROOT=/data

# /data is the only runtime-mutable path: SQLite DB + uploaded assets
VOLUME ["/data"]

RUN mkdir -p /data && chown app:app /data

USER app

EXPOSE 4000

# node is PID 1 here. It handles SIGTERM itself (src/gracefulShutdown.js: stop
# accepting, checkpoint + close SQLite, exit 0, hard stop at 10 s), so the stop
# signal is named and compose gives it room. Zombie reaping for the processes the
# server spawns comes from `init: true` in the compose files (Docker's bundled
# tini), which keeps the image free of an unpinned apk package.
STOPSIGNAL SIGTERM

CMD ["node", "src/index.js"]
