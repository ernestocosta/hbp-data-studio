"""Bot de consultas pelo WhatsApp.

Fluxo: WAHA recebe a mensagem -> webhook POST /api/v1/whatsapp/inbound ->
este serviço confere se o número está autorizado (whatsapp_contacts), entende
o que a pessoa quer e responde direto pelo WAHA (/api/sendText) com as mesmas
métricas das automações (KNOWN_METRICS).

SEMPRE ATIVO: não existe mais "conversa aberta" com prazo. Todo contato
cadastrado e ativo é atendido a qualquer hora, do jeito que escrever:
- "bom dia" / "oi"            -> saudação + resumo dos indicadores
- "fora do prazo?"           -> só os indicadores de contas fora do prazo
- "como está a fila crítica" -> só o indicador de prontuários críticos
- "painel", "menu", número do indicador, "obrigado", "tchau"...
- qualquer outra pergunta    -> IA (Groq), se AI_ENABLED=true; senão uma
  dica curta do que dá pra perguntar.
Confirmações soltas ("ok", "beleza", só emoji) não recebem resposta, pra o
bot não ficar falando sozinho.

BOTÃO DO PAINEL: o link do painel não vai no meio do texto. Sai logo depois
como prévia de link customizada (WAHA /api/send/link-custom-preview) com a
imagem de botão dos alertas — tocar nela abre o painel. Se o WAHA recusar,
cai no link em texto.

MENU: "menu" manda uma enquete do WhatsApp com as opções liberadas pro
contato (funciona no celular e no PC). O voto chega no webhook como
"poll.vote" e é respondido como se a pessoa tivesse escrito a opção.

NÚMERO COMPARTILHADO: o WhatsApp conectado ao WAHA também é usado por pessoas.
Número NÃO cadastrado continua com silêncio total (nada é respondido e o
texto não é gravado).

MENSAGEM DA MANHÃ: run_morning_messages() roda no mesmo agendador das
automações (AUTOMATION_SCHEDULER_ENABLED=true) e manda, uma vez por dia, o
resumo pronto dos indicadores para cada contato ativo, a partir de
WHATSAPP_BOT_MORNING_TIME nos dias de WHATSAPP_BOT_MORNING_WEEKDAYS.
"""

import functools
import json
import logging
import re
import threading
import time
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.providers import GroqProvider
from app.core.config import get_settings
from app.models.whatsapp_bot import WhatsAppBotMessage, WhatsAppContact
from app.notify.whatsapp import WhatsAppNotifier
from app.services import faturamento_service
from app.services.automation_service import KNOWN_METRICS, evaluate_metric
from app.services.email_render import format_number

logger = logging.getLogger(__name__)

TZ_BELEM = ZoneInfo("America/Belem")

# Limites de uso por número (cada consulta bate no Oracle).
RATE_LIMIT_WINDOW = timedelta(minutes=5)
RATE_LIMIT_MAX = 15
# Cache curto dos valores: o resumo de faturamento é uma consulta só no Oracle,
# mas cada métrica chamava de novo. Com o cache, um "status" faz 2 consultas.
METRIC_CACHE_SECONDS = 120
# Mensagem da manhã só sai até 2h depois do horário (backend reiniciado às
# 15h não manda "bom dia" atrasado).
MORNING_SEND_WINDOW = timedelta(hours=2)
# Pausa entre um contato e outro na mensagem da manhã (evita cara de disparo).
MORNING_PAUSE_SECONDS = 2.0
# Contexto da IA: últimas trocas recentes com a pessoa (não é mais prazo de
# conversa — o bot responde sempre; isso só dá memória curta pra IA).
AI_HISTORY_TURNS = 4
AI_HISTORY_WINDOW = timedelta(minutes=30)
MAX_REPLY_CHARS = 3500

# Status gravados em whatsapp_bot_messages (coluna String(20)).
STATUS_ANSWERED = "answered"
STATUS_ERROR = "error"
STATUS_RATE_LIMITED = "rate_limited"
STATUS_IGNORED = "ignored"  # contato cadastrado, mas só "ok"/emoji/vazio
STATUS_IGNORED_UNAUTH = "ignored_unauth"  # número não cadastrado
STATUS_MORNING_SENT = "morning_sent"
STATUS_MORNING_ERROR = "morning_error"

SCOPE_LABELS = {"faturamento": "Faturamento", "prontuario": "Prontuário"}
VALID_SCOPES = {"*", *SCOPE_LABELS}

_PANEL_PATHS = {"faturamento": "/faturamento", "prontuario": "/prontuario/tramites"}

_IGNORED_CHAT_SUFFIXES = ("@g.us", "@broadcast", "@newsletter")

# Rótulo curto de cada indicador nas respostas. Métrica nova em KNOWN_METRICS
# sem entrada aqui usa o rótulo de lá.
_METRIC_LABELS: dict[str, str] = {
    "faturamento.qtd_contas": "Contas retidas no mês",
    "faturamento.valor_total": "Valor retido no mês",
    "faturamento.qtd_fora_prazo": "Contas fora do prazo",
    "faturamento.valor_fora_prazo": "Valor fora do prazo",
    "prontuario.qtd_total": "Em setores intermediários",
    "prontuario.qtd_atencao": "Em atenção (31–90 dias)",
    "prontuario.qtd_critico": "Críticos (90+ dias)",
}

# Linha que marca "aqui vai o botão do painel": sai do texto e vira a prévia
# de link clicável (mesmo prefixo dos alertas, ver app/notify/whatsapp_button.py).
BUTTON_PREFIX = "Abrir painel completo: "

# Linha que marca "aqui vai a enquete do menu" (sai do texto e vira enquete).
MENU_PREFIX = "Menu de opções: "
MENU_POLL_NAME = "O que você quer consultar?"
# Opções do menu: (rótulo, escopo exigido, comando, indicadores).
_MENU_OPTIONS: tuple[tuple[str, str | None, str, tuple[str, ...] | None], ...] = (
    ("Resumo dos indicadores", None, "status", None),
    ("Contas retidas", "faturamento", "faturamento", ("faturamento.qtd_contas", "faturamento.valor_total")),
    ("Contas fora do prazo", "faturamento", "faturamento", ("faturamento.qtd_fora_prazo", "faturamento.valor_fora_prazo")),
    ("Fila de prontuários", "prontuario", "prontuario", None),
    ("Prontuários críticos (90+ dias)", "prontuario", "prontuario", ("prontuario.qtd_critico",)),
    ("Prontuários em atenção (31–90 dias)", "prontuario", "prontuario", ("prontuario.qtd_atencao",)),
    ("Abrir painéis", None, "painel", None),
)
# Texto interno de um voto que o WAHA não conseguiu ler (poll.vote.failed).
VOTE_FAILED_TEXT = "__poll_vote_failed__"

