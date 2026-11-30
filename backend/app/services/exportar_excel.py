"""Exportação de um visual de painel (tabela/planilha) para Excel formatado.

Recebe o tile já resolvido por `montar_visual` — mesmos filtros, permissões e cache da
tela — e devolve um .xlsx com a identidade da BP: faixa de título, filtros aplicados,
cabeçalho teal, linhas zebradas, formatos de número/data por coluna, cores das regras da
planilha (aba Formatar → Planilha), total geral, autofiltro e painéis congelados.
"""

from __future__ import annotations

import io
import re
from datetime import date, datetime
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.schemas.indicator import PublicDashboardTile

TEAL = "1A707E"
TEAL_CLARO = "E6F1F2"
VERDE = "33B24A"
CREME = "F7F4EF"
CINZA_TEXTO = "5F6B66"
ZEBRA = "F6F8F8"
BORDA = Side(style="thin", color="D9E2E3")

_DATA_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$")
_TIPOS_TEXTO = {"texto", "texto_longo", "identificador", "booleano"}
_LARGURA_MAX = 60


def _cor(hex_cor: Any) -> str | None:
    """'#16a34a' → '16A34A' (ignora o que não for cor hex de 6 dígitos)."""
    if not isinstance(hex_cor, str):
        return None
    valor = hex_cor.strip().lstrip("#")
    if len(valor) == 3:
        valor = "".join(ch * 2 for ch in valor)
    return valor.upper() if re.fullmatch(r"[0-9a-fA-F]{6}", valor) else None


def _texto_sobre(fundo: str) -> str:
    """Branco ou quase-preto, o que tiver mais contraste com o fundo."""
    r, g, b = (int(fundo[i : i + 2], 16) for i in (0, 2, 4))
    luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return "111111" if luminancia > 0.6 else "FFFFFF"


def _como_data(valor: Any) -> datetime | date | None:
    if isinstance(valor, (datetime, date)):
        return valor
    if isinstance(valor, str) and _DATA_ISO.match(valor.strip()):
        texto = valor.strip().replace("Z", "+00:00")
        try:
            convertido = datetime.fromisoformat(texto)
        except ValueError:
            return None
        convertido = convertido.replace(tzinfo=None)
        # Data pura (ou meia-noite exata, como o MV grava datas) vira date: sai sem hora.
        if convertido.hour == convertido.minute == convertido.second == convertido.microsecond == 0:
            return convertido.date()
        return convertido
    return None


def _tipo_da_coluna(coluna: Any, valores: list[Any]) -> str:
    """'data', 'data_hora', 'numero' ou 'texto' — pelo tipo informado e, na falta dele, pelos valores."""
    tipo = (getattr(coluna, "tipo", None) or "").lower()
    if tipo in {"data", "data_hora"}:
        # Campo marcado como data e hora, mas todo valor à meia-noite (como o MV grava datas): sai só a data.
        datas = [_como_data(v) for v in valores if v not in (None, "")][:500]
        tem_hora = any(isinstance(d, datetime) and (d.hour or d.minute or d.second) for d in datas)
        return "data_hora" if tem_hora else "data"
    if tipo in _TIPOS_TEXTO:
        return "texto"
    if tipo in {"inteiro", "decimal", "moeda"}:
        return "numero"
    preenchidos = [v for v in valores if v not in (None, "")][:200]
    if not preenchidos:
        return "texto"
    if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in preenchidos):
        return "numero"
    datas = [_como_data(v) for v in preenchidos]
    if all(d is not None for d in datas):
        return "data_hora" if any(isinstance(d, datetime) and (d.hour or d.minute) for d in datas) else "data"
    return "texto"


def _formato_numero(coluna: Any, visual: dict[str, Any], valores: list[Any]) -> str:
    chave = coluna.key
    por_coluna = (visual.get("formatoColunas") or {}).get(chave) or {}
    casas = por_coluna.get("casasDecimais")
    if not isinstance(casas, int):
        casas = visual.get("casasDecimais") if isinstance(visual.get("casasDecimais"), int) else None
    tipo = (getattr(coluna, "tipo", None) or "").lower()
    if casas is None:
        inteiros = all(float(v).is_integer() for v in valores if isinstance(v, (int, float)) and not isinstance(v, bool))
        casas = 0 if (tipo == "inteiro" or inteiros) else (2 if tipo == "moeda" else 1)
    casas = max(0, min(6, casas))
    base = "#,##0" + ("." + "0" * casas if casas else "")
    if tipo == "moeda" or (visual.get("numberFormat") == "currency" and tipo != "inteiro"):
        return '"R$" ' + base
    sufixo = por_coluna.get("sufixo")
    if isinstance(sufixo, str) and sufixo.strip():
        return base + '" ' + sufixo.strip().replace('"', "") + '"'
    return base


