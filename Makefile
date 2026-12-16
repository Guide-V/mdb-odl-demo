# One command for a laptop that is about to give the demo.
# The long waits live in scripts/demo.sh. This file checks the machine,
# then calls that script.

.DEFAULT_GOAL := help

ROOT := $(abspath $(dir $(lastword $(MAKEFILE_LIST))))
DEMO := $(ROOT)/scripts/demo.sh
LITE ?= 0

.PHONY: help up-local down reset status smoke kill-primary add-node prepare-oracle prepare-campaign benchmark

help:
	@printf '%s\n' \
		'make up-local      Start a ready-to-demo stack. LITE=1 starts the same stack.' \
		'make down          Stop the stack and keep the data.' \
		'make reset         Stop the stack and delete the data volumes.' \
		'make status        Containers, Oracle, connectors, and row counts.' \
		'make smoke         Run scripts/smoke-test.sh.' \
		'make kill-primary  Stop the current MongoDB primary and let the set elect another.' \
		'make add-node      Add mongo4 as a read-only member with no vote.' \
		'make prepare-oracle  Add the optional Duality view and refresh the Oracle JSON snapshot.' \
		'make prepare-campaign  Backfill synthetic billing and loyalty fields on existing profiles.' \
		'make benchmark     Run matched k6 lanes and save CSVs under bench/results.' \
		'make help          Show this list.'

up-local:
	@$(DEMO) check
	@$(DEMO) pull-oracle
	@if curl -sf --max-time 5 -H "x-api-key: odl-demo" "http://127.0.0.1:$${ODL_PORT:-3000}/api/v1/customers/CA00000020" >/dev/null; then \
		echo "The API is already answering. Leaving the running stack in place."; \
	elif [ "$(LITE)" = "1" ]; then \
		$(DEMO) up --lite; \
	else \
		$(DEMO) up; \
	fi
	@$(DEMO) ready
	@$(DEMO) demo-clean
	@printf '%s\n' \
		'' \
		'Open http://localhost:3000' \
		'Kafka UI is http://localhost:8080' \
		'Architecture keys: 1 Phase 1, 2 Phase 2, 3 Phase 3, 0 Live' \
		'Customer 360 API key: odl-demo' \
		''

down:
	@$(DEMO) down

reset:
	@$(DEMO) reset

status:
	@$(DEMO) status

kill-primary:
	@curl -sf -X POST "http://127.0.0.1:$${ODL_PORT:-3000}/api/drills/kill-primary" >/dev/null
	@echo "Primary stopped. The election timer is on When things fail."

add-node:
	@curl -sf -X POST "http://127.0.0.1:$${ODL_PORT:-3000}/api/scale/node"
	@echo

smoke:
	@$(ROOT)/scripts/smoke-test.sh

prepare-oracle:
	@docker compose exec -T api node src/prepare-campaign.js oracle

prepare-campaign:
	@docker compose exec -T api node src/prepare-campaign.js mongo

benchmark:
	@node bench/run.mjs