MetricEvaluator = Callable[[str], float]
# (pergunta, contexto) -> resposta
AIAnswerer = Callable[[str, str], str]


# ---------------------------------------------------------------------------
# Telefone
# ---------------------------------------------------------------------------
def normalize_phone(raw: str | None) -> str | None:
    """55 + DDD + número, só dígitos (mesma regra dos alertas)."""
    return WhatsAppNotifier.normalize_recipient(raw)


def phone_key(phone: str) -> str:
    """Chave de comparação: celular BR sem o 9 extra.

    O WhatsApp devolve números antigos sem o 9 (5591 8888-7777) e o cadastro
    normalmente tem com o 9 (5591 9 8888-7777) — os dois viram a mesma chave.
    """
    digits = re.sub(r"\D", "", phone)
    if len(digits) == 13 and digits.startswith("55") and digits[4] == "9":
        return digits[:4] + digits[5:]
    return digits


def jid_digits(jid: str | None) -> str | None:
    """'5591988887777@c.us' / '5591988887777:12@s.whatsapp.net' -> dígitos."""
    if not jid:
        return None
    user = str(jid).split("@", 1)[0].split(":", 1)[0]
    return user if user.isdigit() else None


# ---------------------------------------------------------------------------
# Métricas (com cache curto)
# ---------------------------------------------------------------------------
_metric_cache: dict[str, tuple[float, float]] = {}
_metric_cache_lock = threading.Lock()


# No bot, "Contas retidas" mostra só as contas do mês atual (fechadas a partir
# do dia 1º do mês corrente, horário de Belém). "Fora do prazo", os alertas das
# automações e o painel de Faturamento continuam no universo dos anos vigentes.
_METRICAS_MES_ATUAL: dict[str, str] = {
    "faturamento.qtd_contas": "qtd_contas",
    "faturamento.valor_total": "valor_total",
}


def _inicio_mes_atual(now: datetime | None = None) -> date:
    return _local(now).date().replace(day=1)


def evaluate_bot_metric(metric_key: str) -> float:
    atributo = _METRICAS_MES_ATUAL.get(metric_key)
    if atributo is None:
        return evaluate_metric(metric_key)
    resumo = faturamento_service.resumo_contas_retidas(dt_inicio=_inicio_mes_atual())
    return float(getattr(resumo, atributo))


def cached_evaluate_metric(metric_key: str) -> float:
    agora = time.monotonic()
    with _metric_cache_lock:
        hit = _metric_cache.get(metric_key)
        if hit is not None and agora - hit[0] < METRIC_CACHE_SECONDS:
            return hit[1]
    valor = evaluate_bot_metric(metric_key)
    with _metric_cache_lock:
        _metric_cache[metric_key] = (time.monotonic(), valor)
    return valor


# ---------------------------------------------------------------------------
# IA
# ---------------------------------------------------------------------------
def default_ai_answerer() -> AIAnswerer | None:
    """Groq, se AI_ENABLED=true e GROQ_API_KEY definida; senão None."""
    if not get_settings().ai_enabled:
        return None
    provider = GroqProvider()
    if not provider.configured:
        return None
    return provider.chat


# ---------------------------------------------------------------------------
# Entendimento da mensagem
# ---------------------------------------------------------------------------
def normalize_text(text: str | None) -> str:
    sem_acento = "".join(
        ch
        for ch in unicodedata.normalize("NFKD", text or "")
        if not unicodedata.combining(ch)
    )
    limpo = re.sub(r"[^\w\s?]", " ", sem_acento.lower())
    return re.sub(r"\s+", " ", limpo).strip()


def _words(normalized: str) -> list[str]:
    return re.findall(r"\w+", normalized)


def _has(words: list[str], *prefixes: str) -> bool:
    """Alguma palavra começa com algum dos prefixos (pega plural/flexão)."""
    return any(w.startswith(p) for w in words for p in prefixes)


# Comandos de uma palavra só (mensagem inteira) — atalhos que já existiam.
_EXACT_COMMANDS = {
    "menu": {"menu", "ajuda", "help", "opcoes", "comandos", "?"},
    "status": {"status", "resumo", "indicadores", "geral", "tudo"},
    "faturamento": {"faturamento", "fat"},
    "prontuario": {"prontuario", "prontuarios", "pront", "tramites"},
    "painel": {"painel", "paineis", "dashboard", "link", "links"},
}

_GREETING_WORDS = {
    "oi", "oie", "ola", "opa", "eai", "eae", "hey", "hello", "salve",
    "bom", "boa", "dia", "tarde", "noite", "tudo", "bem", "td", "bm",
    "e", "ai", "como", "vai", "voce", "vc", "pessoal", "bot", "assistente",
}
_GREETING_STARTS = (
    "oi", "oie", "ola", "opa", "eai", "eae", "hey", "hello", "salve",
    "bom dia", "boa tarde", "boa noite", "e ai", "tudo bem", "td bem",
)
_THANKS_PREFIXES = ("obrigad", "brigad", "valeu", "vlw", "agradec", "grato", "grata")
_BYE = {"sair", "encerrar", "tchau", "tchauzinho", "falou", "flw", "ate mais", "ate logo", "ate amanha", "fui"}
_ACKS = {
    "ok", "okay", "okk", "blz", "beleza", "certo", "show", "top", "entendi",
    "perfeito", "otimo", "massa", "joia", "ta", "ta bom", "tabom",
    "sim", "s", "k", "kk", "kkk", "kkkk", "ah", "ah ta", "hum", "hmm", "uhum",
}
_MENU_PHRASES = ("o que voce faz", "o que vc faz", "como funciona", "o que posso perguntar", "o que eu posso perguntar", "quais opcoes", "me ajuda")

_FAT_PREFIXES = ("fatur", "retid", "prazo", "atrasad", "vencid", "glosa", "remessa", "convenio")
_FAT_WORDS = {"conta", "contas"}
_PRONT_PREFIXES = ("prontuar", "tramit", "fila", "intermedi", "arquivo", "same")
_STATUS_PREFIXES = ("indicador", "resum", "status", "situac", "panorama", "numero", "geral", "dashb")
_PANEL_PREFIXES = ("painel", "paineis", "link", "site", "acess", "dashboard", "endereco", "url")


@dataclass(frozen=True)
class Intent:
    command: str
    # Indicadores específicos (ex.: só "fora do prazo"); None = do escopo inteiro.
    metric_keys: tuple[str, ...] | None = None
    number: int | None = None
    question: str | None = None


