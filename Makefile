.PHONY: up down logs test lint migrate

up:
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f

test:
	cd backend && pytest

lint:
	cd backend && ruff check .
	cd frontend && npm run lint

migrate:
	docker compose run --rm backend alembic upgrade head
