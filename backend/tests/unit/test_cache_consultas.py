"""Cache dos visuais, junção de requisições iguais e fila por conexão (sem banco)."""

import threading
import time

import pytest

from app.services import cache_consultas as cc


def _cache(mb: int = 10) -> cc.Cache:
    return cc.Cache("teste", lambda: mb * 1024 * 1024)


def test_hit_depois_do_primeiro_miss():
    cache = _cache()
    chamadas = []

    def calcular():
        chamadas.append(1)
        return {"valor": 42}

    v1, _, s1 = cache.obter("k", calcular, ttl=60)
    v2, _, s2 = cache.obter("k", calcular, ttl=60)
    assert (v1, s1) == ({"valor": 42}, cc.MISS)
    assert (v2, s2) == ({"valor": 42}, cc.HIT)
    assert len(chamadas) == 1


def test_forcar_ignora_o_cache_e_atualiza():
    cache = _cache()
    valores = iter([1, 2])
    cache.obter("k", lambda: next(valores), ttl=60)
    valor, _, status = cache.obter("k", lambda: next(valores), ttl=60, forcar=True)
    assert (valor, status) == (2, cc.FORCADO)
    assert cache.obter("k", lambda: 99, ttl=60)[0] == 2


def test_ttl_zero_nao_guarda():
    cache = _cache()
    chamadas = []
    cache.obter("k", lambda: chamadas.append(1), ttl=0)
    _, _, status = cache.obter("k", lambda: chamadas.append(1), ttl=0)
    assert status == cc.SEM_CACHE and len(chamadas) == 2


def test_validade_vence(monkeypatch):
    cache = _cache()
    agora = [1000.0]
    monkeypatch.setattr(cc.time, "monotonic", lambda: agora[0])
    cache.obter("k", lambda: 1, ttl=10)
    agora[0] += 11
    _, _, status = cache.obter("k", lambda: 2, ttl=10)
    assert status == cc.MISS


def test_requisicoes_iguais_ao_mesmo_tempo_viram_uma_consulta():
    cache = _cache()
    chamadas = []
    liberar = threading.Event()

    def calcular():
        chamadas.append(1)
        liberar.wait(2)
        return "linhas"

    resultados = []

    def pedir():
        resultados.append(cache.obter("k", calcular, ttl=60))

    threads = [threading.Thread(target=pedir) for _ in range(8)]
    for thread in threads:
        thread.start()
    time.sleep(0.2)
    liberar.set()
    for thread in threads:
        thread.join(3)
    assert len(chamadas) == 1
    assert sorted(status for _, _, status in resultados).count(cc.JUNTOU) == 7
    assert all(valor == "linhas" for valor, _, _ in resultados)


def test_erro_chega_para_quem_juntou_e_nao_fica_no_cache():
    cache = _cache()
    liberar = threading.Event()

    def falhar():
        liberar.wait(2)
        raise ValueError("TOTVS fora")

    erros = []

    def pedir():
        try:
            cache.obter("k", falhar, ttl=60)
        except ValueError as exc:
            erros.append(str(exc))

    threads = [threading.Thread(target=pedir) for _ in range(3)]
    for thread in threads:
        thread.start()
    time.sleep(0.2)
    liberar.set()
    for thread in threads:
        thread.join(3)
    assert erros == ["TOTVS fora"] * 3
    assert cache.obter("k", lambda: "ok", ttl=60)[2] == cc.MISS


def test_lru_respeita_limite_de_tamanho():
    cache = cc.Cache("teste", lambda: 1000)
    cache.obter("a", lambda: "x", ttl=60, tamanho=lambda _: 400)
    cache.obter("b", lambda: "y", ttl=60, tamanho=lambda _: 400)
    cache.obter("a", lambda: "x", ttl=60, tamanho=lambda _: 400)  # "a" vira o mais recente
    cache.obter("c", lambda: "z", ttl=60, tamanho=lambda _: 400)  # passa de 1000: sai "b"
    assert cache.get("a") is not None and cache.get("c") is not None
    assert cache.get("b") is None


