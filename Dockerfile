# syntax=docker/dockerfile:1
# One Dockerfile, several targets: dev (tooling for compose-dev.yaml), server, web.

FROM node:22-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

# Development: the repository is bind-mounted and dependencies live in a volume.
FROM base AS dev

# Workspace manifests first, so dependency layers are cached across source changes.
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/schema/package.json packages/schema/
COPY packages/geometry/package.json packages/geometry/
COPY packages/core/package.json packages/core/
COPY packages/validation/package.json packages/validation/
COPY packages/db/package.json packages/db/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM manifests AS web-build
RUN pnpm install --frozen-lockfile --filter "@epsq/web..."
COPY packages packages
COPY apps/web apps/web
COPY tsconfig.json ./
RUN pnpm --filter @epsq/web build

FROM nginx:stable-alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY LICENSE /usr/share/nginx/html/epsq-license.txt
COPY THIRD_PARTY_NOTICES.md /usr/share/nginx/html/third-party-notices.md
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html

FROM manifests AS server
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --filter "@epsq/server..."
COPY packages packages
COPY apps/server apps/server
COPY LICENSE ./LICENSE
COPY THIRD_PARTY_NOTICES.md ./THIRD_PARTY_NOTICES.md
USER node
EXPOSE 4310
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4310/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/src/main.ts"]
