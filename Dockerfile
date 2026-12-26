# syntax=docker/dockerfile:1
# ایمیج تولید مستقل (Next.js standalone) با کاربر غیر root.
# ساخت:   docker build -t tazmin-web .
# اجرا:   docker compose up -d      (یا با DATABASE_URL/BETTER_AUTH_SECRET خودتان)

# ────────────────────── پایه ──────────────────────
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.34.3 --activate

# ────────────────────── وابستگی‌ها ──────────────────────
FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile

# ────────────────────── ساخت ──────────────────────
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# خروجی مستقل: node_modules فقط شامل فایل‌های واقعاً استفاده‌شده در زمان اجرا
ENV NEXT_OUTPUT=standalone
RUN pnpm build

# ────────────────────── زمان اجرا ──────────────────────
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

# فایل‌های استاتیک و عمومی در خروجی standalone کپی نمی‌شوند و باید جداگانه اضافه شوند
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# مهاجرت‌ها در راه‌اندازی اجرا می‌شوند
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/drizzle ./drizzle

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# اول مهاجرت (ایمن برای اجرای مجدد)، بعد سرویس
CMD ["sh", "-c", "node scripts/migrate.mjs && node server.js"]
