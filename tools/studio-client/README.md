# studio-client

Cliente Python e servidor MCP (`bp-data-studio`) para criar fontes SQL, indicadores e painéis no
Studio pela API. Toda escrita é simulada (dry-run) a menos que `confirmar=True` / `apply=True`.

## Uso
1. `pip install -r requirements.txt` (usa `mcp<2`).
2. Copie `.studio.env.example` para `.studio.env` e preencha usuário e senha. O arquivo é ignorado pelo git.
3. Registre o MCP: `python studio_mcp.py`.

Os scripts `caso*.py` são os roteiros já executados (Financeiro, meta e cronograma do Faturamento,
itens do catálogo). Eles guardam os IDs criados em `_ids*.json`, que ficam fora do git.

Limitação conhecida: `PATCH /studio/catalog/{id}` com `fields` retorna 409 (restrição
`uq_semantic_dataset_field`); crie uma fonte nova e reaponte os indicadores.