def _is_greeting_only(normalized: str, words: list[str]) -> bool:
    if not normalized.startswith(_GREETING_STARTS):
        return False
    return all(w in _GREETING_WORDS for w in words)


def understand(text: str | None, *, has_media: bool = False) -> Intent:
    """Texto livre -> o que a pessoa quer. Sem IA: palavras-chave simples,
    pensadas pras perguntas que os indicadores conseguem responder."""
    if text == VOTE_FAILED_TEXT:
        return Intent("vote_failed")
    normalized = normalize_text(text)
    if not normalized or normalized == "?":
        if normalized == "?":
            return Intent("menu")
        return Intent("media" if has_media else "ignored")

    sem_interrogacao = normalized.replace("?", "").strip()
    words = _words(sem_interrogacao)

    # Opção do menu (voto na enquete ou o texto da opção digitado).
    for rotulo, _, comando, chaves in _MENU_OPTIONS:
        if sem_interrogacao == normalize_text(rotulo):
            return Intent(comando, chaves)
    if re.fullmatch(r"\d{1,2}", sem_interrogacao):
        return Intent("metric", number=int(sem_interrogacao))
    for command, opcoes in _EXACT_COMMANDS.items():
        if sem_interrogacao in opcoes:
            return Intent(command)
    if sem_interrogacao in _ACKS:
        return Intent("ignored")
    if sem_interrogacao in _BYE:
        return Intent("bye")
    if _has(words, *_THANKS_PREFIXES) and len(words) <= 6:
        return Intent("thanks")
    if _is_greeting_only(sem_interrogacao, words):
        return Intent("greeting")
    if any(frase in sem_interrogacao for frase in _MENU_PHRASES):
        return Intent("menu")

    fat = _has(words, *_FAT_PREFIXES) or any(w in _FAT_WORDS for w in words)
    pront = _has(words, *_PRONT_PREFIXES)
    painel = _has(words, *_PANEL_PREFIXES)

    if painel and not (fat or pront):
        return Intent("painel")
    if fat and not pront:
        if _has(words, "prazo", "atrasad", "vencid"):
            return Intent("faturamento", ("faturamento.qtd_fora_prazo", "faturamento.valor_fora_prazo"))
        if _has(words, "retid"):
            return Intent("faturamento", ("faturamento.qtd_contas", "faturamento.valor_total"))
        return Intent("faturamento")
    if pront and not fat:
        if _has(words, "critic", "urgent", "90"):
            return Intent("prontuario", ("prontuario.qtd_critico",))
        if _has(words, "atenc", "31"):
            return Intent("prontuario", ("prontuario.qtd_atencao",))
        return Intent("prontuario")
    if (fat and pront) or _has(words, *_STATUS_PREFIXES) or "como esta" in sem_interrogacao or "como estao" in sem_interrogacao:
        return Intent("status")
    return Intent("ai", question=(text or "").strip())


def parse_command(text: str | None) -> tuple[str, int | None]:
    """Compatibilidade: (comando, número do indicador)."""
    intent = understand(text)
    return intent.command, intent.number


# ---------------------------------------------------------------------------
# Respostas
# ---------------------------------------------------------------------------
def _allowed(scopes: list[str], metric_key: str) -> bool:
    return "*" in scopes or metric_key.split(".", 1)[0] in scopes


def allowed_metrics(scopes: list[str]) -> list[tuple[int, str, str]]:
    """[(número no menu, metric_key, rótulo)] — o número é fixo (ordem de
    KNOWN_METRICS), pra "3" significar sempre o mesmo indicador."""
    return [
        (index, key, label)
        for index, (key, (label, _)) in enumerate(KNOWN_METRICS.items(), start=1)
        if _allowed(scopes, key)
    ]


def _short_label(label: str) -> str:
    curto = label.split(" · ", 1)[-1]
    return curto[:1].upper() + curto[1:]


def _label(metric_key: str, label: str) -> str:
    return _METRIC_LABELS.get(metric_key) or _short_label(label)


def format_metric(metric_key: str, value: float) -> str:
    if ".valor" in metric_key:
        texto = f"{value:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
        return f"R$ {texto}"
    return format_number(round(value) if float(value).is_integer() else value)


def _local(now: datetime | None = None) -> datetime:
    return (now or datetime.now(UTC)).astimezone(TZ_BELEM)


def _now_label(now: datetime | None = None) -> str:
    return _local(now).strftime("%d/%m, %H:%M")


def _greeting_word(now: datetime | None = None) -> str:
    hora = _local(now).hour
    if 5 <= hora < 12:
        return "Bom dia"
    if 12 <= hora < 18:
        return "Boa tarde"
    return "Boa noite"


def _scopes_in(scopes: list[str]) -> list[str]:
    if "*" in scopes:
        return list(SCOPE_LABELS)
    return [scope for scope in SCOPE_LABELS if scope in scopes]


def _first_name(contact_name: str) -> str:
    return (contact_name or "").split(" ", 1)[0]


def _with_name(prefix: str, contact_name: str) -> str:
    nome = _first_name(contact_name)
    return f"{prefix}, {nome}" if nome else prefix


def _examples(scopes: list[str]) -> list[str]:
    exemplos = ['"Como estão os indicadores?"']
    if "faturamento" in _scopes_in(scopes):
        exemplos.append('"Quantas contas estão fora do prazo?"')
    if "prontuario" in _scopes_in(scopes):
        exemplos.append('"Como está a fila crítica de prontuários?"')
    exemplos.append('"Abrir o painel"')
    return exemplos


def _hint(scopes: list[str]) -> str:
    termos = []
    if "faturamento" in _scopes_in(scopes):
        termos.append('"fora do prazo"')
    if "prontuario" in _scopes_in(scopes):
        termos.append('"fila crítica"')
    termos.append('"painel"')
    return "_Envie *menu* para ver as opções ou pergunte do seu jeito, por exemplo: " + ", ".join(termos) + "._"


def menu_options(scopes: list[str]) -> list[str]:
    liberados = _scopes_in(scopes)
    return [rotulo for rotulo, escopo, _, _ in _MENU_OPTIONS if escopo is None or escopo in liberados]


def render_menu(contact_name: str, scopes: list[str], ai_on: bool = False) -> str:
    """Texto curto + marcador da enquete (vira enquete clicável no WhatsApp)."""
    linhas = [
        "*BP Data Studio · Assistente de indicadores*",
        f"{_with_name('Olá', contact_name)}. Escolha uma opção na enquete abaixo ou pergunte do seu jeito, a qualquer hora.",
        f"{MENU_PREFIX}{' | '.join(menu_options(scopes))}",
    ]
    return "\n".join(linhas)


