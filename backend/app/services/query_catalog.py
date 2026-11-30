"""Catálogo somente-leitura das fontes nativas (SOURCE_EXECUTORS) para a
página /admin/consultas. Não interfere na execução real (indicator_service.py
continua sendo quem roda as consultas) — isso aqui só resolve, pra exibição,
qual arquivo .sql corresponde a cada query_identifier fechado."""

from dataclasses import dataclass, field

from app.database.oracle.client import SQL_DIRECTORY


@dataclass(frozen=True)
class NativeQuerySource:
    query_identifier: str
    name: str
    sql_filename: str
    domain_slug: str
    parameters: list[str] = field(default_factory=list)


NATIVE_QUERY_SOURCES: dict[str, NativeQuerySource] = {
    "faturamento.contas_retidas": NativeQuerySource(
        query_identifier="faturamento.contas_retidas",
        name="Contas retidas",
        sql_filename="faturamento_contas_retidas.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "bucket", "cd_convenio", "dt_inicio", "dt_fim"],
    ),
    "faturamento.realizado_resumo": NativeQuerySource(
        query_identifier="faturamento.realizado_resumo",
        name="Faturamento realizado (resumo)",
        sql_filename="faturamento_realizado_resumo.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "faturamento.qualidade_competencias": NativeQuerySource(
        query_identifier="faturamento.qualidade_competencias",
        name="Auditoria de competências inválidas",
        sql_filename="faturamento_qualidade_competencias.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa"],
    ),
    "bpa.resumo": NativeQuerySource(
        query_identifier="bpa.resumo",
        name="BPA ambulatorial (resumo)",
        sql_filename="bpa_resumo.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "bpa.qualidade_pacientes": NativeQuerySource(
        query_identifier="bpa.qualidade_pacientes",
        name="BPA — qualidade do cadastro (CNS/CPF)",
        sql_filename="bpa_qualidade_pacientes.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "bpa.pacientes_pendentes": NativeQuerySource(
        query_identifier="bpa.pacientes_pendentes",
        name="BPA — pacientes com pendência",
        sql_filename="bpa_pacientes_pendentes.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "bpa.criticas": NativeQuerySource(
        query_identifier="bpa.criticas",
        name="BPA — críticas",
        sql_filename="bpa_criticas.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "internacao.internados_resumo": NativeQuerySource(
        query_identifier="internacao.internados_resumo",
        name="Internados atuais (resumo)",
        sql_filename="internacao_internados_resumo.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa"],
    ),
    "sus.aih_lista": NativeQuerySource(
        query_identifier="sus.aih_lista",
        name="AIH SUS (listagem)",
        sql_filename="sus_aih_lista.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "sus.aih_criticas": NativeQuerySource(
        query_identifier="sus.aih_criticas",
        name="AIH SUS — críticas",
        sql_filename="sus_aih_criticas.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "sus.apac_lista": NativeQuerySource(
        query_identifier="sus.apac_lista",
        name="APACs (listagem)",
        sql_filename="sus_apac_lista.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "sus.bpa_procedimentos": NativeQuerySource(
        query_identifier="sus.bpa_procedimentos",
        name="BPA SUS por procedimento",
        sql_filename="sus_bpa_procedimentos.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "sus.oci_producao": NativeQuerySource(
        query_identifier="sus.oci_producao",
        name="OCI — produção",
        sql_filename="sus_oci_producao.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "sus.sespa_producao": NativeQuerySource(
        query_identifier="sus.sespa_producao",
        name="SESPA — produção por origem",
        sql_filename="sus_sespa_producao.sql",
        domain_slug="faturamento",
        parameters=["cd_multi_empresa", "dt_inicio", "dt_fim"],
    ),
    "prontuario.tramites": NativeQuerySource(
        query_identifier="prontuario.tramites",
        name="Trâmites de prontuário",
        sql_filename="prontuario_tramites.sql",
        domain_slug="prontuario",
        parameters=["cd_multi_empresa", "bucket", "setor"],
    ),
}


def read_native_sql(query_identifier: str) -> str:
    source = NATIVE_QUERY_SOURCES[query_identifier]
    return (SQL_DIRECTORY / source.sql_filename).read_text(encoding="utf-8")
