"""Cache das consultas dos visuais, junção de requisições iguais e fila por conexão.

Três peças, todas em memória do processo do backend (um uvicorn só — ver Dockerfile):

- "Cache": resultado guardado por chave, com validade (TTL) e limite de tamanho em MB
  (sai o menos usado, LRU). Duas instâncias: "linhas" (linhas brutas de fontes de outra
  conexão, ex.: TOTVS RM — nunca saem do backend, os filtros do usuário são aplicados
  depois) e "visuais" (resultado final de cada visual, já com os filtros ocultos e as
  permissões de quem pediu na chave).
- Junção ("single flight"): requisições iguais ao mesmo tempo viram uma consulta só no
  banco; as outras esperam e reaproveitam o resultado.
- "Limitador": no máximo N consultas simultâneas por conexão (ex.: 4 no TOTVS, 4 no
  Oracle MV), com fila por ordem de chegada. Quem está na fila continua "carregando".

Nada aqui escreve em banco nenhum: só guarda em memória o que um SELECT já trouxe.
"""

from __future__ import annotations

import collections
import contextlib
import contextvars
import hashlib
import json
import logging
import sys
import threading
import time
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger("hbp.cache")
if not logger.handlers:
    # Os loggers da aplicação não têm handler no uvicorn: sem isto o log do cache não
    # apareceria no "docker compose logs backend".
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s [cache] %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

# Status de uma busca no cache (vai no log, no /system/cache e na resposta do visual).
HIT = "HIT"  # veio do cache
MISS = "MISS"  # consultou o banco
JUNTOU = "JUNTOU"  # outra requisição igual já estava consultando: esperou e reaproveitou
FORCADO = "FORCADO"  # botão atualizar: ignorou o cache e consultou o banco
SEM_CACHE = "SEM_CACHE"  # validade 0: consultou o banco e não guardou


class EsperaEsgotada(ValueError):
    """Fila da conexão (ou consulta igual em andamento) demorou demais. ValueError para
    as rotas mostrarem a mensagem só no visual afetado, como os outros erros de consulta."""


# ---------------------------------------------------------------------------
# Tamanho aproximado (para o limite em MB)
# ---------------------------------------------------------------------------

