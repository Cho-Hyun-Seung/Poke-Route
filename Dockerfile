FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS web-build
ARG GOOGLE_CLIENT_ID=""
ENV VITE_GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}
COPY assets ./assets
COPY public ./public
COPY packs ./packs
COPY tools/sync-assets.mjs tools/encode-sheet.mjs ./tools/
COPY src ./src
COPY index.html tsconfig.json vite.config.ts ./
RUN npm run assets && ./node_modules/.bin/vite build

FROM nginx:1.31.11-alpine-slim AS web
RUN apk upgrade --no-cache
COPY deploy/nginx/web.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/dist /usr/share/nginx/html

FROM dependencies AS prod-dependencies
RUN npm prune --omit=dev --no-audit --no-fund

FROM cgr.dev/chainguard/wolfi-base@sha256:3a97cc2ccbb589a53d256882949da5ec51d043b5c832c8ceeea7e48c732a00ee AS api
RUN apk add --no-cache nodejs-24
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY src/core ./src/core
COPY src/config ./src/config
COPY packs ./packs
COPY tools/load-packs.ts ./tools/load-packs.ts
COPY server ./server
USER nonroot
CMD ["node", "--import", "tsx", "server/index.ts"]
