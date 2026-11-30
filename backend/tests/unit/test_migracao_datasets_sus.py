import importlib.util
import re
from pathlib import Path

from app.services.sql_agregado import bind_names_used

ARQUIVO = (
    Path(__file__).resolve().parents[2]
    / "alembic"
    / "versions"
    / "e9a3c7b5d142_faturamento_sus_bpa_datasets.py"
)


def _migracao():
    spec = importlib.util.spec_from_file_location("migracao_sus", ARQUIVO)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def test_fontes_sql_so_leem_e_so_usam_o_bind_da_empresa() -> None:
    datasets = _migracao().DATASETS
    assert len({d[0] for d in datasets}) == len(datasets) == 12
    for slug, _nome, _desc, sql, fields in datasets:
        assert sql.lstrip().upper().startswith("SELECT"), slug
        assert not re.search(r"\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|TRUNCATE)\b", sql, re.I), slug
        assert bind_names_used(sql) <= {"cd_multi_empresa"}, slug
        assert not sql.rstrip().endswith(";"), slug
        chaves = [f[0] for f in fields]
        assert len(chaves) == len(set(chaves)) and chaves, slug


def test_migracao_encadeia_na_cabeca_anterior() -> None:
    modulo = _migracao()
    # Encadeada depois do cadastro de usuários (e4a7c2b9d1f6), que subiu antes.
    assert modulo.down_revision == "e4a7c2b9d1f6"
