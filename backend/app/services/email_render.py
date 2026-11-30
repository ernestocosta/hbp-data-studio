"""Renderização dos e-mails de alerta do BP Data Studio.

Gera (assunto, texto_puro, html, imagens_inline). O HTML usa layout em tabela e
estilos inline para funcionar em Gmail/Outlook; o texto puro vai junto como
alternativa (multipart/alternative), o que também reduz a chance de cair no spam.
A logo e os gráficos do painel vão como imagens embutidas (cid:), que o
EmailNotifier anexa ao e-mail.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from html import escape

from app.notify.base import InlineImage
from app.services.dashboard_snapshot import TZ_BELEM, DashboardSnapshot, load_logo

BRAND_GREEN = "#1f7a4d"
BRAND_DARK = "#0f172a"
MUTED = "#64748b"
BORDER = "#e2e8f0"
BG = "#f1f5f9"
ALERT_RED = "#b91c1c"
ALERT_RED_BG = "#fef2f2"
OK_GREEN_BG = "#ecfdf5"
TEST_AMBER = "#b45309"
TEST_AMBER_BG = "#fffbeb"

DEFAULT_SUBJECT = "[BP Data Studio] {name}: {metric_value}"


class _SafeFormat(dict):
    """Variável desconhecida no template fica como está em vez de KeyError."""

    def __missing__(self, key: str) -> str:
        return "{" + key + "}"


@dataclass
class AlertEmailContext:
    rule_name: str
    indicator_label: str
    metric_value: float
    operator: str
    threshold_value: float
    message: str  # mensagem da regra já com variáveis trocadas
    checked_at: datetime
    dashboard_url: str | None = None
    condition_matched: bool = True
    is_test: bool = False
    created_by: str | None = None
    subject_template: str | None = None  # ex.: "[BP Data Studio] {name}: {metric_value}"
    snapshot: DashboardSnapshot | None = None
    include_logo: bool = True


def format_number(value: float) -> str:
    """3697.0 -> '3.697' ; 1234.5 -> '1.234,50' (padrão pt-BR)."""
    if float(value).is_integer():
        return f"{int(value):,}".replace(",", ".")
    return f"{value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def format_datetime(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(TZ_BELEM).strftime("%d/%m/%Y às %H:%M")


def render_subject(ctx: AlertEmailContext) -> str:
    template = ctx.subject_template or DEFAULT_SUBJECT
    subject = template.format_map(
        _SafeFormat(
            name=ctx.rule_name,
            metric_value=format_number(ctx.metric_value),
            threshold_value=format_number(ctx.threshold_value),
            operator=ctx.operator,
        )
    )
    # Cabeçalho de e-mail não aceita quebra de linha.
    subject = " ".join(subject.split())
    if not ctx.is_test or "TESTE]" in subject:
        return subject
    if "[BP Data Studio]" in subject:
        return subject.replace("[BP Data Studio]", "[BP Data Studio · TESTE]", 1)
    return f"[TESTE] {subject}"


def render_text(ctx: AlertEmailContext) -> str:
    linhas = [
        "BP Data Studio — Beneficente Portuguesa do Pará",
        "",
        "E-MAIL DE TESTE" if ctx.is_test else ("ALERTA DISPARADO" if ctx.condition_matched else "AVISO"),
        "",
        ctx.message,
        "",
        f"Regra:       {ctx.rule_name}",
        f"Indicador:   {ctx.indicator_label}",
        f"Valor atual: {format_number(ctx.metric_value)}",
        f"Condição:    {ctx.operator} {format_number(ctx.threshold_value)}",
        f"Verificado:  {format_datetime(ctx.checked_at)}",
    ]
    snap = ctx.snapshot
    if snap and snap.kpis:
        linhas += ["", snap.title.upper()]
        linhas += [f"- {k.label}: {k.value}" for k in snap.kpis]
    url = (snap.url if snap and snap.url else None) or ctx.dashboard_url
    if url:
        linhas += ["", f"Abrir painel: {url}"]
    linhas += [
        "",
        "—",
        "Mensagem automática do BP Data Studio (DTI / HBP). Não responda este e-mail.",
    ]
    if ctx.created_by:
        linhas.append(f"Alerta configurado por {ctx.created_by}.")
    return "\n".join(linhas)


def _badge(ctx: AlertEmailContext) -> tuple[str, str, str]:
    if ctx.is_test:
        return "E-MAIL DE TESTE", TEST_AMBER, TEST_AMBER_BG
    if ctx.condition_matched:
        return "ALERTA DISPARADO", ALERT_RED, ALERT_RED_BG
    return "DENTRO DO LIMITE", BRAND_GREEN, OK_GREEN_BG


def _row(label: str, value: str) -> str:
    return (
        f'<tr>'
        f'<td style="padding:8px 0;color:{MUTED};font-size:13px;width:120px;vertical-align:top;">{escape(label)}</td>'
        f'<td style="padding:8px 0;color:{BRAND_DARK};font-size:14px;font-weight:600;">{value}</td>'
        f'</tr>'
    )


def _img_tag(img: InlineImage, extra_style: str = "") -> str:
    return (
        f'<img src="cid:{escape(img.cid)}" width="{img.width}" height="{img.height}" '
        f'alt="{escape(img.alt, quote=True)}" '
        f'style="display:block;border:0;outline:none;width:{img.width}px;max-width:100%;height:auto;{extra_style}">'
    )


def _header_html(logo: InlineImage | None) -> str:
    if logo:
        marca = _img_tag(logo)
    else:
        marca = f'<div style="color:{BRAND_GREEN};font-size:20px;font-weight:800;">BP</div>'
    return f"""
    <tr>
      <td style="background:#ffffff;padding:20px 32px 16px;border-bottom:4px solid {BRAND_GREEN};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="vertical-align:middle;">{marca}</td>
            <td align="right" style="vertical-align:middle;">
              <div style="color:{BRAND_DARK};font-size:15px;font-weight:700;">BP Data Studio</div>
              <div style="color:{MUTED};font-size:12px;margin-top:2px;">DTI · Indicadores e alertas</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>"""


def _snapshot_html(snap: DashboardSnapshot) -> str:
    partes: list[str] = [
        f'<tr><td style="padding:8px 32px 0;">'
        f'<div style="border-top:1px solid {BORDER};padding-top:20px;color:{BRAND_DARK};font-size:16px;font-weight:700;">'
        f'{escape(snap.title)}</div>'
        f'<div style="color:{MUTED};font-size:12px;margin-top:2px;">Retrato do painel no momento da verificação.</div>'
        f'</td></tr>'
    ]
    for kpi in snap.kpis:
        partes.append(
            f'<tr><td style="padding:14px 32px 0;">'
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            f'style="border:1px solid {BORDER};border-left:4px solid {BRAND_GREEN};border-radius:6px;">'
            f'<tr><td style="padding:12px 16px;">'
            f'<div style="color:{MUTED};font-size:12px;">{escape(kpi.label)}</div>'
            f'<div style="color:{BRAND_DARK};font-size:22px;font-weight:700;margin-top:2px;">{escape(kpi.value)}</div>'
            f'</td></tr></table></td></tr>'
        )
    for chart in snap.charts:
        partes.append(
            f'<tr><td style="padding:18px 32px 0;">'
            f'<div style="color:{BRAND_DARK};font-size:13px;font-weight:600;margin-bottom:6px;">{escape(chart.title)}</div>'
            f'{_img_tag(chart)}'
            f'</td></tr>'
        )
    if snap.note:
        partes.append(
            f'<tr><td style="padding:10px 32px 0;color:{MUTED};font-size:11px;">{escape(snap.note)}</td></tr>'
        )
    return "\n".join(partes)


def render_html(ctx: AlertEmailContext, logo: InlineImage | None) -> str:
    badge_text, badge_color, badge_bg = _badge(ctx)
    valor = escape(format_number(ctx.metric_value))
    condicao = escape(f"{ctx.operator} {format_number(ctx.threshold_value)}")
    mensagem = escape(ctx.message).replace("\n", "<br>")
    snap = ctx.snapshot
    url_painel = (snap.url if snap and snap.url else None) or ctx.dashboard_url

    botao = ""
    if url_painel:
        url = escape(url_painel, quote=True)
        botao = (
            f'<tr><td style="padding:24px 32px 28px;">'
            f'<a href="{url}" style="display:inline-block;background:{BRAND_GREEN};color:#ffffff;'
            f'text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:6px;">'
            f'Abrir painel completo</a></td></tr>'
        )

    rodape_autor = (
        f'<br>Alerta configurado por {escape(ctx.created_by)}.' if ctx.created_by else ""
    )
    bloco_painel = _snapshot_html(snap) if snap else ""

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(render_subject(ctx))}</title>
</head>
<body style="margin:0;padding:0;background:{BG};font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">{escape(ctx.indicator_label)}: {valor} ({condicao})</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{BG};padding:24px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid {BORDER};border-radius:10px;overflow:hidden;">
    {_header_html(logo)}
    <tr>
      <td style="padding:28px 32px 8px;">
        <span style="display:inline-block;background:{badge_bg};color:{badge_color};font-size:11px;font-weight:700;letter-spacing:.6px;padding:4px 10px;border-radius:999px;">{badge_text}</span>
        <h1 style="margin:14px 0 4px;color:{BRAND_DARK};font-size:20px;line-height:1.3;">{escape(ctx.rule_name)}</h1>
        <p style="margin:0;color:{MUTED};font-size:13px;">{escape(ctx.indicator_label)}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{BG};border-radius:8px;">
          <tr>
            <td style="padding:18px 20px;">
              <div style="color:{MUTED};font-size:12px;text-transform:uppercase;letter-spacing:.6px;">Valor atual</div>
              <div style="color:{BRAND_DARK};font-size:32px;font-weight:700;line-height:1.2;margin-top:4px;">{valor}</div>
              <div style="color:{MUTED};font-size:13px;margin-top:4px;">Condição da regra: {condicao}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:4px 32px 8px;color:{BRAND_DARK};font-size:14px;line-height:1.55;">{mensagem}</td>
    </tr>
    <tr>
      <td style="padding:8px 32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid {BORDER};">
          {_row("Regra", escape(ctx.rule_name))}
          {_row("Indicador", escape(ctx.indicator_label))}
          {_row("Verificado em", escape(format_datetime(ctx.checked_at)))}
        </table>
      </td>
    </tr>
    {bloco_painel}
    {botao}
    <tr>
      <td style="padding:16px 32px;border-top:1px solid {BORDER};color:{MUTED};font-size:12px;line-height:1.5;">
        Mensagem automática do BP Data Studio. Não responda este e-mail.{rodape_autor}
      </td>
    </tr>
  </table>
</td></tr>
</table>
</body>
</html>"""


def render_alert_email(ctx: AlertEmailContext) -> tuple[str, str, str, list[InlineImage]]:
    """Retorna (assunto, texto_puro, html, imagens_inline)."""
    logo = load_logo() if ctx.include_logo else None
    images: list[InlineImage] = []
    if logo:
        images.append(logo)
    if ctx.snapshot:
        images.extend(ctx.snapshot.charts)
    return render_subject(ctx), render_text(ctx), render_html(ctx, logo), images