def _cor_da_regra(regras: list[dict[str, Any]], chave: str, valor: Any) -> tuple[str, bool] | None:
    """Cor da regra da planilha para esta célula: (cor, pinta_linha_inteira)."""
    for regra in regras:
        if regra.get("coluna") != chave:
            continue
        linha = regra.get("aplicar", "linha") != "celula"
        valores = regra.get("valores")
        if isinstance(valores, dict) and valor is not None:
            cor = _cor(valores.get(str(valor)))
            if cor:
                return cor, linha
        faixas = regra.get("faixas")
        if isinstance(faixas, list) and isinstance(valor, (int, float)) and not isinstance(valor, bool):
            for faixa in faixas:
                limite = faixa.get("ate")
                if limite is None or valor <= limite:
                    cor = _cor(faixa.get("cor"))
                    if cor:
                        return cor, linha
                    break
    return None


def _nome_da_aba(titulo: str) -> str:
    limpo = re.sub(r"[\[\]\*\?/\\:]", " ", titulo).strip() or "Dados"
    return limpo[:31]


def nome_do_arquivo(painel: str, visual: str) -> str:
    base = f"{painel} - {visual}" if visual and visual != painel else painel
    base = re.sub(r"[^\w\s\-().,]", "", base, flags=re.UNICODE).strip()
    base = re.sub(r"\s+", " ", base)[:120] or "painel"
    return f"{base} - {datetime.now():%Y-%m-%d}.xlsx"