def test_item_maior_que_o_cache_nao_esvazia_o_resto():
    cache = cc.Cache("teste", lambda: 1000)
    cache.obter("a", lambda: "x", ttl=60, tamanho=lambda _: 400)
    cache.obter("gigante", lambda: "g", ttl=60, tamanho=lambda _: 5000)
    assert cache.get("a") is not None and cache.get("gigante") is None


def test_invalidar_por_tag():
    cache = _cache()
    cache.obter("a", lambda: 1, ttl=60, tags={"dataset:95", "conexao:2"})
    cache.obter("b", lambda: 2, ttl=60, tags={"dataset:7"})
    assert cache.invalidar("conexao:2") == 1
    assert cache.get("a") is None and cache.get("b") is not None


def test_chave_muda_com_filtros_e_perfil():
    base = {"filtros": [{"field": "setor", "value": "UTI"}], "perfil": "user|d=[1]"}
    outro_filtro = {"filtros": [{"field": "setor", "value": "CC"}], "perfil": "user|d=[1]"}
    outro_perfil = {"filtros": [{"field": "setor", "value": "UTI"}], "perfil": "user|d=[2]"}
    assert cc.chave_de(base) == cc.chave_de(dict(base))
    assert cc.chave_de(base) != cc.chave_de(outro_filtro)
    assert cc.chave_de(base) != cc.chave_de(outro_perfil)


def test_limitador_nunca_passa_do_maximo():
    limite = cc.Limitador("teste", 2)
    ativos = []
    pico = []
    trava = threading.Lock()

    def consultar():
        with limite.vaga(5):
            with trava:
                ativos.append(1)
                pico.append(len(ativos))
            time.sleep(0.05)
            with trava:
                ativos.pop()

    threads = [threading.Thread(target=consultar) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(5)
    assert max(pico) == 2 and len(pico) == 8


def test_limitador_ordem_de_chegada():
    limite = cc.Limitador("teste", 1)
    ordem = []
    segura = threading.Event()

    def primeiro():
        with limite.vaga(5):
            segura.wait(2)
            ordem.append(0)

    def depois(i):
        with limite.vaga(5):
            ordem.append(i)

    t0 = threading.Thread(target=primeiro)
    t0.start()
    time.sleep(0.05)
    seguintes = []
    for i in range(1, 5):
        thread = threading.Thread(target=depois, args=(i,))
        thread.start()
        seguintes.append(thread)
        time.sleep(0.03)
    segura.set()
    for thread in [t0, *seguintes]:
        thread.join(3)
    assert ordem == [0, 1, 2, 3, 4]


def test_limitador_espera_esgotada_vira_erro_do_visual():
    limite = cc.Limitador("teste", 1, "TOTVS RM")
    segura = threading.Event()
    ocupado = threading.Event()

    def ocupar():
        with limite.vaga(5):
            ocupado.set()
            segura.wait(2)

    thread = threading.Thread(target=ocupar)
    thread.start()
    ocupado.wait(1)
    with pytest.raises(cc.EsperaEsgotada, match="TOTVS RM"):
        with limite.vaga(0.1):
            pass
    segura.set()
    thread.join(2)
    assert limite.estado()["na_fila"] == 0


def test_momento_dos_dados_fica_com_o_mais_antigo():
    cc.iniciar_momento()
    cc.marcar_momento(200.0)
    cc.marcar_momento(100.0)
    cc.marcar_momento(300.0)
    assert cc.momento() == 100.0


def test_tamanho_aproximado_de_lista_grande():
    linhas = [{"setor": "UTI", "qtd": i} for i in range(10_000)]
    tamanho = cc.tamanho_aproximado(linhas)
    assert 500_000 < tamanho < 10_000_000
