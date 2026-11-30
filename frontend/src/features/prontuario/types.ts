export type PacienteResumo = {
  cd_paciente: number;
  nm_paciente: string;
  nr_cpf: string | null;
  nr_same: string | null;
  dt_nascimento: string | null;
};

export type AtendimentoResumo = {
  cd_atendimento: number;
  dt_atendimento: string;
  dt_alta: string | null;
  tp_atendimento: string;
  sn_internado: string;
};

export type MovimentacaoProntuario = {
  cd_protocolo_doc: number;
  setor_origem: string | null;
  setor_destino: string | null;
  dt_envio: string;
  nm_usuario_envio: string | null;
  dt_recebimento: string | null;
  nm_usuario_recebimento: string | null;
  dt_devolucao: string | null;
  nm_usuario_devolucao: string | null;
};

export type HistoricoProntuario = {
  cd_atendimento: number;
  localizacao_atual: string | null;
  dt_localizacao_atual: string | null;
  recebido_na_localizacao_atual: boolean;
  movimentacoes: MovimentacaoProntuario[];
};

export type ProntuarioParado = {
  cd_atendimento: number;
  setor_atual: string;
  dt_envio: string;
  dt_recebimento: string | null;
  dias_parado: number;
  bucket: string;
};

export type SetorResumo = {
  setor_atual: string;
  qtd: number;
  media_dias: number;
  max_dias: number;
};

export type BucketResumoProntuario = {
  bucket: string;
  qtd: number;
};

export type TramitesResumo = {
  qtd_total: number;
  qtd_atencao: number;
  qtd_critico: number;
  por_setor: SetorResumo[];
  por_bucket: BucketResumoProntuario[];
};
