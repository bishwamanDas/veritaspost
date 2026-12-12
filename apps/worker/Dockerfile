# syntax=docker/dockerfile:1

FROM node:20-alpine AS builder
WORKDIR /app
COPY . .
RUN npm install && npm run build --workspace=@veritaspost/shared && npm run build --workspace=@veritaspost/worker && npx prisma generate --schema=apps/api/prisma/schema.prisma

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
CMD ["node", "apps/worker/dist/index.js"]