def split_menu(reply: str) -> tuple[str, bool]:
    """Tira a linha do menu do texto: (texto sem ela, tinha menu?)."""
    linhas = [linha for linha in reply.split("\n") if not linha.startswith(MENU_PREFIX)]
    return "\n".join(linhas).rstrip(), len(linhas) != len(reply.split("\n"))


def render_menu_text(contact_name: str, scopes: list[str], ai_on: bool = False) -> str:
    """Menu em texto: usado se a enquete não puder ser enviada."""
    linhas = [
        "*BP Data Studio · Assistente de indicadores*",
        f"{_with_name('Olá', contact_name)}. Pode perguntar do seu jeito, a qualquer hora. Exemplos:",
        "",
        *[f"• {exemplo}" for exemplo in _examples(scopes)],
    ]
    if ai_on:
        linhas.append('• "O que merece mais atenção hoje?"')
    metricas = allowed_metrics(scopes)
    if metricas:
        linhas += ["", "Ou envie o número do indicador:"]
        linhas += [f"*{n}* · {_label(key, label)}" for n, key, label in metricas]
    return "\n".join(linhas)


def _metric_lines(
    metricas: list[tuple[int, str, str]], evaluator: MetricEvaluator
) -> list[str]:
    linhas = []
    for _, key, label in metricas:
        try:
            valor = f"*{format_metric(key, evaluator(key))}*"
        except Exception:
            logger.exception("whatsapp_bot_metric_failed", extra={"metric_key": key})
            valor = "_indisponível no momento_"
        linhas.append(f"• {_label(key, label)}: {valor}")
    return linhas


def _scope_blocks(
    scopes: list[str],
    evaluator: MetricEvaluator,
    only_scope: str | None = None,
    metric_keys: tuple[str, ...] | None = None,
) -> list[str]:
    linhas: list[str] = []
    for scope in [only_scope] if only_scope else _scopes_in(scopes):
        metricas = [
            m
            for m in allowed_metrics(scopes)
            if m[1].startswith(scope + ".") and (metric_keys is None or m[1] in metric_keys)
        ]
        if not metricas:
            continue
        if linhas:
            linhas.append("")
        linhas += [f"*{SCOPE_LABELS[scope]}*", *_metric_lines(metricas, evaluator)]
    return linhas


def _button_line(scope: str | None) -> list[str]:
    url = _panel_url(scope)
    return [f"{BUTTON_PREFIX}{url}"] if url else []


def render_summary(
    scopes: list[str],
    evaluator: MetricEvaluator,
    only_scope: str | None = None,
    metric_keys: tuple[str, ...] | None = None,
    *,
    now: datetime | None = None,
) -> str:
    if only_scope:
        # Resposta focada: título do escopo, os números e o botão do painel.
        linhas = [f"*{SCOPE_LABELS[only_scope]}* · {_now_label(now)}"]
        linhas += _scope_blocks(scopes, evaluator, only_scope, metric_keys)[1:]
        return "\n".join(linhas + _button_line(only_scope))
    linhas = [f"*Indicadores* · {_now_label(now)}", ""]
    linhas += _scope_blocks(scopes, evaluator)
    linhas += ["", _hint(scopes)]
    return "\n".join(linhas)


def render_greeting(
    contact_name: str, scopes: list[str], evaluator: MetricEvaluator, *, now: datetime | None = None
) -> str:
    linhas = [
        f"*{_with_name(_greeting_word(now), contact_name)}.*",
        f"Indicadores atualizados · {_now_label(now)}",
        "",
        *_scope_blocks(scopes, evaluator),
        "",
        _hint(scopes),
    ]
    return "\n".join(linhas)


def render_metric(
    number: int, scopes: list[str], evaluator: MetricEvaluator, *, now: datetime | None = None
) -> str:
    metrica = next((m for m in allowed_metrics(scopes) if m[0] == number), None)
    if metrica is None:
        return f"Não encontrei o indicador *{number}*. Envie *menu* para ver a lista."
    _, key, _ = metrica
    scope = key.split(".", 1)[0]
    linhas = [
        f"*{SCOPE_LABELS.get(scope, 'Indicador')}* · {_now_label(now)}",
        _metric_lines([metrica], evaluator)[0],
    ]
    return "\n".join(linhas + _button_line(scope))


def _panel_url(scope: str | None) -> str | None:
    path = _PANEL_PATHS.get(scope or "")
    if path is None:
        return None
    return get_settings().public_base_url.rstrip("/") + path


def panel_title(url: str) -> str:
    """Nome do painel pra legenda do botão, a partir da URL."""
    for scope, path in _PANEL_PATHS.items():
        if url.rstrip("/").endswith(path):
            return f"Painel de {SCOPE_LABELS[scope]}"
    return "BP Data Studio"


def render_panels(scopes: list[str]) -> str:
    linhas = ["*Painéis do BP Data Studio*", "_Acesso com seu login da rede/MV. Toque no painel para abrir._"]
    for scope in _scopes_in(scopes):
        linhas += _button_line(scope)
    return "\n".join(linhas)


def split_buttons(reply: str) -> tuple[str, list[str]]:
    """Separa o texto das linhas de botão: (texto sem elas, [urls])."""
    urls = []
    linhas = []
    for linha in reply.split("\n"):
        if linha.startswith(BUTTON_PREFIX):
            url = linha[len(BUTTON_PREFIX):].strip()
            if url:
                urls.append(url)
            continue
        linhas.append(linha)
    return "\n".join(linhas).rstrip(), urls


def render_not_understood(scopes: list[str]) -> str:
    return "\n".join(
        [
            "Não consegui identificar o que você precisa. Eu respondo sobre os indicadores do *BP Data Studio*, por exemplo:",
            "",
            *[f"• {exemplo}" for exemplo in _examples(scopes)],
            "",
            "Envie *menu* para ver todas as opções.",
        ]
    )