def gerar_excel(tile: PublicDashboardTile, painel_nome: str, filtros_texto: list[str] | None = None) -> bytes:
    """Planilha .xlsx formatada com os dados do visual (todas as linhas que a tela recebe)."""
    preview = tile.preview
    colunas = list(preview.columns) if preview else []
    linhas = list(preview.rows) if preview else []
    visual = dict(tile.visualization or {})
    regras = list((visual.get("planilha") or {}).get("regrasCor") or [])

    wb = Workbook()
    ws = wb.active
    ws.title = _nome_da_aba(tile.title or "Dados")
    ws.sheet_view.showGridLines = False
    total_colunas = max(1, len(colunas))
    ultima = get_column_letter(total_colunas)

    # Faixa de título (linha 1), subtítulo (2) e filtros (3) — cabeçalho da tabela na linha 5.
    ws.merge_cells(f"A1:{ultima}1")
    ws["A1"] = tile.title or painel_nome
    ws["A1"].font = Font(name="Calibri", size=16, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor=TEAL)
    ws["A1"].alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[1].height = 30

    ws.merge_cells(f"A2:{ultima}2")
    ws["A2"] = f"{painel_nome}  ·  BP Data Studio  ·  gerado em {datetime.now():%d/%m/%Y %H:%M}  ·  {len(linhas)} linha(s)"
    ws["A2"].font = Font(name="Calibri", size=10, color=CINZA_TEXTO)
    ws["A2"].fill = PatternFill("solid", fgColor=TEAL_CLARO)
    ws["A2"].alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[2].height = 18

    filtros = [f for f in (filtros_texto or []) if f and f.strip()]
    ws.merge_cells(f"A3:{ultima}3")
    # Parâmetros deste visual (mesma linha do relatório PDF): período, filtros da tela e regra fixa do indicador.
    partes = [f"Período: {tile.periodo_aplicado or 'sem filtro de data do painel'}",
              "Filtros: " + ("  |  ".join(filtros) if filtros else "nenhum (dados conforme o painel)")]
    if tile.regras_indicador:
        partes.append("Regra do indicador: " + "; ".join(tile.regras_indicador))
    ws["A3"] = "    ·    ".join(partes)
    ws["A3"].font = Font(name="Calibri", size=10, italic=True, color=CINZA_TEXTO)
    ws["A3"].alignment = Alignment(vertical="center", wrap_text=True, indent=1)
    ws.row_dimensions[3].height = 18 if len(ws["A3"].value) < 140 else (32 if len(ws["A3"].value) < 280 else 48)

    if tile.preview_error or not colunas:
        ws["A5"] = tile.preview_error or "Sem dados para os filtros escolhidos."
        ws["A5"].font = Font(name="Calibri", size=11, color="B91C1C")
        buffer = io.BytesIO()
        wb.save(buffer)
        return buffer.getvalue()

    LINHA_CAB = 5
    tipos = {c.key: _tipo_da_coluna(c, [linha.get(c.key) for linha in linhas]) for c in colunas}
    formatos = {c.key: _formato_numero(c, visual, [linha.get(c.key) for linha in linhas]) for c in colunas if tipos[c.key] == "numero"}

    for indice, coluna in enumerate(colunas, start=1):
        celula = ws.cell(row=LINHA_CAB, column=indice, value=coluna.label)
        celula.font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
        celula.fill = PatternFill("solid", fgColor=TEAL)
        celula.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        celula.border = Border(bottom=Side(style="medium", color=VERDE))
    ws.row_dimensions[LINHA_CAB].height = 32

    larguras = {c.key: min(_LARGURA_MAX, max(10, len(str(c.label)) + 2)) for c in colunas}
    for n, linha in enumerate(linhas):
        numero_linha = LINHA_CAB + 1 + n
        cor_linha = None
        for coluna in colunas:
            achada = _cor_da_regra(regras, coluna.key, linha.get(coluna.key))
            if achada and achada[1]:
                cor_linha = achada[0]
                break
        fundo_padrao = ZEBRA if n % 2 else "FFFFFF"
        for indice, coluna in enumerate(colunas, start=1):
            bruto = linha.get(coluna.key)
            tipo = tipos[coluna.key]
            valor: Any = bruto
            if tipo in {"data", "data_hora"}:
                valor = _como_data(bruto) if bruto is not None else None
            elif tipo == "numero" and isinstance(bruto, str):
                try:
                    valor = float(bruto.replace(",", "."))
                except ValueError:
                    valor = bruto
            celula = ws.cell(row=numero_linha, column=indice, value=valor)
            celula.font = Font(name="Calibri", size=10, color="1F2937")
            celula.border = Border(bottom=BORDA)
            if tipo == "data":
                celula.number_format = "dd/mm/yyyy"
                celula.alignment = Alignment(horizontal="center", vertical="top")
            elif tipo == "data_hora":
                celula.number_format = "dd/mm/yyyy hh:mm"
                celula.alignment = Alignment(horizontal="center", vertical="top")
            elif tipo == "numero":
                celula.number_format = formatos[coluna.key]
                celula.alignment = Alignment(horizontal="right", vertical="top")
            else:
                celula.alignment = Alignment(vertical="top", wrap_text=True)
            achada = _cor_da_regra(regras, coluna.key, bruto)
            if achada and not achada[1]:
                celula.fill = PatternFill("solid", fgColor=achada[0])
                celula.font = Font(name="Calibri", size=10, bold=True, color=_texto_sobre(achada[0]))
                celula.alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)
            elif cor_linha:
                celula.fill = PatternFill("solid", fgColor=_clarear(cor_linha))
            else:
                celula.fill = PatternFill("solid", fgColor=fundo_padrao)
            texto = "" if bruto is None else (f"{valor:%d/%m/%Y %H:%M}" if isinstance(valor, datetime) else f"{valor:%d/%m/%Y}" if isinstance(valor, date) else str(bruto))
            larguras[coluna.key] = min(_LARGURA_MAX, max(larguras[coluna.key], len(texto) + 2))

    ultima_linha = LINHA_CAB + len(linhas)
    total = preview.total if preview else None
    if total:
        linha_total = ultima_linha + 1
        for indice, coluna in enumerate(colunas, start=1):
            valor = total.get(coluna.key)
            celula = ws.cell(row=linha_total, column=indice, value=valor if tipos[coluna.key] == "numero" else ("Total" if indice == 1 else None))
            celula.font = Font(name="Calibri", size=10, bold=True, color="111111")
            celula.fill = PatternFill("solid", fgColor=TEAL_CLARO)
            celula.border = Border(top=Side(style="medium", color=TEAL))
            if tipos[coluna.key] == "numero":
                celula.number_format = formatos[coluna.key]

    for indice, coluna in enumerate(colunas, start=1):
        ws.column_dimensions[get_column_letter(indice)].width = larguras[coluna.key]
    ws.freeze_panes = ws.cell(row=LINHA_CAB + 1, column=1)
    if linhas:
        ws.auto_filter.ref = f"A{LINHA_CAB}:{ultima}{ultima_linha}"
    ws.print_title_rows = f"{LINHA_CAB}:{LINHA_CAB}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.oddFooter.center.text = "&P / &N"
    wb.properties.creator = "BP Data Studio"
    wb.properties.title = tile.title or painel_nome

    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _clarear(hex_cor: str, fator: float = 0.82) -> str:
    """Tom claro da cor (linha inteira pintada pela regra), para o texto continuar legível."""
    r, g, b = (int(hex_cor[i : i + 2], 16) for i in (0, 2, 4))
    r, g, b = (round(c + (255 - c) * fator) for c in (r, g, b))
    return f"{r:02X}{g:02X}{b:02X}"
