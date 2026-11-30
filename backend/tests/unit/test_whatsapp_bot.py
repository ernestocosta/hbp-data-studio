from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.models.platform  # noqa: F401
from app.database.postgres.session import Base
from app.models.whatsapp_bot import WhatsAppBotMessage, WhatsAppContact
from app.services import whatsapp_bot_service as bot

# Quarta-feira, 07/10/2026 — 10:35 UTC = 07:35 em Belém.
AGORA = datetime(2026, 10, 7, 10, 35, tzinfo=UTC)


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def _evaluator(key: str) -> float:
    return {"faturamento.valor_total": 1234567.891}.get(key, 42.0)


class _Sender:
    def __init__(self, ok: bool = True) -> None:
        self.ok = ok
        self.sent: list[tuple[str, str]] = []

    def __call__(self, chat_id: str, text: str, session: str):
        self.sent.append((chat_id, text))
        return self.ok, None if self.ok else "falhou"


class _IA:
    def __init__(self, resposta: str = "Resposta da IA") -> None:
        self.resposta = resposta
        self.chamadas: list[tuple[str, str]] = []

    def __call__(self, question: str, context: str) -> str:
        self.chamadas.append((question, context))
        return self.resposta


def _contact(db, phone="5591988887777", scopes=None, active=True):
    contact = WhatsAppContact(
        name="Maria Souza",
        phone=phone,
        phone_key=bot.phone_key(phone),
        scopes=scopes or ["*"],
        is_active=active,
        created_by="admin",
    )
    db.add(contact)
    db.commit()
    return contact


def _event(text="menu", chat="5591988887777@c.us", msg_id="m1", **payload):
    return {
        "event": "message",
        "session": "default",
        "payload": {"id": msg_id, "from": chat, "body": text, "fromMe": False, **payload},
    }


def _resolver(chat_id, payload, session):
    return bot.normalize_phone(bot.jid_digits(chat_id))


class _Botoes:
    def __init__(self, ok: bool = True) -> None:
        self.ok = ok
        self.urls: list[str] = []

    def __call__(self, chat_id: str, url: str, session: str):
        self.urls.append(url)
        return self.ok, None if self.ok else "botão falhou"


class _Enquetes:
    def __init__(self, ok: bool = True) -> None:
        self.ok = ok
        self.enviadas: list[list[str]] = []

    def __call__(self, chat_id: str, options: list[str], session: str):
        self.enviadas.append(options)
        return self.ok, None if self.ok else "enquete falhou"


def _send(db, text, *, msg_id, sender, ia=None, now=AGORA, chat="5591988887777@c.us", botoes=None,
          enquetes=None, body=None):
    return bot.handle_message(
        db,
        bot.parse_webhook(body or _event(text, chat=chat, msg_id=msg_id)),
        evaluator=_evaluator,
        sender=sender,
        button_sender=botoes if botoes is not None else _Botoes(),
        poll_sender=enquetes if enquetes is not None else _Enquetes(),
        phone_resolver=_resolver,
        ai_answerer=ia,
        presence=None,
        now=now,
    )


def test_phone_key_casa_com_e_sem_nono_digito() -> None:
    assert bot.phone_key("5591988887777") == bot.phone_key("559188887777")
    assert bot.phone_key("551133334444") == "551133334444"


@pytest.mark.parametrize(
    ("texto", "comando", "metricas"),
    [
        ("Menu", "menu", None),
        ("o que você faz?", "menu", None),
        ("STATUS", "status", None),
        ("Como estão os indicadores hoje?", "status", None),
        ("prontuário", "prontuario", None),
        ("Como está a fila de prontuários?", "prontuario", None),
        ("e a fila crítica?", "prontuario", ("prontuario.qtd_critico",)),
        ("qual o faturamento de hoje?", "faturamento", None),
        ("Quantas contas estão fora do prazo?", "faturamento",
         ("faturamento.qtd_fora_prazo", "faturamento.valor_fora_prazo")),
        ("bom dia, quanto temos de contas retidas?", "faturamento",
         ("faturamento.qtd_contas", "faturamento.valor_total")),
        ("Prontuários críticos (90+ dias)", "prontuario", ("prontuario.qtd_critico",)),
        ("Resumo dos indicadores", "status", None),
        ("Abrir painéis", "painel", None),
        ("me manda o link do painel", "painel", None),
        ("Bom dia!", "greeting", None),
        ("oi, tudo bem?", "greeting", None),
        ("obrigado!", "thanks", None),
        ("valeu", "thanks", None),
        ("tchau", "bye", None),
        ("sair", "bye", None),
        ("ok", "ignored", None),
        ("beleza", "ignored", None),
        ("👍", "ignored", None),
        ("", "ignored", None),
        ("qual a previsão do tempo?", "ai", None),
        ("me passa o contato do suporte", "ai", None),
    ],
)
def test_understand(texto, comando, metricas) -> None:
    intent = bot.understand(texto)
    assert intent.command == comando
    assert intent.metric_keys == metricas


