# One image for both the website and the worker; docker-compose.yml picks the command.
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# The build needs the dev dependencies, even if the platform passes NODE_ENV=production.
RUN npm ci --include=dev --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && rm -rf .next/cache

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app ./
# Next.js writes its cache here. Everything else stays read-only to the app.
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE 3100
CMD ["sh", "-c", "node scripts/setup.ts && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3100"]
