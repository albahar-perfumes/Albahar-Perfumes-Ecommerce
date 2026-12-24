FROM node:22-alpine AS client-builder
ARG VITE_SENTRY_DSN=
ARG VITE_GA4_ID=
ARG VITE_GOOGLE_ADS_ID=
ARG VITE_CLARITY_ID=
ARG VITE_META_PIXEL_ID=
ARG VITE_TIKTOK_PIXEL_ID=
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
COPY server/lib/permissions.ts server/lib/homepage.ts server/lib/menu.ts server/lib/productDocuments.ts /app/server/lib/
ARG VITE_SITE_URL=https://albaharperfumes.com
RUN npx lingui compile && npm run build

FROM node:22-alpine AS server
RUN apk add --no-cache python3 make g++ ffmpeg && ffmpeg -hide_banner -encoders | grep -q ' libx264 '
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
RUN npm run build
RUN cp db/schema.sql dist/db/schema.sql
COPY --from=client-builder /app/client/dist ./client/dist
RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "--max-http-header-size=32768", "--import", "./dist/src/instrument.js", "dist/src/index.js"]
