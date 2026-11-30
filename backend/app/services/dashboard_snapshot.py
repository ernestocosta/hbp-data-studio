"""Snapshot de painel para e-mail: logo do HBP + KPIs + gráficos em PNG.

As imagens vão embutidas no e-mail via Content-ID (cid:), e não por URL.
Isso é obrigatório aqui: o servidor SEU_SERVIDOR é interno, então o Gmail
(que busca imagens remotas pelo proxy do Google) nunca conseguiria baixá-las.
"""

from __future__ import annotations

import io
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone, tzinfo
from functools import lru_cache
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# Figure direto (sem pyplot): pyplot guarda estado global e não é thread-safe,
# e o scheduler e as rotas da API podem renderizar ao mesmo tempo.
from matplotlib.figure import Figure
from matplotlib.ticker import FuncFormatter
from PIL import Image

from app.notify.base import InlineImage

logger = logging.getLogger(__name__)

ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"
LOGO_PATH = ASSETS_DIR / "bp-logo.png"


def _belem() -> tzinfo:
    # Imagem Docker slim pode vir sem base de fusos; Belém é UTC-3 sem horário
    # de verão, então o offset fixo dá o mesmo resultado.
    try:
        return ZoneInfo("America/Belem")
    except ZoneInfoNotFoundError:
        return timezone(timedelta(hours=-3), "BRT")


TZ_BELEM = _belem()

BRAND_GREEN = "#1f7a4d"
BRAND_GREEN_LIGHT = "#8cc9a6"
PARTIAL_AMBER = "#d97706"
TEXT_DARK = "#0f172a"
TEXT_MUTED = "#64748b"
GRID = "#e2e8f0"

MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]

# Recebe o slug do indicador e devolve o mesmo JSON da rota
# POST /api/v1/studio/indicators/{id}/preview: {"columns": [...], "rows": [...]}
PreviewFn = Callable[[str], dict[str, Any]]


@dataclass
class DashboardKpi:
    label: str
    value: str


@dataclass
class DashboardSnapshot:
    title: str
    url: str | None
    kpis: list[DashboardKpi] = field(default_factory=list)
    charts: list[InlineImage] = field(default_factory=list)
    note: str | None = None


@dataclass
class PanelItem:
    # Slug, não id: os ids dependem da ordem de inserção em cada banco; os
    # slugs vêm fixos da migration f3d7b2c9a410 (faturamento realizado piloto).
    indicator_slug: str
    kind: str  # "kpi" | "line" | "bar" | "hbar"
    title: str
    value_format: str  # "currency" | "number"


# Painel de Faturamento (mesmos indicadores da tela /faturamento)
FATURAMENTO_PANEL: list[PanelItem] = [
    PanelItem("faturamento-realizado-total-provisorio", "kpi", "Faturamento realizado (total provisório)", "currency"),
    PanelItem("faturamento-realizado-mensal-provisorio", "line", "Faturamento realizado por competência", "currency"),
    PanelItem("faturamento-realizado-convenio-provisorio", "hbar", "Faturamento realizado por convênio (top 8)", "currency"),
    PanelItem("contas-faturadas-mensal-provisorio", "bar", "Contas faturadas por competência", "number"),
]

# Prefixo da métrica da regra -> (título, caminho no portal, itens do painel)
PANELS_BY_METRIC_PREFIX: dict[str, tuple[str, str, list[PanelItem]]] = {
    "faturamento.": ("Painel de Faturamento", "/faturamento", FATURAMENTO_PANEL),
}


# ----------------------------------------------------------------- formatação

def fmt_int(value: float) -> str:
    return f"{int(round(value)):,}".replace(",", ".")


def fmt_brl(value: float) -> str:
    s = f"{value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {s}"


def fmt_brl_short(value: float) -> str:
    if abs(value) >= 1_000_000:
        return f"R$ {value / 1_000_000:.1f} mi".replace(".", ",")
    if abs(value) >= 1_000:
        return f"R$ {value / 1_000:.0f} mil"
    return f"R$ {value:.0f}"


def fmt_number_short(value: float) -> str:
    if abs(value) >= 1_000:
        return f"{value / 1_000:.1f} mil".replace(".", ",")
    return fmt_int(value)