def test_numero_vira_indicador() -> None:
    assert bot.parse_command(" 3 ") == ("metric", 3)


def test_parse_webhook_ignora_proprias_grupos_status_e_outros_eventos() -> None:
    assert bot.parse_webhook(_event(fromMe=True)) is None
    assert bot.parse_webhook(_event(chat="1203630@g.us")) is None
    assert bot.parse_webhook(_event(chat="status@broadcast")) is None
    assert bot.parse_webhook({"event": "session.status", "payload": {}}) is None
    msg = bot.parse_webhook(_event("oi"))
    assert msg is not None and msg.text == "oi" and msg.message_id == "m1"


def test_numero_nao_autorizado_fica_em_silencio_e_sem_texto(db) -> None:
    sender = _Sender()
    for msg_id in ("a", "b"):
        _send(db, "Preciso de toner no 8º andar", msg_id=msg_id, sender=sender)
    assert sender.sent == []
    logs = db.query(WhatsAppBotMessage).all()
    assert [m.status for m in logs] == ["ignored_unauth", "ignored_unauth"]
    assert all(m.text_in is None and m.reply is None for m in logs)


def test_bot_sempre_ativo_responde_a_qualquer_hora(db) -> None:
    """Sem conversa aberta: horas depois, sem nada antes, pergunta livre é respondida."""
    _contact(db)
    sender = _Sender()
    log = _send(db, "Quantas contas estão fora do prazo?", msg_id="x1", sender=sender,
                now=AGORA + timedelta(hours=6))
    assert log.status == "answered" and log.command == "faturamento"
    texto = sender.sent[-1][1]
    assert "Contas fora do prazo" in texto and "Valor fora do prazo" in texto
    assert "Contas retidas" not in texto  # resposta focada no que foi perguntado

    log = _send(db, "e a fila crítica?", msg_id="x2", sender=sender,
                now=AGORA + timedelta(days=2))
    assert log.status == "answered" and "Críticos (90+ dias)" in sender.sent[-1][1]


def test_saudacao_ja_traz_o_resumo(db) -> None:
    _contact(db)
    sender = _Sender()
    log = _send(db, "Bom dia, tudo bem?", msg_id="g1", sender=sender)
    assert log.command == "greeting"
    texto = sender.sent[0][1]
    assert texto.startswith("*Bom dia, Maria.*")
    assert "*Faturamento*" in texto and "*Prontuário*" in texto
    assert "R$ 1.234.567,89" in texto


def test_confirmacao_solta_nao_recebe_resposta(db) -> None:
    _contact(db)
    sender = _Sender()
    log = _send(db, "ok", msg_id="k1", sender=sender)
    assert sender.sent == [] and log.status == "ignored" and log.text_in is None


def test_contato_autorizado_recebe_resumo_formatado(db) -> None:
    _contact(db, phone="5591988887777")
    sender = _Sender()
    # WhatsApp devolveu o número sem o 9 — tem que casar mesmo assim.
    log = _send(db, "status", msg_id="s1", sender=sender, chat="559188887777@c.us")
    assert log.status == "answered" and log.command == "status"
    texto = sender.sent[0][1]
    assert "*Faturamento*" in texto and "*Prontuário*" in texto
    assert "R$ 1.234.567,89" in texto


