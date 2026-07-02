#!/bin/bash
# ===========================================
# Cyclops AIO Entrypoint
# ===========================================
# 1. Load configuration → generate /etc/cyclops/env
# 2. Start PostgreSQL, wait until ready
# 3. Run database migrations
# 4. Optionally seed applications
# 5. Launch runit to start all services
# ===========================================

set -e

log() { echo "[aio:entrypoint] $*"; }

# ── Locate PostgreSQL binaries (versioned path on Debian) ────────────────────

PG_BIN=$(dirname "$(find /usr/lib/postgresql -name pg_ctl -type f 2>/dev/null | head -1)")
if [ -z "$PG_BIN" ]; then
  log "ERROR: pg_ctl not found"
  exit 1
fi
export PATH="${PG_BIN}:${PATH}"
log "PostgreSQL binaries at ${PG_BIN}"

# ── Generate environment file from YAML config ───────────────────────────────

log "Loading configuration..."
node /app/aio/dist/index.js

# Source the generated env file so this script can use the values.
# Skip variables that are already set in the current environment —
# docker run -e / compose environment takes precedence over config file.
if [ -f /etc/cyclops/env ]; then
  _env_filtered=$(mktemp)
  while IFS= read -r _line; do
    if [[ "$_line" =~ ^[[:space:]]*export[[:space:]]+([A-Za-z_][A-Za-z0-9_]*)= ]]; then
      _var_name="${BASH_REMATCH[1]}"
      # ${!_var_name+x} expands to 'x' if the var is set (even to empty),
      # expands to empty if the var is truly unset.
      if [ -z "${!_var_name+x}" ]; then
        printf '%s\n' "$_line" >> "$_env_filtered"
      fi
    else
      printf '%s\n' "$_line" >> "$_env_filtered"
    fi
  done < /etc/cyclops/env

  # shellcheck disable=SC1090
  source "$_env_filtered"

  # Overwrite original env file with filtered version so that runit
  # services (admin, runner, etc.) also respect docker-compose overrides.
  mv "$_env_filtered" /etc/cyclops/env
fi

# ── PostgreSQL initialization ────────────────────────────────────────────────

# Default to embedded unless explicitly set to false
if [ "${CYCLOPS_DATABASE_EMBEDDED:-true}" != "false" ]; then

PGDATA="${PGDATA:-/var/lib/cyclops/data/postgresql}"
mkdir -p "$PGDATA"

log "Starting PostgreSQL (embedded)..."

# Initialize PG data directory if needed (handled by service/run too,
# but we need PG ready before runit starts, so we do it here first)
pg_ctl_start() {
  mkdir -p /var/run/postgresql
  chown -R postgres:postgres "$PGDATA" /var/run/postgresql /var/log/cyclops

  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    log "Initializing PostgreSQL data directory..."
    runuser -u postgres -- pg_ctl initdb -D "$PGDATA" -o "--username=postgres --auth=trust" >/dev/null

    echo "local all all trust" > "$PGDATA/pg_hba.conf"
    echo "host all all 127.0.0.1/32 trust" >> "$PGDATA/pg_hba.conf"
    echo "host all all ::1/128 trust" >> "$PGDATA/pg_hba.conf"

    # Conservative defaults for embedded mode
    cat >> "$PGDATA/postgresql.conf" <<'PGCONF'
shared_buffers = 128MB
max_connections = 20
listen_addresses = '127.0.0.1'
unix_socket_directories = '/var/run/postgresql'
PGCONF
  fi

  runuser -u postgres -- pg_ctl -D "$PGDATA" -l /var/log/cyclops/postgresql.log start \
    -o "-c listen_addresses=127.0.0.1 -c unix_socket_directories=/var/run/postgresql"
}

pg_ctl_start

# Wait for PostgreSQL to be ready
log "Waiting for PostgreSQL to be ready..."
RETRIES=30
until pg_isready -h 127.0.0.1 -p 5432 -q 2>/dev/null; do
  RETRIES=$((RETRIES - 1))
  if [ "$RETRIES" -le 0 ]; then
    log "ERROR: PostgreSQL did not become ready in time"
    exit 1
  fi
  sleep 1
done
log "PostgreSQL is ready."

# ── Database migrations ──────────────────────────────────────────────────────

log "Running database migrations..."
cd /app/packages/db

# Ensure DATABASE_URL is available (use default for embedded)
DATABASE_URL="${DATABASE_URL:-postgresql://postgres:123456@127.0.0.1:5432/cyclops-local?schema=public}"

# Create database if not exists (extract db name from URL)
DB_NAME=$(echo "$DATABASE_URL" | sed -n 's|.*/\([^/?]*\).*|\1|p')
log "Ensuring database '$DB_NAME' exists..."
runuser -u postgres -- ${PG_BIN}/createdb "$DB_NAME" 2>/dev/null || true

DATABASE_URL="$DATABASE_URL" prisma db push

log "Database schema synchronized."

# ── Seed applications (optional) ─────────────────────────────────────────────

if [ "${SEED_APPLICATIONS_ENABLED:-false}" = "true" ]; then
  SEED_CONFIG="${SEED_APPLICATIONS_CONFIG_PATH:-/etc/cyclops/app.config.json}"

  if [ -f "$SEED_CONFIG" ]; then
    log "Seeding applications from $SEED_CONFIG..."

    cd /app/packages/db
    DATABASE_URL="$DATABASE_URL" node -e "
      const fs = require('fs');
      const apps = JSON.parse(fs.readFileSync('$SEED_CONFIG', 'utf8'));
      // Run seed via Prisma
      const { PrismaClient } = require('./generated/client');
      const db = new PrismaClient();
      (async () => {
        for (const app of Array.isArray(apps) ? apps : apps.applications || []) {
          await db.application.upsert({
            where: { id: app.id },
            create: app,
            update: app,
          });
          console.log('[seed] Upserted application:', app.id);
        }
        await db.\$disconnect();
      })().catch(e => { console.error(e); process.exit(1); });
    "

    log "Seed complete."
  else
    log "Seed config not found at $SEED_CONFIG, skipping."
  fi
fi

# ── Stop the standalone PG so runit can take over ────────────────────────────

log "Handing PostgreSQL over to runit..."
runuser -u postgres -- pg_ctl -D "$PGDATA" stop -m fast

else
  log "Using external database, skipping embedded PostgreSQL."
fi

# ── Disable embedded services that are not needed ─────────────────────────────

if [ "${CYCLOPS_DATABASE_EMBEDDED:-true}" = "false" ]; then
  log "Removing embedded PostgreSQL service..."
  rm -rf /etc/service/postgres
fi

if [ "${CYCLOPS_REDIS_EMBEDDED:-true}" = "false" ]; then
  log "Removing embedded Redis service..."
  rm -rf /etc/service/redis
fi

# ── Launch runit ─────────────────────────────────────────────────────────────

log "Starting runit supervisor..."
exec runsvdir /etc/service
