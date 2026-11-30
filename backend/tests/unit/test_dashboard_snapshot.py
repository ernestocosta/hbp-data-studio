from datetime import UTC, date, datetime
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.postgres.session import Base
from app.models import access, indicator, platform, push  # noqa: F401 - resolve FKs do metadata
from app.models.automation import AutomationRule
from app.notify.base import InlineImage, NotificationMessage
from app.notify.email import EmailNotifier
from app.services import automation_service, dashboard_snapshot
from app.services.dashboard_snapshot import build_snapshot, snapshot_for_metric
from app.services.email_render import AlertEmailContext, render_alert_email

PNG = b"\x89PNG\r\n\x1a\n"


def _preview(slug: str) -> dict:
    """Mesmo formato do preview do Studio (model_dump(mode="json"))."""
    meses = [date(2026, month, 1).isoformat() for month in range(1, 10)]
    if slug == "faturamento-realizado-total-provisorio":
        return {
            "columns": [{"key": "valor_faturado", "label": "Valor", "data_type": "number"}],
            "rows": [{"valor_faturado": 198837900.83}],
        }
    if slug == "faturamento-realizado-mensal-provisorio":
        return {
            "columns": [
                {"key": "competencia", "label": "Competência", "data_type": "date"},
                {"key": "valor_faturado", "label": "Valor", "data_type": "number"},
            ],
            "rows": [{"competencia": m, "valor_faturado": 15e6 + i * 1e5} for i, m in enumerate(meses)],
        }
    if slug == "faturamento-realizado-convenio-provisorio":
        return {
            "columns": [
                {"key": "nm_convenio", "label": "Convênio", "data_type": "string"},
                {"key": "valor_faturado", "label": "Valor", "data_type": "number"},
            ],
            "rows": [{"nm_convenio": f"CONV {i}", "valor_faturado": 1e6 * (i + 1)} for i in range(12)],
        }
    # Contagem: vem como "integer", não "number".
    return {
        "columns": [
            {"key": "competencia", "label": "Competência", "data_type": "date"},
            {"key": "qtd_contas", "label": "Contas", "data_type": "integer"},
        ],
        "rows": [{"competencia": m, "qtd_contas": 17000 + i} for i, m in enumerate(meses)],
    }


def test_snapshot_de_faturamento_monta_kpi_e_tres_graficos() -> None:
    snap = snapshot_for_metric("faturamento.qtd_contas", "http://SEU_SERVIDOR:8080/", _preview)

    assert snap is not None
    assert snap.url == "http://SEU_SERVIDOR:8080/faturamento"
    assert [(k.label, k.value) for k in snap.kpis] == [
        ("Faturamento realizado (total provisório)", "R$ 198.837.900,83")
    ]
    assert [c.cid for c in snap.charts] == [
        "chart-faturamento-realizado-mensal-provisorio",
        "chart-faturamento-realizado-convenio-provisorio",
        "chart-contas-faturadas-mensal-provisorio",
    ]
    assert all(c.data.startswith(PNG) and c.width == 496 for c in snap.charts)
    # set/2026 é o mês corrente na data de hoje do projeto — dado parcial.
    if datetime.now(dashboard_snapshot.TZ_BELEM).date().replace(day=1) == date(2026, 9, 1):
        assert snap.note


def test_snapshot_so_existe_para_metricas_de_faturamento() -> None:
    assert snapshot_for_metric("prontuario.qtd_critico", "http://x", _preview) is None


def test_item_com_erro_e_pulado_sem_derrubar_o_painel() -> None:
    def fetch(slug: str) -> dict:
        if slug == "faturamento-realizado-convenio-provisorio":
            raise RuntimeError("Oracle fora do ar")
        return _preview(slug)

    snap = build_snapshot("Painel", None, dashboard_snapshot.FATURAMENTO_PANEL, fetch)

    assert len(snap.kpis) == 1
    assert len(snap.charts) == 2


def test_logo_e_reduzida_para_o_email() -> None:
    logo = dashboard_snapshot.load_logo()
    assert logo is not None, "backend/app/assets/bp-logo.png ausente"
    assert logo.cid == "bp-logo" and logo.width == 150
    assert len(logo.data) < dashboard_snapshot.LOGO_PATH.stat().st_size


