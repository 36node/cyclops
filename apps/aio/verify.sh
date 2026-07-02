#!/bin/bash
set -e

CONTAINER="cyclops-aio"

echo "=== 1. Container status ==="
docker ps --filter "name=$CONTAINER" --format "{{.Status}}"

echo ""
echo "=== 2. Processes ==="
docker exec "$CONTAINER" sh -c 'cat /proc/[0-9]*/comm 2>/dev/null | sort -u | grep -E "postgres|redis|node|runsv"'

echo ""
echo "=== 3. PostgreSQL ==="
docker exec "$CONTAINER" pg_isready

echo ""
echo "=== 4. Redis ==="
docker exec "$CONTAINER" redis-cli ping

echo ""
echo "=== 5. Admin health ==="
curl -sf http://localhost:3000/health && echo "OK"

echo ""
echo "=== 6. runit services ==="
docker exec "$CONTAINER" bash -c 'for d in /etc/service/*; do sv status "$d"; done'

echo ""
echo "=== All checks passed ==="
