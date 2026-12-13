# IQ Hire developer shortcuts.
#   make install | dev | test | e2e | lint    local Node 22 (no services needed for dev and test)
#   make up | down | logs                     local Docker stack (docker-compose.yml)
#   make up PROD=1                            production stack (docker-compose.prod.yml; needs ECR_IMAGE, IMAGE_TAG, .env)

COMPOSE_FILE := $(if $(PROD),docker-compose.prod.yml,docker-compose.yml)
COMPOSE := docker compose -f $(COMPOSE_FILE)

.PHONY: install dev test e2e lint up down logs

install:
	npm ci

dev:
	npm run dev

test:
	npm test

# Needs a Postgres you can throw away: make e2e DATABASE_URL=postgres://user:pass@localhost:5432/scratch
e2e:
	npm run test:e2e

lint:
	npm run typecheck
	npm run lint

up:
	$(COMPOSE) up -d $(if $(PROD),,--build)

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200