def test_escopo_limita_os_indicadores(db) -> None:
    _contact(db, scopes=["prontuario"])
    sender = _Sender()
    _send(db, "faturamento", msg_id="f1", sender=sender)
    assert "não tem acesso" in sender.sent[0][1]
    _, menu = bot.build_reply("Maria", ["prontuario"], "menu")
    assert "Contas retidas" not in menu and "Prontuários críticos (90+ dias)" in menu


def test_evento_repetido_nao_responde_duas_vezes(db) -> None:
    _contact(db)
    sender = _Sender()
    for _ in range(2):
        _send(db, "menu", msg_id="dup", sender=sender)
    assert len(sender.sent) == 1


def test_falha_no_oracle_nao_derruba_resposta() -> None:
    def quebra(_key):
        raise RuntimeError("oracle fora")

    command, texto = bot.build_reply("Maria", ["*"], "status", evaluator=quebra)
    assert command == "status"
    assert "indisponível no momento" in texto


def test_pergunta_livre_vai_para_ia_com_contexto(db) -> None:
    _contact(db)
    sender = _Sender()
    ia = _IA("Hoje o ponto de atenção é a fila crítica.")
    _send(db, "status", msg_id="a1", sender=sender, ia=ia)
    log = _send(db, "o que merece mais atenção hoje?", msg_id="a2", sender=sender, ia=ia,
                now=AGORA + timedelta(minutes=2))
    assert log.command == "ai" and log.status == "answered"
    assert sender.sent[-1][1] == "Hoje o ponto de atenção é a fila crítica."
    pergunta, contexto = ia.chamadas[0]
    assert pergunta == "o que merece mais atenção hoje?"
    # contexto leva só valores agregados + a conversa recente
    assert "R$ 1.234.567,89" in contexto and "conversa_recente" in contexto


def test_sem_ia_pergunta_desconhecida_ganha_dica(db) -> None:
    _contact(db)
    sender = _Sender()
    log = _send(db, "qual a previsão do tempo?", msg_id="n1", sender=sender, ia=None)
    assert log.command == "not_understood" and log.status == "answered"
    assert "Não consegui identificar" in sender.sent[-1][1]


def test_digitando_e_chamado_antes_de_responder(db) -> None:
    _contact(db)
    sender = _Sender()
    chamadas = []
    bot.handle_message(
        db,
        bot.parse_webhook(_event("status", msg_id="t1")),
        evaluator=_evaluator,
        sender=sender,
        button_sender=_Botoes(),
        poll_sender=_Enquetes(),
        phone_resolver=_resolver,
        ai_answerer=None,
        presence=lambda chat, session: chamadas.append(chat),
        now=AGORA,
    )
    assert chamadas == ["5591988887777@c.us"] and len(sender.sent) == 1


# ---------------------------------------------------------------------------
# Botão do painel (o link não vai no texto)
# ---------------------------------------------------------------------------
def test_resposta_focada_manda_botao_do_painel_sem_link_no_texto(db) -> None:
    _contact(db)
    sender = _Sender()
    botoes = _Botoes()
    log = _send(db, "fora do prazo", msg_id="b1", sender=sender, botoes=botoes)
    assert log.status == "answered"
    texto = sender.sent[0][1]
    assert "http" not in texto and "Contas fora do prazo" in texto
    assert botoes.urls == ["http://SEU_SERVIDOR:8088/faturamento"]


def test_painel_manda_um_botao_por_escopo(db) -> None:
    _contact(db)
    sender = _Sender()
    botoes = _Botoes()
    _send(db, "painel", msg_id="b2", sender=sender, botoes=botoes)
    assert "http" not in sender.sent[0][1]
    assert [u.rsplit("/", 1)[-1] for u in botoes.urls] == ["faturamento", "tramites"]


def test_resumo_geral_nao_manda_botao(db) -> None:
    _contact(db)
    botoes = _Botoes()
    _send(db, "bom dia", msg_id="b3", sender=_Sender(), botoes=botoes)
    assert botoes.urls == []


def test_falha_no_botao_nao_derruba_a_resposta(db) -> None:
    _contact(db)
    log = _send(db, "faturamento", msg_id="b4", sender=_Sender(), botoes=_Botoes(ok=False))
    assert log.status == "answered" and "botão falhou" in (log.detail or "")


