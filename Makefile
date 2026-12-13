# One command for a laptop that is about to give the demo.
# The long waits live in scripts/demo.sh. This file checks the machine,
# then calls that script.

.DEFAULT_GOAL := help

ROOT := $(abspath $(dir $(lastword $(MAKEFILE_LIST))))
DEMO := $(ROOT)/scripts/demo.sh
LITE ?= 0

.PHONY: help up-local down reset status smoke

help:
	@printf '%s\n' \
		'make up-local   Start a ready-to-demo stack. LITE=1 skips the promo-night load generator.' \
		'make down       Stop the stack and keep the data.' \
		'make reset      Stop the stack and delete the data volumes.' \
		'make status     Containers, Oracle, connectors, and row counts.' \
		'make smoke      Run scripts/smoke-test.sh.' \
		'make help       Show this list.'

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
		'Architecture keys: 1 Lift-only, 2 Phase 1, 3 Phase 2, 0 Live' \
		'Customer 360 API key: odl-demo' \
		''

down:
	@$(DEMO) down

reset:
	@$(DEMO) reset

status:
	@$(DEMO) status

smoke:
	@$(ROOT)/scripts/smoke-test.sh