def test_email_com_painel_referencia_imagens_por_cid() -> None:
    snap = snapshot_for_metric("faturamento.qtd_contas", "http://h", _preview)
    subject, text, html, images = render_alert_email(
        AlertEmailContext(
            rule_name="Contas retidas",
            indicator_label="Faturamento · quantidade de contas retidas",
            metric_value=3697,
            operator=">=",
            threshold_value=0,
            message="msg",
            checked_at=datetime(2026, 9, 24, 13, 0, tzinfo=UTC),
            is_test=True,
            snapshot=snap,
        )
    )

    assert subject == "[BP Data Studio · TESTE] Contas retidas: 3.697"
    assert [i.cid for i in images][0] == "bp-logo"
    for image in images:
        assert f'src="cid:{image.cid}"' in html
    assert "Abrir painel completo" in html and 'href="http://h/faturamento"' in html
    assert "- Faturamento realizado (total provisório): R$ 198.837.900,83" in text


@patch("app.notify.email.smtplib.SMTP")
@patch("app.notify.email.get_settings")
def test_email_anexa_imagens_como_multipart_related(mock_settings, mock_smtp) -> None:
    mock_settings.return_value = MagicMock(
        smtp_host="smtp.bp.local",
        smtp_port=587,
        smtp_username="",
        smtp_password="",
        smtp_from_email="bi@exemplo.org.br",
        smtp_from_name="BP Data Studio",
        smtp_starttls=False,
        smtp_use_ssl=False,
        smtp_timeout_seconds=15,
    )
    client = MagicMock()
    client.__enter__.return_value = client
    mock_smtp.return_value = client

    result = EmailNotifier().send(
        NotificationMessage(
            title="A",
            body="texto",
            html_body='<img src="cid:bp-logo">',
            recipient="x@exemplo.org.br",
            inline_images=[InlineImage(cid="bp-logo", data=PNG, width=1, height=1, alt="")],
        )
    )

    assert result.ok is True
    sent = client.send_message.call_args.args[0]
    plain, related = sent.iter_parts()
    assert plain.get_content_type() == "text/plain"
    assert related.get_content_type() == "multipart/related"
    html_part, image_part = related.iter_parts()
    assert html_part.get_content_type() == "text/html"
    assert image_part.get_content_type() == "image/png"
    assert image_part["Content-ID"] == "<bp-logo>"
    assert image_part.get_content_disposition() == "inline"


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


@patch("app.notify.email.get_settings")
def test_regra_de_faturamento_envia_mesmo_se_o_painel_falhar(mock_settings, db, monkeypatch) -> None:
    mock_settings.return_value = MagicMock(smtp_host="", smtp_from_email="")
    monkeypatch.setitem(
        automation_service.KNOWN_METRICS,
        "faturamento.qtd_contas",
        ("Faturamento · quantidade de contas retidas", lambda: 3697.0),
    )
    # Banco de teste sem os indicadores do Studio: o painel não monta.
    rule = AutomationRule(
        name="Contas retidas",
        channel="email",
        metric_key="faturamento.qtd_contas",
        operator=">=",
        threshold_value=0,
        schedule_label="Diariamente",
        schedule_interval_minutes=1440,
        timezone="America/Sao_Paulo",
        recipients=["a@exemplo.org.br"],
        delivery_mode="text",
        message_template="Contas: {metric_value}",
        is_active=True,
        created_by="ADMIN",
    )
    db.add(rule)
    db.commit()

    result = automation_service.execute_rule(db, rule, triggered_by="ADMIN")

    assert result.deliveries[0].status == "dry_run"
    assert "Contas: 3.697" in result.deliveries[0].rendered_body
    assert "PAINEL DE FATURAMENTO" not in result.deliveries[0].rendered_body


def test_previa_troca_cid_por_data_uri() -> None:
    composed = automation_service.ComposedMessage(
        subject="s",
        body="b",
        html='<img src="cid:bp-logo">',
        images=[InlineImage(cid="bp-logo", data=PNG, width=1, height=1, alt="")],
    )
    html = automation_service.html_with_data_uris(composed)
    assert 'src="data:image/png;base64,' in html and "cid:" not in html
