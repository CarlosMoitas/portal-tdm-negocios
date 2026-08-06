export const MOCK_CATALOGS = {
  "abertura-contas": [
    {
      id: "cta-001",
      name: "Débito Automático",
      projectName: "Contas",
      versionName: "1.0",
      fields: [
        {
          key: "tipoDebito",
          label: "Tipo de Débito",
          type: "text",
          placeholder: "Ex.: Energia Elétrica",
        },
        {
          key: "codigoConvenio",
          label: "Código do Convênio",
          type: "text",
          placeholder: "Ex.: 123456",
        },
        {
          key: "agencia",
          label: "Agência",
          type: "text",
          placeholder: "Ex.: 1234",
        },
        {
          key: "conta",
          label: "Conta",
          type: "text",
          placeholder: "Ex.: 12345-6",
        },
        {
          key: "cpfCnpj",
          label: "CPF/CNPJ",
          type: "text",
          placeholder: "Digite o documento",
        },
      ],
    },
    {
      id: "cta-002",
      name: "Extrato de Contas Correntes",
      projectName: "Contas",
      versionName: "1.0",
      fields: [],
    },
    {
      id: "cta-003",
      name: "Agendar Débito Automático",
      projectName: "Abertura de Contas",
      versionName: "1.0",
      projectId: 2476,
      versionId: 2477,
      fields: [],
    },
    {
      id: "cta-004",
      name: "Agendar Débito Automático",
      projectName: "Abertura de Contas",
      versionName: "1.0",
      projectId: 2476,
      versionId: 2477,
      fields: [],
      // Card de teste: permite escolher o AMBIENTE (mesma variável TDOD
      // "p_ambiente_gerar_conta" usada no envio do request de Contas
      // Correntes - PF) diretamente no card, antes de entrar na tela do
      // formulário.
      showAmbienteSelector: true,
      ambienteOptions: ["PDB204P - TU", "PCM2AB - NOVO TI"],
    },
  ],
  emprestimos: [
    {
      id: "emp-001",
      name: "Empréstimos - Simulação",
      projectName: "Emprestimos",
      versionName: "1.0",
      fields: [],
    },
    {
      id: "emp-002",
      name: "Empréstimos - Contratação",
      projectName: "Emprestimos",
      versionName: "1.0",
      fields: [],
    },
  ],
  cadastro: [
    {
      id: "cad-001",
      name: "Gerar CPF/CNPJ",
      projectName: "Cadastro",
      versionName: "1.0",
      fields: [],
    },
    {
      id: "cad-002",
      name: "Alterar Dados de Cliente",
      projectName: "Cadastro",
      versionName: "1.0",
      fields: [],
    },
  ],
  cartoes: [
    {
      id: "crd-001",
      name: "Geração de Cartões/Faturas",
      projectName: "Cartões",
      versionName: "1.0",
      fields: [],
    },
  ],
};
