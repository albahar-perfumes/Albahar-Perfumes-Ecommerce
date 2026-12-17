FROM node:22-alpine AS client-builder
ARG VITE_DELIVERY_FEE=0
ARG VITE_WHATSAPP_NUMBER=965XXXXXXXX
ARG VITE_SENTRY_DSN=
ARG VITE_GA4_ID=
ARG VITE_CLARITY_ID=
ARG VITE_META_PIXEL_ID=
ENV VITE_DELIVERY_FEE=$VITE_DELIVERY_FEE VITE_WHATSAPP_NUMBER=$VITE_WHATSAPP_NUMBER VITE_SENTRY_DSN=$VITE_SENTRY_DSN VITE_GA4_ID=$VITE_GA4_ID VITE_CLARITY_ID=$VITE_CLARITY_ID VITE_META_PIXEL_ID=$VITE_META_PIXEL_ID
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
ARG VITE_SITE_URL=https://albaharperfumes.com
RUN npx lingui compile && npm run build

FROM node:22-alpine AS server
RUN apk add --no-cache python3 make g++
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
