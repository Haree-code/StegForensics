FROM node:22-bookworm-slim AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY migrations ./migrations
RUN npm run build

FROM node:22-bookworm-slim AS runner

RUN apt-get update && apt-get install -y --no-install-recommends \
    file \
    binutils \
    libimage-exiftool-perl \
    pngcheck \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 1001 stego && useradd --uid 1001 --gid 1001 --create-home stego

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations

RUN mkdir -p /app/uploads && chown -R stego:stego /app

USER stego
ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "-c", "node dist/db/migrate.js && node dist/server.js"]