def build_ai_context(
    scopes: list[str],
    evaluator: MetricEvaluator,
    history: list[tuple[str, str]] | None = None,
) -> str:
    """Contexto da IA: só valores AGREGADOS dos indicadores liberados pro
    contato + as últimas trocas da conversa. Nada de paciente/registro."""
    indicadores = []
    for _, key, label in allowed_metrics(scopes):
        try:
            valor = format_metric(key, evaluator(key))
        except Exception:
            logger.exception("whatsapp_bot_metric_failed", extra={"metric_key": key})
            valor = "indisponível no momento"
        indicadores.append({"indicador": label, "valor_atual": valor})
    paineis = {
        SCOPE_LABELS[scope]: _panel_url(scope) for scope in _scopes_in(scopes)
    }
    contexto = {
        "canal": "WhatsApp do BP Data Studio (Beneficente Portuguesa do Pará)",
        "data_hora": f"{_local().strftime('%d/%m/%Y às %H:%M')} (horário de Belém)",
        "indicadores_liberados": indicadores,
        "paineis": paineis,
        "regras_de_resposta": [
            "Responda em no máximo 6 linhas, em texto simples de WhatsApp (negrito com *asteriscos*), tom cordial e direto.",
            "Use só os valores acima. Se a pergunta for sobre algo que não está aqui, "
            "diga que esse dado ainda não está disponível pelo WhatsApp e indique o painel.",
            "Sem histórico de dias anteriores: não afirme tendência (subiu/caiu) que não dá pra ver aqui.",
        ],
    }
    if history:
        contexto["conversa_recente"] = [
            {"usuario": pergunta, "assistente": resposta} for pergunta, resposta in history
        ]
    return json.dumps(contexto, ensure_ascii=False)


def build_reply(
    contact_name: str,
    scopes: list[str],
    text: str | None,
    *,
    has_media: bool = False,
    evaluator: MetricEvaluator = cached_evaluate_metric,
    ai_answerer: AIAnswerer | None = None,
    history: list[tuple[str, str]] | None = None,
    now: datetime | None = None,
) -> tuple[str, str]:
    """(comando, resposta) para um contato já autorizado. Usada pelo webhook e
    pelo simulador da tela. Comando "ignored" volta com resposta vazia: nada
    é enviado."""
    intent = understand(text, has_media=has_media)
    command = intent.command
    if command == "ignored":
        return "ignored", ""
    if command == "media":
        return "media", "No momento só consigo ler mensagens de texto. Envie sua pergunta por escrito."
    if command == "bye":
        return "bye", "Até mais. Quando precisar, é só enviar uma mensagem."
    if command == "thanks":
        return "thanks", "Por nada. Quando precisar, é só chamar."
    if command == "greeting":
        return "greeting", render_greeting(contact_name, scopes, evaluator, now=now)
    if command == "vote_failed":
        return "vote_failed", (
            "Não consegui registrar sua escolha na enquete. "
            "Envie *menu* para tentar de novo ou escreva sua pergunta."
        )
    if command == "menu":
        return "menu", render_menu(contact_name, scopes, ai_answerer is not None)
    if command == "status":
        return command, render_summary(scopes, evaluator, now=now)
    if command in ("faturamento", "prontuario"):
        if command not in _scopes_in(scopes):
            return command, (
                f"Seu número não tem acesso aos indicadores de {SCOPE_LABELS[command]}. "
                "Envie *menu* para ver o que está liberado."
            )
        return command, render_summary(
            scopes, evaluator, only_scope=command, metric_keys=intent.metric_keys, now=now
        )
    if command == "metric" and intent.number is not None:
        return command, render_metric(intent.number, scopes, evaluator, now=now)
    if command == "painel":
        return command, render_panels(scopes)
    if command == "ai" and intent.question:
        if ai_answerer is None:
            return "not_understood", render_not_understood(scopes)
        resposta = ai_answerer(intent.question, build_ai_context(scopes, evaluator, history))
        return "ai", resposta.strip()[:MAX_REPLY_CHARS]
    return "ignored", ""


RATE_LIMIT_TEXT = (
    "Muitas consultas em sequência. Aguarde alguns minutos e tente novamente."
)


# ---------------------------------------------------------------------------
# WAHA
# ---------------------------------------------------------------------------
def configured() -> bool:
    settings = get_settings()
    return bool(settings.waha_base_url and settings.waha_api_key)


def _waha_headers() -> dict[str, str]:
    return {"X-Api-Key": get_settings().waha_api_key}


def resolve_phone(chat_id: str, payload: dict, session: str) -> str | None:
    """Telefone de quem mandou. Com o GOWS o remetente pode vir como LID
    ('123456@lid'), que não é telefone — aí tenta o SenderAlt do evento e,
    se não tiver, pergunta ao WAHA (/api/{session}/lids/{lid})."""
    if not chat_id.endswith("@lid"):
        return normalize_phone(jid_digits(chat_id))

    info = ((payload.get("_data") or {}).get("Info") or {}) if isinstance(payload, dict) else {}
    for candidate in (info.get("SenderAlt"), info.get("RecipientAlt")):
        if candidate and "@lid" not in str(candidate):
            phone = normalize_phone(jid_digits(candidate))
            if phone:
                return phone

    if not configured():
        return None
    settings = get_settings()
    try:
        response = httpx.get(
            f"{settings.waha_base_url.rstrip('/')}/api/{quote(session)}/lids/{quote(chat_id)}",
            headers=_waha_headers(),
            timeout=10,
        )
        if response.is_success:
            body = response.json()
            return normalize_phone(jid_digits((body or {}).get("pn")))
    except (httpx.HTTPError, ValueError):
        logger.exception("whatsapp_bot_lid_lookup_failed")
    return None


def resolve_chat_id(phone: str) -> str:
    """Chat do WhatsApp para iniciar conversa com um telefone cadastrado.
    Pergunta ao WAHA (resolve o 9 extra); se não der, usa '<telefone>@c.us'."""
    fallback = f"{phone}@c.us"
    if not configured():
        return fallback
    settings = get_settings()
    try:
        response = httpx.get(
            f"{settings.waha_base_url.rstrip('/')}/api/contacts/check-exists",
            headers=_waha_headers(),
            params={"phone": phone, "session": settings.waha_session},
            timeout=10,
        )
        if response.is_success:
            body = response.json() or {}
            if body.get("numberExists") and body.get("chatId"):
                return str(body["chatId"])
    except (httpx.HTTPError, ValueError):
        logger.exception("whatsapp_bot_check_exists_failed")
    return fallback


def send_text(chat_id: str, text: str, session: str) -> tuple[bool, str | None]:
    if not configured():
        return False, "WAHA não configurado (WAHA_BASE_URL/WAHA_API_KEY)"
    settings = get_settings()
    try:
        response = httpx.post(
            f"{settings.waha_base_url.rstrip('/')}/api/sendText",
            headers=_waha_headers(),
            json={"session": session, "chatId": chat_id, "text": text},
            timeout=20,
        )
    except httpx.HTTPError as exc:
        return False, f"Falha de comunicação com o WAHA: {exc.__class__.__name__}"
    if not response.is_success:
        return False, f"WAHA HTTP {response.status_code}: {response.text[:300]}"
    return True, None


@functools.lru_cache(maxsize=8)
def _button_image(title: str) -> dict | None:
    """Imagem do botão (a mesma dos alertas), gerada uma vez por painel."""
    try:
        from app.notify.whatsapp_button import panel_button_image

        return panel_button_image(title)
    except Exception:
        logger.exception("whatsapp_bot_button_image_failed")
        return None


