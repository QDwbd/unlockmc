# syntax=docker/dockerfile:1

# ---- Build stage: Node 20 + npm ci ----
FROM node:20.19.5-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build

# ---- Runtime stage: pinned nginx, non-root, SPA + security headers ----
FROM nginx:1.27.4-alpine

LABEL org.opencontainers.image.title="Unlock Music"
LABEL org.opencontainers.image.description="Unlock encrypted music file in browser"
LABEL org.opencontainers.image.authors="QDwbd"
LABEL org.opencontainers.image.source="https://github.com/QDwbd/unlockmc"
LABEL org.opencontainers.image.licenses="MIT"
LABEL maintainer="QDwbd"

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

# nginx:alpine ships a non-root `nginx` user; run as it and drop default root-owned
# cache/tmp dirs to ones it can write.
RUN chown -R nginx:nginx /usr/share/nginx/html /var/cache/nginx /var/log/nginx \
    && touch /var/run/nginx.pid \
    && chown nginx:nginx /var/run/nginx.pid

USER nginx
EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
