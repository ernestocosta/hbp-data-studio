export type BucketResumo = {
  bucket: string;
  qtd_contas: number;
  valor_total: number;
};

export type ConvenioResumo = {
  cd_convenio: number;
  nm_convenio: string;
  qtd_contas: number;
  valor_total: number;
  qtd_vencidas: number;
  valor_vencido: number;
};

export type FaturamentoResumo = {
  dias_prazo: number;
  qtd_contas: number;
  valor_total: number;
  qtd_fora_prazo: number;
  valor_fora_prazo: number;
  por_bucket: BucketResumo[];
  por_convenio: ConvenioResumo[];
};

export type ContaRetida = {
  origem: string;
  cd_conta: number;
  cd_convenio: number;
  nm_convenio: string;
  valor: number;
  dt_referencia: string;
  dias_retida: number;
  bucket: string;
};
