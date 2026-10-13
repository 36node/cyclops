# ===========================================
# Cyclops AIO (All-in-One) Dockerfile
# Bundles PostgreSQL, Redis, Admin, Runner
# Managed by runit supervisor
# ===========================================

FROM harbor-sh.haivivi.cn/common/node:22-bookworm-slim AS base

# ── System dependencies ──────────────────────────────────────────────────────

RUN apt-get update && apt-get install -y --no-install-recommends \
    # PostgreSQL
    postgresql postgresql-client \
    # Redis
    redis-server \
    # Docker CLI (for runner image operations)
    docker.io \
    # Supervisor
    runit runit-helper \
    # Runtime utilities
    curl ca-certificates \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

# ── Create directory structure ───────────────────────────────────────────────

RUN mkdir -p \
    /etc/service \
    /etc/cyclops \
    /var/lib/cyclops/data/postgresql \
    /var/lib/cyclops/data/redis \
    /var/log/cyclops \
    /app

# ── Runit services ───────────────────────────────────────────────────────────

COPY apps/aio/service/postgres /etc/service/postgres
COPY apps/aio/service/redis /etc/service/redis
COPY apps/aio/service/admin /etc/service/admin
COPY apps/aio/service/runner /etc/service/runner

RUN for svc in postgres redis admin runner; do \
      chmod +x "/etc/service/$svc/run" && \
      mkdir -p "/etc/service/$svc/log" "/var/log/cyclops/$svc" && \
      printf '#!/bin/bash\nexec svlogd -tt /var/log/cyclops/%s\n' "$svc" > "/etc/service/$svc/log/run" && \
      chmod +x "/etc/service/$svc/log/run"; \
    done

# ── Copy application artifacts ───────────────────────────────────────────────
# Requires CI to build admin and runner first.

# Admin (Next.js standalone)
COPY apps/admin/.next/standalone /app/admin
COPY apps/admin/.next/static /app/admin/apps/admin/.next/static
COPY apps/admin/data /app/admin/apps/admin/data

# Runner (tsup dist)
COPY apps/runner/dist /app/runner/dist
COPY apps/runner/package.json /app/runner/package.json
COPY packages/db/generated /app/runner/packages/db/generated

# DB package (for migrate/seed at runtime)
COPY packages/db /app/packages/db
COPY packages/db/generated /app/packages/db/generated

# Install prisma CLI globally for runtime migrations
RUN npm install -g prisma@7

# Install DB package production dependencies (dotenv, pg, etc.)
# Temporarily hide package.json so npm doesn't choke on pnpm workspace:* protocol
RUN cd /app/packages/db && \
    mv package.json package.json.bak && \
    npm install dotenv pg @prisma/client@7.3.0 @prisma/adapter-pg@7.3.0 zod prisma@7.3.0 && \
    mv package.json.bak package.json

# AIO config loader
COPY apps/aio/dist /app/aio/dist

# ── Entrypoint ───────────────────────────────────────────────────────────────

COPY apps/aio/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

# ── Environment ──────────────────────────────────────────────────────────────

# PostgreSQL tools are in a versioned directory on Debian
ENV PATH="/usr/lib/postgresql/16/bin:${PATH}"

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV __NEXT_PROCESSED_ENV=true

# Data persistence paths
ENV PGDATA=/var/lib/cyclops/data/postgresql
ENV REDIS_DATA_DIR=/var/lib/cyclops/data/redis

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
    CMD curl -sf http://127.0.0.1:3000/health || exit 1

ENTRYPOINT ["/docker-entrypoint.sh"]
