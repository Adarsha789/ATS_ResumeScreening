# Quick Hire developer shortcuts.
#   make dev | test | lint          local virtualenv (.venv)
#   make up | down | logs           local Docker stack (docker-compose.yml)
#   make up PROD=1                  production stack (docker-compose.prod.yml; needs ECR_IMAGE, IMAGE_TAG, .env)

PY ?= $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)
COMPOSE_FILE := $(if $(PROD),docker-compose.prod.yml,docker-compose.yml)
COMPOSE := docker compose -f $(COMPOSE_FILE)
TEST_ENV := DJANGO_TESTING=1 ENABLE_SEMANTIC=0
# Dummy values so the deploy checklist can import settings; not a real secret.
DEPLOY_CHECK_ENV := DJANGO_SECRET_KEY=deploy-check-only-0123456789abcdefghijklmnopqrstuvwxyz \
	DJANGO_DEBUG=0 DJANGO_SECURE=1 DJANGO_ALLOWED_HOSTS=hire.example.com

.PHONY: dev test lint up down logs

dev:
	DJANGO_DEBUG=1 $(PY) manage.py migrate
	DJANGO_DEBUG=1 $(PY) manage.py runserver

test:
	$(TEST_ENV) $(PY) manage.py makemigrations --check --dry-run
	$(TEST_ENV) $(PY) manage.py test tests

lint:
	$(PY) -m ruff check .
	$(DEPLOY_CHECK_ENV) $(PY) manage.py check --deploy --fail-level WARNING

up:
	$(COMPOSE) up -d $(if $(PROD),,--build)

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=200