def send_panel_button(chat_id: str, url: str, session: str) -> tuple[bool, str | None]:
    """Botão do painel: prévia de link customizada com imagem de botão —
    tocar nela abre o painel. WhatsApp Web não oficial não tem botão de URL
    de verdade (só a Cloud API da Meta). Se o WAHA recusar, manda o link em
    texto pra pessoa não ficar sem acesso."""
    if not configured():
        return False, "WAHA não configurado (WAHA_BASE_URL/WAHA_API_KEY)"
    settings = get_settings()
    title = panel_title(url)
    body: dict = {
        "session": session,
        "chatId": chat_id,
        "text": f"{title}: {url}",
        "linkPreviewHighQuality": True,
        "preview": {"url": url, "title": "Abrir painel completo", "description": title},
    }
    image = _button_image(title)
    if image:
        body["preview"]["image"] = image
    erro = None
    try:
        response = httpx.post(
            f"{settings.waha_base_url.rstrip('/')}/api/send/link-custom-preview",
            headers=_waha_headers(),
            json=body,
            timeout=60,
        )
        if response.is_success:
            return True, None
        erro = f"Botão: WAHA HTTP {response.status_code}: {response.text[:200]}"
    except httpx.HTTPError as exc:
        erro = f"Botão: falha de comunicação com o WAHA: {exc.__class__.__name__}"
    ok, detail = send_text(chat_id, f"{BUTTON_PREFIX}{url}", session)
    return ok, erro if ok else (detail or erro)


def send_poll(chat_id: str, options: list[str], session: str) -> tuple[bool, str | None]:
    """Menu como enquete do WhatsApp (aparece e funciona no celular e no PC)."""
    if not configured():
        return False, "WAHA não configurado (WAHA_BASE_URL/WAHA_API_KEY)"
    settings = get_settings()
    try:
        response = httpx.post(
            f"{settings.waha_base_url.rstrip('/')}/api/sendPoll",
            headers=_waha_headers(),
            json={
                "session": session,
                "chatId": chat_id,
                "poll": {"name": MENU_POLL_NAME, "options": options[:12], "multipleAnswers": False},
            },
            timeout=20,
        )
    except httpx.HTTPError as exc:
        return False, f"Enquete: falha de comunicação com o WAHA: {exc.__class__.__name__}"
    if not response.is_success:
        return False, f"Enquete: WAHA HTTP {response.status_code}: {response.text[:200]}"
    return True, None


def _waha_presence(chat_id: str, session: str, endpoint: str) -> None:
    """Marca como lida / "digitando…" — só capricho visual: falha é ignorada."""
    if not configured():
        return
    settings = get_settings()
    try:
        httpx.post(
            f"{settings.waha_base_url.rstrip('/')}/api/{endpoint}",
            headers=_waha_headers(),
            json={"session": session, "chatId": chat_id},
            timeout=5,
        )
    except httpx.HTTPError:
        logger.debug("whatsapp_bot_presence_failed", extra={"endpoint": endpoint})


def send_seen_and_typing(chat_id: str, session: str) -> None:
    _waha_presence(chat_id, session, "sendSeen")
    _waha_presence(chat_id, session, "startTyping")


# ---------------------------------------------------------------------------
# Histórico curto (só contexto pra IA)
# ---------------------------------------------------------------------------
def recent_history(db: Session, contact_id: int, current: datetime) -> list[tuple[str, str]]:
    """Últimas perguntas/respostas recentes, mais antiga primeiro."""
    rows = db.scalars(
        select(WhatsAppBotMessage)
        .where(
            WhatsAppBotMessage.contact_id == contact_id,
            WhatsAppBotMessage.status == STATUS_ANSWERED,
            WhatsAppBotMessage.created_at >= current - AI_HISTORY_WINDOW,
        )
        .order_by(WhatsAppBotMessage.id.desc())
        .limit(AI_HISTORY_TURNS)
    ).all()
    return [
        (row.text_in or "", (row.reply or "")[:600])
        for row in reversed(rows)
        if row.text_in and row.reply
    ]


# ---------------------------------------------------------------------------
# Webhook
# ---------------------------------------------------------------------------
@dataclass
class InboundMessage:
    message_id: str | None
    chat_id: str
    text: str
    has_media: bool
    session: str
    raw: dict


def parse_webhook(body: dict) -> InboundMessage | None:
    """Evento do WAHA -> mensagem a avaliar, ou None se for pra ignorar
    (mensagem própria, grupo, status, evento que não é mensagem)."""
    if isinstance(body, dict) and body.get("event") in ("poll.vote", "poll.vote.failed"):
        return _parse_vote(body)
    if not isinstance(body, dict) or body.get("event") != "message":
        return None
    payload = body.get("payload") or {}
    if not isinstance(payload, dict) or payload.get("fromMe"):
        return None
    chat_id = str(payload.get("from") or "")
    if not chat_id or chat_id.endswith(_IGNORED_CHAT_SUFFIXES):
        return None
    message_id = payload.get("id")
    if isinstance(message_id, dict):
        message_id = message_id.get("_serialized") or message_id.get("id")
    return InboundMessage(
        message_id=str(message_id)[:200] if message_id else None,
        chat_id=chat_id[:80],
        text=str(payload.get("body") or "")[:2000],
        has_media=bool(payload.get("hasMedia")),
        session=str(body.get("session") or get_settings().waha_session),
        raw=payload,
    )


def _parse_vote(body: dict) -> InboundMessage | None:
    """Voto na enquete do menu -> mensagem com o texto da opção escolhida.
    Só vale voto em enquete mandada pelo próprio bot (poll.fromMe)."""
    payload = body.get("payload") or {}
    vote = payload.get("vote") if isinstance(payload, dict) else None
    poll = payload.get("poll") if isinstance(payload, dict) else None
    if not isinstance(vote, dict) or not isinstance(poll, dict):
        return None
    if vote.get("fromMe") or not poll.get("fromMe"):
        return None
    chat_id = str(vote.get("from") or "")
    if not chat_id or chat_id.endswith(_IGNORED_CHAT_SUFFIXES):
        return None
    if body.get("event") == "poll.vote.failed":
        texto = VOTE_FAILED_TEXT
    else:
        escolhidas = [str(opcao) for opcao in (vote.get("selectedOptions") or []) if opcao]
        if not escolhidas:
            return None  # desmarcou o voto
        texto = escolhidas[0]
    vote_id = vote.get("id")
    if isinstance(vote_id, dict):
        vote_id = vote_id.get("_serialized") or vote_id.get("id")
    return InboundMessage(
        message_id=f"vote:{vote_id}"[:200] if vote_id else None,
        chat_id=chat_id[:80],
        text=texto[:2000],
        has_media=False,
        session=str(body.get("session") or get_settings().waha_session),
        raw=vote,
    )


