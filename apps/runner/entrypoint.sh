#!/bin/sh
set -e

# Start Docker daemon in background, redirect its logs to avoid noise
dockerd > /var/log/dockerd.log 2>&1 &

# Wait until Docker daemon is ready (max 30s)
i=0
until docker info > /dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "Error: dockerd failed to start within 30 seconds" >&2
    cat /var/log/dockerd.log >&2
    exit 1
  fi
  sleep 1
done

echo "dockerd ready"

# Hand off to main process; exec makes node PID 1 so it receives signals correctly
exec "$@"