def test_split_buttons_e_titulo() -> None:
    texto, urls = bot.split_buttons("*Faturamento*\n• A: *1*\nAbrir painel completo: http://x/faturamento")
    assert texto == "*Faturamento*\n• A: *1*" and urls == ["http://x/faturamento"]
    assert bot.panel_title("http://x/prontuario/tramites") == "Painel de Prontuário"


def test_sem_emoji_nas_respostas() -> None:
    import re

    emoji = re.compile("[\U0001F300-\U0001FAFF\u2600-\u27BF]")
    for pergunta in ("bom dia", "status", "fora do prazo", "fila crítica", "painel", "menu", "1", "xyz abc"):
        _, texto = bot.build_reply("Maria", ["*"], pergunta, evaluator=_evaluator)
        assert not emoji.search(texto), (pergunta, texto)


# ---------------------------------------------------------------------------
# Menu em enquete
# ---------------------------------------------------------------------------
def _voto(opcoes, *, vote_id="v1", poll_from_me=True, event="poll.vote", voter="5591988887777@c.us"):
    return {
        "event": event,
        "session": "default",
        "payload": {
            "vote": {"id": vote_id, "from": voter, "fromMe": False, "selectedOptions": opcoes},
            "poll": {"id": "p1", "fromMe": poll_from_me},
        },
    }


def test_menu_manda_enquete_com_opcoes_do_escopo(db) -> None:
    _contact(db, scopes=["faturamento"])
    sender = _Sender()
    enquetes = _Enquetes()
    log = _send(db, "menu", msg_id="p1", sender=sender, enquetes=enquetes)
    assert log.status == "answered" and len(sender.sent) == 1
    assert "Menu de opções" not in sender.sent[0][1]
    assert enquetes.enviadas == [
        ["Resumo dos indicadores", "Contas retidas", "Contas fora do prazo", "Abrir painéis"]
    ]


def test_sem_enquete_manda_menu_em_texto(db) -> None:
    _contact(db)
    sender = _Sender()
    log = _send(db, "menu", msg_id="p2", sender=sender, enquetes=_Enquetes(ok=False))
    assert len(sender.sent) == 2 and "*1* · Contas retidas" in sender.sent[1][1]
    assert "enquete falhou" in (log.detail or "")


def test_voto_na_enquete_responde_a_opcao(db) -> None:
    _contact(db)
    sender = _Sender()
    botoes = _Botoes()
    log = _send(db, None, msg_id=None, sender=sender, botoes=botoes,
                body=_voto(["Prontuários críticos (90+ dias)"]))
    assert log.status == "answered" and log.command == "prontuario"
    assert "Críticos (90+ dias)" in sender.sent[0][1] and "Em atenção" not in sender.sent[0][1]
    assert botoes.urls[0].endswith("/prontuario/tramites")


def test_voto_repetido_desmarcado_ou_de_outra_enquete_e_ignorado(db) -> None:
    _contact(db)
    sender = _Sender()
    _send(db, None, msg_id=None, sender=sender, body=_voto(["Contas retidas"], vote_id="dup"))
    _send(db, None, msg_id=None, sender=sender, body=_voto(["Contas retidas"], vote_id="dup"))
    assert len(sender.sent) == 1
    assert bot.parse_webhook(_voto([])) is None
    assert bot.parse_webhook(_voto(["Contas retidas"], poll_from_me=False)) is None


def test_voto_que_falhou_pede_pra_tentar_de_novo(db) -> None:
    _contact(db)
    sender = _Sender()
    log = _send(db, None, msg_id=None, sender=sender, body=_voto([], event="poll.vote.failed"))
    assert log.command == "vote_failed" and "Envie *menu*" in sender.sent[0][1]


def test_voto_de_numero_nao_cadastrado_e_ignorado(db) -> None:
    sender = _Sender()
    log = _send(db, None, msg_id=None, sender=sender, body=_voto(["Contas retidas"]))
    assert log.status == "ignored_unauth" and sender.sent == []