def _as_date(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return datetime.fromisoformat(str(value)[:10]).date()
    except ValueError:
        return None


def fmt_competencia(value: Any) -> str:
    d = _as_date(value)
    return f"{MESES[d.month - 1]}\n{d.strftime('%y')}" if d else str(value)


# ----------------------------------------------------------------- logo

@lru_cache(maxsize=1)
def load_logo(display_width: int = 150) -> InlineImage | None:
    """Recorta as bordas transparentes da logo e reduz para 2x a largura exibida
    (o original tem ~276 KB; reduzido fica bem menor)."""
    if not LOGO_PATH.exists():
        logger.warning("Logo não encontrada em %s — e-mail vai sem logo.", LOGO_PATH)
        return None
    with Image.open(LOGO_PATH) as original:
        img = original.convert("RGBA")
    bbox = img.getchannel("A").getbbox()
    if bbox:
        img = img.crop(bbox)
    target_w = display_width * 2
    target_h = round(img.height * target_w / img.width)
    img = img.resize((target_w, target_h), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return InlineImage(
        cid="bp-logo",
        data=buf.getvalue(),
        width=display_width,
        height=round(target_h / 2),
        alt="Beneficente Portuguesa do Pará",
    )


# ----------------------------------------------------------------- gráficos

CHART_DISPLAY_W = 496  # cabe no card de 560px com padding
CHART_DPI = 200


def _new_axes(height_in: float = 2.5):
    fig = Figure(figsize=(CHART_DISPLAY_W / 100, height_in), dpi=CHART_DPI)
    ax = fig.subplots()
    fig.patch.set_facecolor("white")
    ax.set_facecolor("white")
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color(GRID)
    ax.tick_params(colors=TEXT_MUTED, labelsize=7, length=0)
    ax.grid(axis="y", color=GRID, linewidth=0.6)
    ax.set_axisbelow(True)
    return fig, ax


def _to_image(fig: Figure, cid: str, title: str) -> InlineImage:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=CHART_DPI, facecolor="white", bbox_inches="tight", pad_inches=0.08)
    data = buf.getvalue()
    with Image.open(io.BytesIO(data)) as im:
        w, h = im.size
    display_h = round(h * CHART_DISPLAY_W / w)
    return InlineImage(cid=cid, data=data, width=CHART_DISPLAY_W, height=display_h, alt=title, title=title)


def _formatter(value_format: str):
    fn = fmt_brl_short if value_format == "currency" else fmt_number_short
    return FuncFormatter(lambda v, _pos: fn(v))


def _is_current_month(value: Any) -> bool:
    d = _as_date(value)
    today = datetime.now(TZ_BELEM).date()
    return bool(d and d.year == today.year and d.month == today.month)


def render_line(cid: str, title: str, labels: list[Any], values: list[float], value_format: str) -> InlineImage:
    fig, ax = _new_axes()
    x = list(range(len(values)))
    partial = len(values) >= 2 and _is_current_month(labels[-1])
    solid_end = len(values) - 1 if partial else len(values)

    ax.plot(x[:solid_end], values[:solid_end], color=BRAND_GREEN, linewidth=1.8, marker="o", markersize=3)
    if partial:
        ax.plot(x[-2:], values[-2:], color=PARTIAL_AMBER, linewidth=1.4, linestyle=(0, (3, 2)))
        ax.plot(x[-1], values[-1], marker="o", markersize=4, color=PARTIAL_AMBER)
        ax.annotate("parcial", (x[-1], values[-1]), textcoords="offset points", xytext=(0, 7),
                    ha="center", fontsize=6.5, color=PARTIAL_AMBER)

    ax.set_xticks(x, [fmt_competencia(v) for v in labels])
    ax.yaxis.set_major_formatter(_formatter(value_format))
    ax.set_ylim(bottom=0)
    ax.margins(x=0.03)
    return _to_image(fig, cid, title)


def render_bar(cid: str, title: str, labels: list[Any], values: list[float], value_format: str) -> InlineImage:
    fig, ax = _new_axes()
    x = list(range(len(values)))
    colors = [BRAND_GREEN] * len(values)
    if values and _is_current_month(labels[-1]):
        colors[-1] = BRAND_GREEN_LIGHT
    bars = ax.bar(x, values, color=colors, width=0.62)

    # rótulo curto em cima da barra (unidade já aparece no eixo Y)
    def short(v: float) -> str:
        if value_format == "currency":
            return f"{v / 1_000_000:.1f}".replace(".", ",")
        return f"{v / 1_000:.1f}".replace(".", ",") if abs(v) >= 1_000 else fmt_int(v)

    for bar, v in zip(bars, values, strict=True):
        ax.annotate(short(v), (bar.get_x() + bar.get_width() / 2, bar.get_height()),
                    textcoords="offset points", xytext=(0, 2), ha="center", fontsize=5.5, color=TEXT_MUTED)
    ax.set_xticks(x, [fmt_competencia(v) for v in labels])
    ax.yaxis.set_major_formatter(_formatter(value_format))
    return _to_image(fig, cid, title)


def render_hbar(cid: str, title: str, labels: list[Any], values: list[float], value_format: str, top: int = 8) -> InlineImage:
    pairs = sorted(zip(labels, values, strict=True), key=lambda p: p[1], reverse=True)[:top]
    pairs.reverse()  # maior em cima
    names = [str(p[0])[:24] for p in pairs]
    vals = [p[1] for p in pairs]

    fig, ax = _new_axes(height_in=0.28 * len(vals) + 0.4)
    ax.grid(axis="y", visible=False)
    ax.grid(axis="x", color=GRID, linewidth=0.6)
    ax.spines["bottom"].set_visible(False)
    ax.spines["left"].set_visible(True)
    ax.spines["left"].set_color(GRID)
    bars = ax.barh(names, vals, color=BRAND_GREEN, height=0.62)
    short = fmt_brl_short if value_format == "currency" else fmt_number_short
    for bar, v in zip(bars, vals, strict=True):
        ax.annotate(short(v), (bar.get_width(), bar.get_y() + bar.get_height() / 2),
                    textcoords="offset points", xytext=(3, 0), va="center", fontsize=6, color=TEXT_DARK)
    ax.xaxis.set_major_formatter(_formatter(value_format))
    ax.set_xlim(right=max(vals) * 1.15 if vals else 1)
    return _to_image(fig, cid, title)


# ----------------------------------------------------------------- snapshot

def _numeric_key(columns: list[dict[str, Any]]) -> str:
    # Contagens vêm como "integer" no preview (ver indicator_service._guess_data_type).
    for col in columns:
        if col.get("data_type") in ("number", "integer"):
            return col["key"]
    return columns[-1]["key"]


def build_snapshot(
    title: str,
    url: str | None,
    panel: list[PanelItem],
    fetch_preview: PreviewFn,
) -> DashboardSnapshot:
    snapshot = DashboardSnapshot(title=title, url=url)
    partial_seen = False

    for item in panel:
        try:
            data = fetch_preview(item.indicator_slug)
            columns = data.get("columns") or []
            rows = data.get("rows") or []
            if not columns or not rows:
                continue
            value_key = _numeric_key(columns)

            if item.kind == "kpi":
                v = float(rows[0][value_key] or 0)
                value = fmt_brl(v) if item.value_format == "currency" else fmt_int(v)
                snapshot.kpis.append(DashboardKpi(label=item.title, value=value))
                continue

            label_key = columns[0]["key"]
            labels = [r[label_key] for r in rows]
            values = [float(r[value_key] or 0) for r in rows]
            cid = f"chart-{item.indicator_slug}"

            if item.kind == "line":
                img = render_line(cid, item.title, labels, values, item.value_format)
            elif item.kind == "hbar":
                img = render_hbar(cid, item.title, labels, values, item.value_format)
            else:
                img = render_bar(cid, item.title, labels, values, item.value_format)
            snapshot.charts.append(img)

            if item.kind in ("line", "bar") and labels and _is_current_month(labels[-1]):
                partial_seen = True
        except Exception:  # um gráfico com erro não pode derrubar o e-mail
            logger.exception("Falha ao montar item %s do painel '%s'", item.indicator_slug, title)

    if partial_seen:
        snapshot.note = "O mês corrente aparece destacado porque ainda é um dado parcial."
    return snapshot


def snapshot_for_metric(metric_key: str, base_url: str | None, fetch_preview: PreviewFn) -> DashboardSnapshot | None:
    """Devolve o snapshot do painel ligado à métrica da regra, ou None se não houver."""
    for prefix, (title, path, panel) in PANELS_BY_METRIC_PREFIX.items():
        if metric_key.startswith(prefix):
            url = f"{base_url.rstrip('/')}{path}" if base_url else None
            snap = build_snapshot(title, url, panel, fetch_preview)
            return snap if (snap.kpis or snap.charts) else None
    return None