def _find_contact(db: Session, phone: str | None) -> WhatsAppContact | None:
    if not phone:
        return None
    return db.scalar(select(WhatsAppContact).where(WhatsAppContact.phone_key == phone_key(phone)))


def _recent_count(db: Session, chat_id: str, since: datetime, status: str) -> int:
    return db.scalar(
        select(func.count(WhatsAppBotMessage.id)).where(
            WhatsAppBotMessage.chat_id == chat_id,
            WhatsAppBotMessage.status == status,
            WhatsAppBotMessage.created_at >= since,
        )
    ) or 0


_DEFAULT = object()


def handle_message(
    db: Session,
    message: InboundMessage,
    *,
    evaluator: MetricEvaluator = cached_evaluate_metric,
    sender: Callable[[str, str, str], tuple[bool, str | None]] = send_text,
    button_sender: Callable[[str, str, str], tuple[bool, str | None]] = send_panel_button,
    poll_sender: Callable[[str, list[str], str], tuple[bool, str | None]] = send_poll,
    phone_resolver: Callable[[str, dict, str], str | None] = resolve_phone,
    ai_answerer: AIAnswerer | None | object = _DEFAULT,
    presence: Callable[[str, str], None] | None = _DEFAULT,  # type: ignore[assignment]
    now: datetime | None = None,
) -> WhatsAppBotMessage | None:
    current = now or datetime.now(UTC)
    answerer = default_ai_answerer() if ai_answerer is _DEFAULT else ai_answerer
    typing = send_seen_and_typing if presence is _DEFAULT else presence

    if message.message_id and db.scalar(
        select(WhatsAppBotMessage.id).where(WhatsAppBotMessage.message_id == message.message_id)
    ):
        return None  # reenvio do mesmo evento pelo WAHA

    phone = phone_resolver(message.chat_id, message.raw, message.session)
    contact = _find_contact(db, phone)

    # Número não cadastrado: silêncio total e sem guardar o conteúdo.
    # Fica só o registro (telefone + hora) para o admin ver quem tentou.
    if contact is None or not contact.is_active:
        log = WhatsAppBotMessage(
            message_id=message.message_id,
            chat_id=message.chat_id,
            phone=phone,
            contact_id=contact.id if contact else None,
            status=STATUS_IGNORED_UNAUTH,
            created_at=current,
        )
        db.add(log)
        db.commit()
        return log

    scopes = list(contact.scopes or [])
    command = understand(message.text, has_media=message.has_media).command

    # Só "ok", "beleza", emoji...: não responde (o bot não fica falando sozinho).
    if command == "ignored":
        log = WhatsAppBotMessage(
            message_id=message.message_id,
            chat_id=message.chat_id,
            phone=phone,
            contact_id=contact.id,
            command="ignored",
            status=STATUS_IGNORED,
            created_at=current,
        )
        db.add(log)
        db.commit()
        return log

    contact.last_message_at = current
    log = WhatsAppBotMessage(
        message_id=message.message_id,
        chat_id=message.chat_id,
        phone=phone,
        contact_id=contact.id,
        text_in=message.text,
        created_at=current,
    )

    respondidas = _recent_count(db, message.chat_id, current - RATE_LIMIT_WINDOW, STATUS_ANSWERED)
    if respondidas >= RATE_LIMIT_MAX:
        log.status = STATUS_RATE_LIMITED
        log.command = command
        avisadas = _recent_count(
            db, message.chat_id, current - RATE_LIMIT_WINDOW, STATUS_RATE_LIMITED
        )
        if not avisadas:
            log.reply = RATE_LIMIT_TEXT
            _, log.detail = sender(message.chat_id, RATE_LIMIT_TEXT, message.session)
        db.add(log)
        db.commit()
        return log

    if typing is not None:
        try:
            typing(message.chat_id, message.session)
        except Exception:
            logger.debug("whatsapp_bot_presence_failed")

    history = recent_history(db, contact.id, current) if command == "ai" else None
    try:
        command, reply = build_reply(
            contact.name,
            scopes,
            message.text,
            has_media=message.has_media,
            evaluator=evaluator,
            ai_answerer=answerer,
            history=history,
            now=current,
        )
    except Exception as exc:  # nunca deixa a pessoa sem resposta
        logger.exception("whatsapp_bot_reply_failed")
        command, reply = "error", "Não foi possível montar a resposta agora. Tente novamente em instantes."
        log.detail = f"{exc.__class__.__name__}: {exc}"[:500]

    log.command = command
    log.reply = reply
    texto, urls = split_buttons(reply)
    texto, tem_menu = split_menu(texto)
    ok, send_detail = sender(message.chat_id, texto, message.session) if texto else (True, None)
    detalhes = [send_detail] if send_detail else []
    if tem_menu:
        try:
            p_ok, p_detail = poll_sender(message.chat_id, menu_options(scopes), message.session)
        except Exception as exc:
            logger.exception("whatsapp_bot_poll_failed")
            p_ok, p_detail = False, f"Enquete: {exc.__class__.__name__}: {exc}"
        if not p_ok:
            # Sem enquete: manda o menu em texto pra pessoa não ficar sem opções.
            sender(message.chat_id, render_menu_text(contact.name, scopes, answerer is not None), message.session)
        if p_detail:
            detalhes.append(p_detail)
    # Botões depois do texto (o link não aparece no meio da mensagem).
    for url in urls:
        try:
            _, b_detail = button_sender(message.chat_id, url, message.session)
        except Exception as exc:
            logger.exception("whatsapp_bot_button_failed")
            b_detail = f"Botão: {exc.__class__.__name__}: {exc}"
        if b_detail:
            detalhes.append(b_detail)
    log.status = STATUS_ANSWERED if ok and command != "error" else STATUS_ERROR
    if detalhes:
        log.detail = " | ".join(d for d in [log.detail, *detalhes] if d)[:500]
    db.add(log)
    db.commit()
    return log


def handle_webhook(body: dict) -> None:
    """Chamado em background pelo endpoint do webhook (sessão própria)."""
    from app.database.postgres.session import SessionLocal

    message = parse_webhook(body)
    if message is None:
        return
    with SessionLocal() as db:
        try:
            handle_message(db, message)
        except Exception:
            db.rollback()
            logger.exception("whatsapp_bot_webhook_failed")


