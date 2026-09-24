FROM node:24-bookworm-slim AS build

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY Backend ./Backend
COPY Frontend ./Frontend
COPY scripts ./scripts
COPY vitest.config.ts ./.env.example ./

RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build \
  npx prisma generate --schema Backend/prisma/schema.prisma \
  && npm run build

FROM node:24-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4318
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
RUN npm prune --omit=dev
COPY --from=build /app/dist/backend ./dist/backend
COPY --from=build /app/Backend/prisma ./Backend/prisma

EXPOSE 4318
CMD ["node", "dist/backend/Backend/src/server.js"]
