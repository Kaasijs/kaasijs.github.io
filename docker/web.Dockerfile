# syntax=docker/dockerfile:1
# The site: a static build served by Caddy. Build from the project root:  docker build -f docker/web.Dockerfile -t kaasijs-web .
# The api address is baked in from .env.production, or  --build-arg VITE_API_URL=https://api.example.com
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
ARG VITE_API_URL
COPY . .
RUN if [ -z "$VITE_API_URL" ]; then unset VITE_API_URL; fi; npm run build

FROM caddy:2-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
USER 65534
EXPOSE 5000