# ---------------------------------------------------------------------------
# Mensagem da manhã
# ---------------------------------------------------------------------------
def test_mensagem_da_manha_traz_resumo_pronto_uma_vez_por_dia(db) -> None:
    _contact(db)
    _contact(db, phone="5591977776666", active=False)
    sender = _Sender()

    kwargs = dict(sender=sender, chat_resolver=lambda p: f"{p}@c.us", evaluator=_evaluator,
                  ai_on=False, pause_seconds=0)
    assert bot.run_morning_messages(db, now=AGORA, **kwargs) == 1
    chat_id, texto = sender.sent[0]
    assert chat_id == "5591988887777@c.us"
    assert texto.startswith("*Bom dia, Maria.*")
    assert "R$ 1.234.567,89" in texto and "*Prontuário*" in texto
    assert "30 min" not in texto and "*A* —" not in texto

    # mesmo dia: não repete
    assert bot.run_morning_messages(db, now=AGORA + timedelta(minutes=10), **kwargs) == 0


def test_boas_vindas_manda_apresentacao_e_resumo(db) -> None:
    contato = _contact(db, scopes=["faturamento"])
    sender = _Sender()
    log = bot.send_welcome(db, contato, evaluator=_evaluator, sender=sender,
                           chat_resolver=lambda p: f"{p}@c.us", now=AGORA)
    assert log.status == "answered" and log.command == "welcome"
    chat_id, texto = sender.sent[0]
    assert chat_id == "5591988887777@c.us"
    assert texto.startswith("*Olá, Maria.*") and "*Faturamento*" in texto and "*Prontuário*" not in texto


def test_boas_vindas_com_falha_fica_registrada(db) -> None:
    contato = _contact(db)
    log = bot.send_welcome(db, contato, evaluator=_evaluator, sender=_Sender(ok=False),
                           chat_resolver=lambda p: f"{p}@c.us", now=AGORA)
    assert log.status == "error" and log.detail == "falhou"


def test_mensagem_da_manha_respeita_horario_e_dia(db) -> None:
    _contact(db)
    sender = _Sender()
    kwargs = dict(sender=sender, chat_resolver=lambda p: f"{p}@c.us", evaluator=_evaluator,
                  ai_on=False, pause_seconds=0)
    # 06:00 em Belém: cedo demais
    assert bot.run_morning_messages(db, now=datetime(2026, 10, 7, 9, 0, tzinfo=UTC), **kwargs) == 0
    # 15:00 em Belém: passou da janela de 2h
    assert bot.run_morning_messages(db, now=datetime(2026, 10, 7, 18, 0, tzinfo=UTC), **kwargs) == 0
    # sábado 07:35
    assert bot.run_morning_messages(db, now=datetime(2026, 10, 10, 10, 35, tzinfo=UTC), **kwargs) == 0
    assert sender.sent == []


def test_inicio_mes_atual_usa_horario_de_belem():
    assert bot._inicio_mes_atual(AGORA) == date(2026, 10, 1)
    # 01/11 01:00 UTC ainda é 31/10 em Belém
    assert bot._inicio_mes_atual(datetime(2026, 11, 1, 1, 0, tzinfo=UTC)) == date(2026, 10, 1)
    assert bot._inicio_mes_atual(datetime(2026, 11, 19, 12, 0, tzinfo=UTC)) == date(2026, 11, 1)


def test_contas_retidas_do_bot_so_do_mes_atual(monkeypatch):
    chamadas = []

    class _Resumo:
        qtd_contas = 7
        valor_total = 1500.5

    def fake_resumo(**kwargs):
        chamadas.append(kwargs)
        return _Resumo()

    monkeypatch.setattr(bot.faturamento_service, "resumo_contas_retidas", fake_resumo)
    monkeypatch.setattr(bot, "_inicio_mes_atual", lambda now=None: date(2026, 11, 1))
    monkeypatch.setattr(bot, "evaluate_metric", lambda key: 99.0)

    assert bot.evaluate_bot_metric("faturamento.qtd_contas") == 7.0
    assert bot.evaluate_bot_metric("faturamento.valor_total") == 1500.5
    assert chamadas == [{"dt_inicio": date(2026, 11, 1)}] * 2
    # fora do prazo continua no universo dos anos vigentes
    assert bot.evaluate_bot_metric("faturamento.qtd_fora_prazo") == 99.0
