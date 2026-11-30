"""Mensagens de alerta para apps de conversa (Telegram e WhatsApp).

Reaproveitam o contexto do e-mail (AlertEmailContext) — mesmas variáveis e o
mesmo painel. O Telegram usa parse_mode=HTML, que só aceita um punhado de tags
(b, i, a, code, pre); os gráficos vão depois, num sendMediaGroup. O WhatsApp
usa a marcação própria (*negrito*, _itálico_) e não tem link clicável com texto;
os gráficos vão depois do texto, um por imagem (via n8n + WAHA).
"""

import re
from html import escape, unescape

from app.services.email_render import AlertEmailContext, format_datetime, format_number

_TAG = re.compile(r"<[^>]+>")


def render_telegram(ctx: AlertEmailContext) -> tuple[str, str]:
    """(html pro Telegram, texto puro pro histórico)."""
    if ctx.is_test:
        cabecalho = "🧪 <b>TESTE</b> · "
    elif ctx.condition_matched:
        cabecalho = "⚠️ "
    else:
        cabecalho = "ℹ️ "
    linhas = [
        f"{cabecalho}<b>{escape(ctx.rule_name)}</b>",
        f"<i>{escape(ctx.indicator_label)}</i>",
        "",
        f"<b>Valor atual:</b> {escape(format_number(ctx.metric_value))}",
        f"<b>Condição:</b> {escape(ctx.operator)} {escape(format_number(ctx.threshold_value))}",
        f"<b>Verificado em:</b> {escape(format_datetime(ctx.checked_at))}",
        "",
        escape(ctx.message),
    ]
    snap = ctx.snapshot
    if snap and snap.kpis:
        linhas += ["", f"📊 <b>{escape(snap.title)}</b>"]
        linhas += [f"• {escape(k.label)}: <b>{escape(k.value)}</b>" for k in snap.kpis]
    url = (snap.url if snap and snap.url else None) or ctx.dashboard_url
    if url:
        linhas += ["", f'<a href="{escape(url, quote=True)}">Abrir painel completo</a>']
    html = "\n".join(linhas)
    return html, unescape(_TAG.sub("", html))


def render_whatsapp(ctx: AlertEmailContext) -> tuple[str, str]:
    """(título, corpo). Os notifiers de WhatsApp montam "*título*\ncorpo", então
    o nome da regra não se repete aqui."""
    titulo = f"🧪 TESTE · {ctx.rule_name}" if ctx.is_test else f"⚠️ {ctx.rule_name}"
    linhas = [
        f"_{ctx.indicator_label}_",
        "",
        f"*Valor atual:* {format_number(ctx.metric_value)}",
        f"*Condição:* {ctx.operator} {format_number(ctx.threshold_value)}",
        f"*Verificado em:* {format_datetime(ctx.checked_at)}",
        "",
        ctx.message,
    ]
    snap = ctx.snapshot
    if snap and snap.kpis:
        linhas += ["", f"📊 *{snap.title}*"]
        linhas += [f"• {k.label}: *{k.value}*" for k in snap.kpis]
    url = (snap.url if snap and snap.url else None) or ctx.dashboard_url
    if url:
        linhas += ["", f"Abrir painel completo: {url}"]
    return titulo, "\n".join(linhas)