def tamanho_aproximado(valor: Any, amostra: int = 40) -> int:
    """Estimativa barata do tamanho em bytes. Lista grande (84 mil linhas do TOTVS):
    mede uma amostra e multiplica, em vez de percorrer tudo."""
    if isinstance(valor, list):
        if not valor:
            return sys.getsizeof(valor)
        passo = max(1, len(valor) // amostra)
        medidos = valor[::passo][:amostra]
        media = sum(_tamanho_profundo(item) for item in medidos) / len(medidos)
        return int(sys.getsizeof(valor) + media * len(valor))
    if hasattr(valor, "model_dump_json"):
        try:
            return len(valor.model_dump_json()) * 2
        except Exception:  # pragma: no cover - modelo que não serializa
            return 64 * 1024
    return _tamanho_profundo(valor)


def _tamanho_profundo(valor: Any, profundidade: int = 0) -> int:
    tamanho = sys.getsizeof(valor)
    if profundidade > 3:
        return tamanho
    if isinstance(valor, dict):
        tamanho += sum(_tamanho_profundo(v, profundidade + 1) for v in valor.values())
    elif isinstance(valor, (list, tuple, set, frozenset)):
        tamanho += sum(_tamanho_profundo(v, profundidade + 1) for v in valor)
    return tamanho


def chave_de(*partes: Any) -> str:
    """Chave estável (sha256) de qualquer coisa serializável em JSON."""
    bruto = json.dumps(partes, sort_keys=True, default=str, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(bruto.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# Momento dos dados e "forçar" (contexto da requisição)
# ---------------------------------------------------------------------------

# Hora (epoch) em que os dados mais antigos usados nesta resposta saíram do banco:
# um visual calculado agora sobre linhas do TOTVS guardadas há 20 min mostra
# "Atualizado há 20 min", não "agora".
_momento: contextvars.ContextVar[float | None] = contextvars.ContextVar("hbp_cache_momento", default=None)
# Botão atualizar: também ignora o cache das linhas brutas da fonte.
_forcar_linhas: contextvars.ContextVar[bool] = contextvars.ContextVar("hbp_cache_forcar", default=False)


def iniciar_momento() -> None:
    _momento.set(None)


def marcar_momento(guardado_em: float) -> None:
    atual = _momento.get()
    _momento.set(guardado_em if atual is None else min(atual, guardado_em))


def momento() -> float | None:
    return _momento.get()


@contextlib.contextmanager
def forcando_linhas(forcar: bool) -> Iterator[None]:
    token = _forcar_linhas.set(bool(forcar))
    try:
        yield
    finally:
        _forcar_linhas.reset(token)


def forcar_linhas() -> bool:
    return _forcar_linhas.get()


# ---------------------------------------------------------------------------
# Registro (log e /system/cache)
# ---------------------------------------------------------------------------

_eventos: collections.deque[dict[str, Any]] = collections.deque(maxlen=300)
_eventos_trava = threading.Lock()


def registrar(evento: str, **dados: Any) -> None:
    registro = {"em": time.time(), "evento": evento, **dados}
    with _eventos_trava:
        _eventos.append(registro)
    detalhes = " ".join(f"{chave}={valor}" for chave, valor in dados.items() if valor is not None)
    logger.info("%s %s", evento, detalhes)


def eventos_recentes(limite: int = 100) -> list[dict[str, Any]]:
    with _eventos_trava:
        return list(_eventos)[-limite:][::-1]


# ---------------------------------------------------------------------------
# Cache LRU com validade + junção de requisições iguais
# ---------------------------------------------------------------------------

@dataclass
class _Entrada:
    valor: Any
    guardado_em: float  # epoch: "Atualizado há X min"
    vence_em: float  # monotonic
    tamanho: int
    tags: frozenset[str]


@dataclass
class _Voo:
    """Consulta em andamento: quem chega com a mesma chave espera por ela."""

    evento: threading.Event = field(default_factory=threading.Event)
    valor: Any = None
    guardado_em: float = 0.0
    erro: BaseException | None = None
    esperando: int = 0


class Cache:
    def __init__(self, nome: str, max_bytes: Callable[[], int], max_itens: int = 5000) -> None:
        self.nome = nome
        self._max_bytes = max_bytes
        self._max_itens = max_itens
        self._itens: collections.OrderedDict[str, _Entrada] = collections.OrderedDict()
        self._voos: dict[str, _Voo] = {}
        self._trava = threading.Lock()
        self._bytes = 0
        self.contagem = collections.Counter()

    # -- leitura/escrita simples -------------------------------------------------
    def _pegar(self, chave: str) -> _Entrada | None:
        entrada = self._itens.get(chave)
        if entrada is None:
            return None
        if time.monotonic() >= entrada.vence_em:
            self._remover(chave)
            return None
        self._itens.move_to_end(chave)
        return entrada

    def _remover(self, chave: str) -> None:
        entrada = self._itens.pop(chave, None)
        if entrada is not None:
            self._bytes -= entrada.tamanho

    def _guardar(self, chave: str, valor: Any, guardado_em: float, ttl: float, tamanho: int, tags: frozenset[str]) -> None:
        limite = max(1, int(self._max_bytes()))
        if tamanho > limite:
            # Maior que o cache inteiro: não guarda (evita esvaziar tudo por um item).
            self.contagem["grande_demais"] += 1
            return
        self._remover(chave)
        self._itens[chave] = _Entrada(valor, guardado_em, time.monotonic() + ttl, tamanho, tags)
        self._bytes += tamanho
        while self._itens and (self._bytes > limite or len(self._itens) > self._max_itens):
            antiga, _ = next(iter(self._itens.items()))
            self._remover(antiga)
            self.contagem["descartados"] += 1

    def get(self, chave: str) -> tuple[Any, float] | None:
        with self._trava:
            entrada = self._pegar(chave)
            return (entrada.valor, entrada.guardado_em) if entrada else None

    def clear(self) -> None:
        with self._trava:
            self._itens.clear()
            self._bytes = 0

    def invalidar(self, tag: str) -> int:
        with self._trava:
            chaves = [chave for chave, entrada in self._itens.items() if tag in entrada.tags]
            for chave in chaves:
                self._remover(chave)
            return len(chaves)

    # -- busca com junção --------------------------------------------------------
    def obter(
        self,
        chave: str,
        calcular: Callable[[], Any],
        *,
        ttl: float,
        tags: Iterable[str] = (),
        forcar: bool = False,
        tamanho: Callable[[Any], int] = tamanho_aproximado,
        espera_max: float = 300.0,
        rotulo: str = "",
    ) -> tuple[Any, float, str]:
        """(valor, guardado_em epoch, status). "calcular" roda no máximo uma vez por
        chave ao mesmo tempo, mesmo com várias threads pedindo."""
        tags_fixas = frozenset(tags)
        with self._trava:
            if not forcar and ttl > 0:
                entrada = self._pegar(chave)
                if entrada is not None:
                    self.contagem[HIT] += 1
                    registrar("cache", cache=self.nome, status=HIT, rotulo=rotulo,
                              idade_s=int(time.time() - entrada.guardado_em))
                    return entrada.valor, entrada.guardado_em, HIT
            voo = self._voos.get(chave)
            dono = voo is None
            if dono:
                voo = _Voo()
                self._voos[chave] = voo
            else:
                voo.esperando += 1
        assert voo is not None

        if not dono:
            if not voo.evento.wait(timeout=espera_max):
                raise EsperaEsgotada("A consulta deste visual demorou demais. Tente de novo.")
            if voo.erro is not None:
                raise voo.erro
            self.contagem[JUNTOU] += 1
            registrar("cache", cache=self.nome, status=JUNTOU, rotulo=rotulo)
            return voo.valor, voo.guardado_em, JUNTOU

        inicio = time.perf_counter()
        status = FORCADO if forcar else (MISS if ttl > 0 else SEM_CACHE)
        try:
            valor = calcular()
            guardado_em = time.time()
            voo.valor, voo.guardado_em = valor, guardado_em
            if ttl > 0:
                tam = tamanho(valor)
                with self._trava:
                    self._guardar(chave, valor, guardado_em, ttl, tam, tags_fixas)
            self.contagem[status] += 1
            registrar("cache", cache=self.nome, status=status, rotulo=rotulo,
                      ms=int((time.perf_counter() - inicio) * 1000), juntaram=voo.esperando or None)
            return valor, guardado_em, status
        except BaseException as exc:
            voo.erro = exc
            self.contagem["erros"] += 1
            raise
        finally:
            with self._trava:
                self._voos.pop(chave, None)
            voo.evento.set()

    def estatisticas(self) -> dict[str, Any]:
        with self._trava:
            return {
                "nome": self.nome,
                "itens": len(self._itens),
                "mb": round(self._bytes / 1024 / 1024, 2),
                "limite_mb": round(self._max_bytes() / 1024 / 1024, 1),
                "em_andamento": len(self._voos),
                "contagem": dict(self.contagem),
            }


# ---------------------------------------------------------------------------
# Fila por conexão
# ---------------------------------------------------------------------------

class Limitador:
    """No máximo "maximo" consultas ao mesmo tempo nesta conexão; o resto espera na
    ordem de chegada (FIFO)."""

    def __init__(self, nome: str, maximo: int, rotulo: str = "") -> None:
        self.nome = nome
        self.rotulo = rotulo or nome
        self.maximo = max(1, int(maximo))
        self.em_uso = 0
        self._fila: collections.deque[object] = collections.deque()
        self._cond = threading.Condition()

    def ajustar(self, maximo: int, rotulo: str | None = None) -> None:
        with self._cond:
            self.maximo = max(1, int(maximo))
            if rotulo:
                self.rotulo = rotulo
            self._cond.notify_all()

    @contextlib.contextmanager
    def vaga(self, espera_max: float = 120.0) -> Iterator[None]:
        bilhete = object()
        inicio = time.monotonic()
        with self._cond:
            self._fila.append(bilhete)
            posicao = len(self._fila)
            while not (self._fila[0] is bilhete and self.em_uso < self.maximo):
                restante = espera_max - (time.monotonic() - inicio)
                if restante <= 0:
                    self._fila.remove(bilhete)
                    self._cond.notify_all()
                    raise EsperaEsgotada(
                        f"{self.rotulo} está com muitas consultas na fila. Tente de novo em instantes."
                    )
                self._cond.wait(restante)
            self._fila.popleft()
            self.em_uso += 1
            self._cond.notify_all()
        esperou_ms = int((time.monotonic() - inicio) * 1000)
        if esperou_ms >= 50:
            registrar("fila", conexao=self.rotulo, esperou_ms=esperou_ms, posicao=posicao)
        try:
            yield
        finally:
            with self._cond:
                self.em_uso -= 1
                self._cond.notify_all()

    def estado(self) -> dict[str, Any]:
        with self._cond:
            return {"conexao": self.rotulo, "maximo": self.maximo, "em_uso": self.em_uso, "na_fila": len(self._fila)}


_limitadores: dict[str, Limitador] = {}
_limitadores_trava = threading.Lock()


def limitador(nome: str, maximo: int, rotulo: str = "") -> Limitador:
    with _limitadores_trava:
        atual = _limitadores.get(nome)
        if atual is None:
            atual = _limitadores[nome] = Limitador(nome, maximo, rotulo)
        elif atual.maximo != max(1, int(maximo)) or (rotulo and atual.rotulo != rotulo):
            atual.ajustar(maximo, rotulo)
        return atual


# ---------------------------------------------------------------------------
# Instâncias do processo
# ---------------------------------------------------------------------------

def _mb(nome_config: str, padrao: int) -> Callable[[], int]:
    def ler() -> int:
        try:
            from app.core.config import get_settings

            valor = int(getattr(get_settings(), nome_config, padrao))
        except Exception:  # pragma: no cover - sem settings (testes isolados)
            valor = padrao
        return max(1, valor) * 1024 * 1024

    return ler


# Linhas brutas de fontes de outra conexão (84 mil linhas do TOTVS ~ dezenas de MB).
linhas = Cache("linhas", _mb("cache_linhas_max_mb", 768), max_itens=200)
# Resultado final de cada visual (pequeno: já agregado).
visuais = Cache("visuais", _mb("cache_visuais_max_mb", 128), max_itens=5000)


def invalidar(tag: str) -> int:
    """Fonte/conexão/SQL mudou: tira do cache tudo o que veio dela."""
    total = linhas.invalidar(tag) + visuais.invalidar(tag)
    if total:
        registrar("invalidado", tag=tag, itens=total)
    return total


def limpar() -> None:
    linhas.clear()
    visuais.clear()
    registrar("limpo")


def estatisticas(eventos: int = 100) -> dict[str, Any]:
    with _limitadores_trava:
        filas = [item.estado() for item in _limitadores.values()]
    return {
        "caches": [linhas.estatisticas(), visuais.estatisticas()],
        "filas": filas,
        "eventos": eventos_recentes(eventos),
    }