# ---------------------------------------------------------------------------
# Mensagem da manhã
# ---------------------------------------------------------------------------
def _morning_weekdays() -> set[int]:
    """WHATSAPP_BOT_MORNING_WEEKDAYS: 1=segunda ... 7=domingo."""
    dias = set()
    for parte in str(get_settings().whatsapp_bot_morning_weekdays).split(","):
        parte = parte.strip()
        if parte.isdigit() and 1 <= int(parte) <= 7:
            dias.add(int(parte))
    return dias


def _morning_start(local_now: datetime) -> datetime | None:
    bruto = str(get_settings().whatsapp_bot_morning_time).strip()
    match = re.fullmatch(r"(\d{1,2}):(\d{2})", bruto)
    if not match or int(match.group(1)) > 23 or int(match.group(2)) > 59:
        logger.warning("whatsapp_bot_morning_time_invalid", extra={"value": bruto})
        return None
    return local_now.replace(
        hour=int(match.group(1)), minute=int(match.group(2)), second=0, microsecond=0
    )


def morning_due(current: datetime) -> bool:
    local_now = current.astimezone(TZ_BELEM)
    if local_now.isoweekday() not in _morning_weekdays():
        return False
    inicio = _morning_start(local_now)
    return inicio is not None and inicio <= local_now < inicio + MORNING_SEND_WINDOW


def render_morning(
    contact_name: str,
    scopes: list[str],
    ai_on: bool = False,
    evaluator: MetricEvaluator = cached_evaluate_metric,
    *,
    now: datetime | None = None,
) -> str:
    """Resumo pronto do dia — a pessoa não precisa escolher nada pra ver os
    números; depois é só perguntar o que quiser, a qualquer hora."""
    linhas = [
        f"*{_with_name(_greeting_word(now), contact_name)}.*",
        f"Resumo de hoje do *BP Data Studio* · {_now_label(now)}",
        "",
        *_scope_blocks(scopes, evaluator),
        "",
        _hint(scopes),
    ]
    if ai_on:
        linhas.append('_Também respondo perguntas abertas, como "o que merece atenção hoje?"._')
    return "\n".join(linhas)


def render_welcome(
    contact_name: str,
    scopes: list[str],
    evaluator: MetricEvaluator = cached_evaluate_metric,
    *,
    now: datetime | None = None,
) -> str:
    """Primeira mensagem pra um contato recém-cadastrado: apresentação + resumo."""
    linhas = [
        f"*{_with_name('Olá', contact_name)}.* Aqui é o assistente de indicadores do *BP Data Studio*.",
        "A partir de agora você recebe um resumo dos indicadores toda manhã (dias úteis) "
        "e pode me perguntar o que precisar, a qualquer hora.",
        "",
        f"Indicadores atualizados · {_now_label(now)}",
        "",
        *_scope_blocks(scopes, evaluator),
        "",
        _hint(scopes),
    ]
    return "\n".join(linhas)


def send_welcome(
    db: Session,
    contact: WhatsAppContact,
    *,
    evaluator: MetricEvaluator = cached_evaluate_metric,
    sender: Callable[[str, str, str], tuple[bool, str | None]] = send_text,
    chat_resolver: Callable[[str], str] = resolve_chat_id,
    now: datetime | None = None,
) -> WhatsAppBotMessage:
    """Manda as boas-vindas (com o resumo do momento) e registra no histórico."""
    current = now or datetime.now(UTC)
    texto = render_welcome(contact.name, list(contact.scopes or []), evaluator, now=current)
    try:
        chat_id = chat_resolver(contact.phone)
        ok, detail = sender(chat_id, texto, get_settings().waha_session)
    except Exception as exc:
        logger.exception("whatsapp_bot_welcome_failed", extra={"contact_id": contact.id})
        chat_id, ok, detail = f"{contact.phone}@c.us", False, f"{exc.__class__.__name__}: {exc}"
    log = WhatsAppBotMessage(
        chat_id=chat_id[:80],
        phone=contact.phone,
        contact_id=contact.id,
        command="welcome",
        reply=texto,
        status=STATUS_ANSWERED if ok else STATUS_ERROR,
        detail=(detail or None) and detail[:500],
        created_at=current,
    )
    db.add(log)
    db.commit()
    return log


def run_morning_messages(
    db: Session,
    *,
    now: datetime | None = None,
    sender: Callable[[str, str, str], tuple[bool, str | None]] = send_text,
    chat_resolver: Callable[[str], str] = resolve_chat_id,
    evaluator: MetricEvaluator = cached_evaluate_metric,
    ai_on: bool | None = None,
    pause_seconds: float = MORNING_PAUSE_SECONDS,
) -> int:
    """Manda o resumo da manhã (uma vez por dia) a cada contato ativo.
    Chamado a cada ciclo do agendador; fora do horário não faz nada."""
    settings = get_settings()
    if not settings.whatsapp_bot_morning_enabled:
        return 0
    if sender is send_text and not configured():
        return 0
    current = now or datetime.now(UTC)
    if not morning_due(current):
        return 0

    local_now = current.astimezone(TZ_BELEM)
    inicio_do_dia = local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    ia_ligada = (default_ai_answerer() is not None) if ai_on is None else ai_on

    contatos = db.scalars(
        select(WhatsAppContact)
        .where(WhatsAppContact.is_active.is_(True))
        .order_by(WhatsAppContact.id)
    ).all()
    enviados = 0
    for contato in contatos:
        ja_foi = db.scalar(
            select(WhatsAppBotMessage.id)
            .where(
                WhatsAppBotMessage.contact_id == contato.id,
                WhatsAppBotMessage.command == "morning",
                WhatsAppBotMessage.created_at >= inicio_do_dia,
            )
            .limit(1)
        )
        if ja_foi:
            continue
        texto = render_morning(
            contato.name, list(contato.scopes or []), ia_ligada, evaluator, now=current
        )
        try:
            chat_id = chat_resolver(contato.phone)
            ok, detail = sender(chat_id, texto, settings.waha_session)
        except Exception as exc:
            logger.exception("whatsapp_bot_morning_failed", extra={"contact_id": contato.id})
            chat_id, ok, detail = f"{contato.phone}@c.us", False, f"{exc.__class__.__name__}: {exc}"
        db.add(
            WhatsAppBotMessage(
                chat_id=chat_id[:80],
                phone=contato.phone,
                contact_id=contato.id,
                command="morning",
                reply=texto,
                status=STATUS_MORNING_SENT if ok else STATUS_MORNING_ERROR,
                detail=(detail or None) and detail[:500],
                created_at=current,
            )
        )
        db.commit()
        if ok:
            enviados += 1
            if pause_seconds:
                time.sleep(pause_seconds)
    return enviados
