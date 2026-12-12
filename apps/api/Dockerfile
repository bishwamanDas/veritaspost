FROM node:20-alpine AS builder
WORKDIR /app
COPY . .
RUN apk add --no-cache openssl \
  && npm install \
  && npm run build -w @veritaspost/shared \
  && npx prisma generate --schema apps/api/prisma/schema.prisma \
  && npm run build -w @veritaspost/api

FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache openssl
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
EXPOSE 4000
CMD ["sh","-c","npx prisma migrate deploy --schema apps/api/prisma/schema.prisma && ./node_modules/.bin/tsx apps/api/prisma/seed.ts && node apps/api/dist/server.js"]
