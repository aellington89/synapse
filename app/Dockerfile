# Synapse's images, after finance-stack's (finance-stack/app/Dockerfile): `migrate` for the
# migrate service and `runner` for the app, from shared `deps` and `build` stages. The build
# context is app/, so everything an image needs lives under it.

# --- Dependencies ---
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# --- Migration job (the `migrate` service) ---
# psql and drizzle-kit, and no Next.js build. It runs app/scripts/migrate.sh, which finds its SQL
# and drizzle.config.ts from its own path, as it does in CI and a checkout. Alpine has no
# postgresql19-client yet, and psql 18 runs migrate.sh's SQL on a Postgres 19 server: move to
# 19's client when Alpine carries it.
FROM node:26-alpine AS migrate
WORKDIR /app
RUN apk add --no-cache bash postgresql18-client
COPY --from=deps /app/node_modules ./node_modules
COPY package.json drizzle.config.ts ./
COPY drizzle ./drizzle
COPY scripts ./scripts
USER node
ENTRYPOINT ["bash", "/app/scripts/migrate.sh"]

# --- Build (Next.js, output: "standalone") ---
FROM node:26-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The app has no public/ yet. The runner copies it, so a later favicon needs no change here.
RUN mkdir -p public && npm run build

# --- App (the `app` service) ---
# The standalone server and the packages it traces, with no source, dev dependencies, or npm.
FROM node:26-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# All interfaces inside the container. Compose publishes the port on 127.0.0.1 only.
ENV HOSTNAME=0.0.0.0
ENV PORT=3002
# `node server.js` never installs or runs a package, so npm and npx would only give someone with
# a shell here a way to fetch more code (finance-stack #131). Node 26 images have no yarn or
# corepack.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=build /app/public ./public
# Owned by node, because the server writes its cache under .next at runtime.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3002
CMD ["node", "server.js"]
