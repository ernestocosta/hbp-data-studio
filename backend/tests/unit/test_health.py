from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_200_even_without_real_databases():
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    body = response.json()
    assert "postgres" in body
    assert "oracle" in body
