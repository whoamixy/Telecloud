FROM node:22-bookworm-slim

# FFmpeg powers the quality engine; temp files are deleted after every job.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NODE_ENV=production
# DATABASE_URL is only needed at runtime; a placeholder lets `next build` collect route metadata.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm run build

# Default port when $PORT is not injected by the platform.
EXPOSE 3000
# Apply schema (index tables) then start. The index is rebuildable from Telegram at any time.
# Follow $PORT when the platform injects one (Railway sets it to the domain's
# target port), so the listener and the proxy can never drift apart; default 3000.
CMD ["sh", "-c", "npx drizzle-kit push --force && npm run start -- -H 0.0.0.0 -p ${PORT:-3000}"]
