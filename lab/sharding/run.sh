#!/bin/sh
set -eu
cd "$(dirname "$0")"

endpoint=${DOCKER_HOST:-}
if [ -n "${DOCKER_CONTEXT:-}" ] || [ -z "$endpoint" ]; then
  endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
fi
case "$endpoint" in
  unix://*) ;;
  *) echo "Use a local Docker context with a Unix socket." >&2; exit 1 ;;
esac

dc() { COMPOSE_DISABLE_ENV_FILE=1 docker compose -p telco-sharding-lab -f compose.yaml "$@"; }
case "${1:-run}" in
  down) dc down -v; exit ;;
  run) ;;
  *) echo "Usage: sh run.sh [run|down]" >&2; exit 1 ;;
esac

dc build client
dc up -d cfg s1 s2
dc run --rm -T client init
dc up -d router
mkdir -p results
dc run --rm -T --user "$(id -u):$(id -g)" -v "$PWD/results:/results" client compare
