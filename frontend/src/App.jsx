import React, { useState, useEffect } from 'react';
import './App.css';
import ContaCorrentePFForm from './ContaCorrentePFForm';
import bradescoLogo from '../../img/bradesco-logo-branco.png';

const GATEWAY_BASE_URL = "/gw";

function normalizeAmbienteValue(value) {
  return String(value || "")
    .trim()
    .replace(/\s*\+\s*/g, " ")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s{2,}/g, " ");
}

function inferConnectionProfile(ambiente, configurationId) {
  const normalizedAmbiente = normalizeAmbienteValue(ambiente).toUpperCase();
  const normalizedConfigurationId = String(configurationId || "").trim();

  if (
    normalizedAmbiente.includes("NOVO TI") ||
    normalizedConfigurationId === "2985" ||
    normalizedConfigurationId === "2459"
  ) {
    return "PCM2AB";
  }

  return "DB204P";
}

function isTuAmbiente(ambiente) {
  return normalizeAmbienteValue(ambiente).toUpperCase() === "PDB204P - TU";
}

function buildMaPayloadFromContaForm(formData, emailFromForm, contaGerada) {
  const getVal = (key, fallback) => {
    const v = formData?.[key];
    if (v === undefined || v === null) return fallback;
    const s = String(v).trim();
    return s === "" ? fallback : s;
  };

  const ambienteSelecionado = normalizeAmbienteValue(
    getVal("p_ambiente_gerar_conta", "PDB204P - TU")
  );

  if (!isTuAmbiente(ambienteSelecionado)) {
    return null;
  }

  const now = new Date();

  return {
    jobPubParams: {
      scheduledDateTimeInMillisec: now.toISOString(),
      almjobs: [],
      rallyJobs: [],
      jobParams: [],
      publishJobs: [
        {
          batchEngineThread: "ANY",
          dataSourceProfile: "",
          dataTargetProfile: "",
          description: "",
          jobTitle: "Group Job",
          levelID: 4588,
          publishVariables: [
            {
              name: "P_AGENCIA_MA",
              preResolveError: "",
              preResolveValue: "",
              value: getVal("p_agencia", "3995"),
            },
            {
              name: "P_CONTA_MA",
              preResolveError: "",
              preResolveValue: "",
              value: String(contaGerada || "").trim(),
            },
            {
              name: "p_projeto_jira",
              preResolveError: "",
              preResolveValue: "",
              value: getVal("p_projeto_jira", "CPTDM-CORPORATIVO | TDM"),
            },
          ],
          seq: 1,
          vtfnodeDesc: "Habilitar Conta MA TU",
          vtfnodeID: "420",
          vtfnodeName: "Habilitar Conta MA TU",
          iterations: 1,
          csvDelimiter: null,
          csvQuotationMarks: null,
          configurationId: 3019,
        },
      ],
      testMatches: [],
      exportJobs: [],
      scheduledDt: now.toISOString(),
      selfServiceEmailMandate: false,
      email: emailFromForm,
      globalThreadName: "ANY",
      scheduledDateTimeInMillis: now.getTime(),
      currentDay: now.getDate(),
      currentMonth: now.getMonth() + 1,
      currentYear: now.getFullYear(),
      globalSourceConnection: "DB204P",
      globalTargetConnection: "",
      jobSubmissionOrder: "0",
      jobTitle: "Habilitar Conta MA Data Request",
      username: "m605128",
    },
    dataDesign: {
      projectID: 3862,
      versionID: 3863,
    },
    advancedToggleFlag: true,
  };
}

function App() {
  // Mock (sem buscar no TDM)
  const projects = [
    { id: 'abertura-contas', name: 'Abertura de Contas', tdmProjectName: 'Abertura de Contas', tdmVersionName: '1.0', tdmProjectId: 2476, tdmVersionId: 2477 },
    { id: 'emprestimos', name: 'Empréstimos' },
    { id: 'cartoes', name: 'Cartões' },
    { id: 'cadastro', name: 'Cadastro' },
  ];
  const [selectedProject, setSelectedProject] = useState('');
  // IDs efetivos usados para buscar catálogos e montar payload de request.
  // Não devem ter valores default fixos, senão o portal pode montar request com projeto/versão errados
  // antes do usuário selecionar.
  const [projectId, setProjectId] = useState('');
  const [versionId, setVersionId] = useState('');
  const [catalogs, setCatalogs] = useState([]);
  const [filteredCatalogs, setFilteredCatalogs] = useState([]);

  const MOCK_CATALOGS = {
    'abertura-contas': [
      {
        id: 'cta-001',
        name: 'Débito Automático',
        projectName: 'Contas',
        versionName: '1.0',
        fields: [
          { key: 'tipoDebito', label: 'Tipo de Débito', type: 'text', placeholder: 'Ex.: Energia Elétrica' },
          { key: 'codigoConvenio', label: 'Código do Convênio', type: 'text', placeholder: 'Ex.: 123456' },
          { key: 'agencia', label: 'Agência', type: 'text', placeholder: 'Ex.: 1234' },
          { key: 'conta', label: 'Conta', type: 'text', placeholder: 'Ex.: 12345-6' },
          { key: 'cpfCnpj', label: 'CPF/CNPJ', type: 'text', placeholder: 'Digite o documento' },
        ],
      },
      {
        id: 'cta-002',
        name: 'Extrato de Contas Correntes',
        projectName: 'Contas',
        versionName: '1.0',
        fields: [],
      },
      {
        id: 'cta-003',
        name: 'Agendar Débito Automático',
        projectName: 'Abertura de Contas',
        versionName: '1.0',
        projectId: 2476,
        versionId: 2477,
        fields: [],
      },
    ],
    emprestimos: [
      {
        id: 'emp-001',
        name: 'Empréstimos - Simulação',
        projectName: 'Emprestimos',
        versionName: '1.0',
        fields: [],
      },
      {
        id: 'emp-002',
        name: 'Empréstimos - Contratação',
        projectName: 'Emprestimos',
        versionName: '1.0',
        fields: [],
      },
    ],
    cadastro: [
      {
        id: 'cad-001',
        name: 'Gerar CPF/CNPJ',
        projectName: 'Cadastro',
        versionName: '1.0',
        fields: [],
      },
      {
        id: 'cad-002',
        name: 'Alterar Dados de Cliente',
        projectName: 'Cadastro',
        versionName: '1.0',
        fields: [],
      },
    ],
    cartoes: [
      {
        id: 'crd-001',
        name: 'Geração de Cartões/Faturas',
        projectName: 'Cartões',
        versionName: '1.0',
        fields: [],
      },
    ],
  };
  const [inputs, setInputs] = useState({});
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [selectedCatalogId, setSelectedCatalogId] = useState(null);
  const [activeCatalog, setActiveCatalog] = useState(null);
  const [mockFormData, setMockFormData] = useState({});
  const [jobFlowStatus, setJobFlowStatus] = useState(null);
  const [friendlyOutcome, setFriendlyOutcome] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState({
    state: "checking",
    label: "Validando conexão...",
  });

  useEffect(() => {
    let cancelled = false;

    const checkGatewayConnection = async () => {
      try {
        setConnectionStatus({
          state: "checking",
          label: "Validando conexão...",
        });

        const response = await fetch(`${GATEWAY_BASE_URL}/health`);
        const contentType = response.headers.get("content-type") || "";
        const data = contentType.includes("application/json")
          ? await response.json()
          : null;

        if (!response.ok) {
          throw new Error(data?.message || "Gateway indisponível");
        }

        if (!cancelled) {
          setConnectionStatus({
            state: "online",
            label: "Conectado ao gateway/TDM",
          });
        }
      } catch (error) {
        if (!cancelled) {
          setConnectionStatus({
            state: "offline",
            label: "Sem conexão com gateway/TDM",
          });
        }
      }
    };

    checkGatewayConnection();
    const intervalId = window.setInterval(checkGatewayConnection, 15000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, []);

  // Mock: ao selecionar um projeto, popula catálogos mockados (por enquanto só para "emprestimos")
  useEffect(() => {
    setActiveCatalog(null);
    setCatalogs([]);
    setFilteredCatalogs([]);
  }, [selectedProject]);

  // Atualizar IDs quando seleções mudam
  useEffect(() => {
    const selectedProjectMeta = projects.find((proj) => proj.id === selectedProject);

    if (selectedProjectMeta?.id === 'abertura-contas') {
      setProjectId(String(selectedProjectMeta.tdmProjectId));
      setVersionId(String(selectedProjectMeta.tdmVersionId));
      return;
    }

    setProjectId(selectedProject || '');
    setVersionId('');
  }, [selectedProject]);


  // const carregarProjetos = async () => {
  //   // Mock: desativado (não buscar do TDM)
  // };

  // const carregarVersions = async (projId) => {
  //   // Mock: desativado (não buscar do TDM)
  // };

  const carregarCatalogos = () => {
    const nextCatalogs = MOCK_CATALOGS[selectedProject] || [];
    setCatalogs(nextCatalogs);
    setFilteredCatalogs(nextCatalogs);
    setActiveCatalog(null);
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const extractJobId = (payload) =>
    payload?.jobId ||
    payload?.id ||
    payload?.data?.jobId ||
    payload?.data?.id ||
    payload?.tdmResponse?.jobId ||
    payload?.tdmResponse?.id ||
    null;

  const pollJobUntilCompleted = async (jobId, maxAttempts = 20, delayMs = 5000) => {
    let lastData = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      setJobFlowStatus(`Consultando status do job ${jobId} (${attempt}/${maxAttempts})...`);

      const response = await fetch(`${GATEWAY_BASE_URL}/api/jobs/${jobId}/status`);
      const contentType = response.headers.get("content-type") || "";
      const data = contentType.includes("application/json")
        ? await response.json()
        : await response.text();

      if (!response.ok) {
        const message =
          typeof data === "string"
            ? data
            : data?.message || data?.details || "Erro ao consultar status do job";
        throw new Error(message);
      }

      lastData = data;

      const statusValue = data?.data?.status || data?.status || "";
      setJobFlowStatus(`Job ${jobId}: status ${statusValue || "desconhecido"}.`);

      if (data?.childJobId) {
        setJobFlowStatus(
          `Job pai ${jobId}: status ${statusValue || "desconhecido"}. Job filho candidato ao download: ${data.childJobId}.`
        );
      }

      if (data?.completed || String(statusValue).toLowerCase() === "completed") {
        return data;
      }

      if (["failed", "cancelled", "canceled"].includes(String(statusValue).toLowerCase())) {
        throw new Error(`O job ${jobId} terminou com status ${statusValue}.`);
      }

      if (attempt < maxAttempts) {
        await sleep(delayMs);
      }
    }

    return {
      ...(lastData && typeof lastData === "object" ? lastData : {}),
      timedOut: true,
      timeoutJobId: jobId,
    };
  };

  const downloadCompletedArtifact = async (jobId) => {
    setJobFlowStatus(`Baixando artefato do job ${jobId}...`);

    const response = await fetch(`${GATEWAY_BASE_URL}/api/jobs/${jobId}/download-artifact`, {
      method: "POST",
    });

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      const message =
        typeof data === "string"
          ? data
          : data?.message || data?.details || "Erro ao baixar artefato do job";
      throw new Error(message);
    }

    return data;
  };

  const handleContaCorrentePFSubmit = async (formData) => {
    setLoading(true);
    setResult(null);
    setFriendlyOutcome(null);
    setJobFlowStatus("Preparando envio do request...");

    const getVal = (key, fallback) => {
      const v = formData?.[key];
      if (v === undefined || v === null) return fallback;
      const s = String(v).trim();
      return s === "" ? fallback : s;
    };

    const emailFromForm = getVal("__request_email", "carlos.andremoitas@emeal.nttdata.com");
    const scheduleMode = getVal("__schedule_mode", "now");
    const scheduledFromForm = getVal("__scheduled_datetime", "");
    const scheduledIso =
      scheduleMode === "schedule" && scheduledFromForm
        ? new Date(scheduledFromForm).toISOString()
        : new Date().toISOString();

    const ambienteSelecionado = normalizeAmbienteValue(
      getVal("p_ambiente_gerar_conta", "PDB204P - TU")
    );
    const configurationId = getVal("__ccpf_configuration_id", 2982);
    const resolvedConnectionProfile = inferConnectionProfile(ambienteSelecionado, configurationId);

    const publishVariables = [
      {
        name: "p_ambiente_gerar_conta",
        preResolveError: "",
        preResolveValue: "",
        value: ambienteSelecionado,
      },
      {
        name: "p_SegmentoContaCorretePF",
        preResolveError: "",
        preResolveValue: "",
        value: getVal("p_SegmentoContaCorretePF", "000-CLIENTE CLASSIC"),
      },
      {
        name: "p_agencia",
        preResolveError: "",
        preResolveValue: "",
        value: getVal("p_agencia", "448"),
      },
      {
        name: "p_cpf",
        preResolveError: "",
        preResolveValue: "",
        value: getVal("p_cpf", "0"),
      },
      {
        name: "p_qtdcontas_ger",
        preResolveError: "",
        preResolveValue: "",
        value: getVal("p_qtdcontas_ger", "1"),
      },
      {
        name: "p_projeto_jira",
        preResolveError: "",
        preResolveValue: "",
        value: getVal("p_projeto_jira", "CPTDM-CORPORATIVO | TDM"),
      },
      {
        name: "p_tp_disp",
        preResolveError: "",
        preResolveValue: "",
        value: getVal("p_tp_disp", "SEM DISPOSITIVO"),
      },
    ];

    const rawRequestsPayload = {
      jobPubParams: {
        scheduledDateTimeInMillisec: scheduledIso,
        almjobs: [],
        rallyJobs: [],
        jobParams: [],
        publishJobs: [
          {
            batchEngineThread: "ANY",
            dataSourceProfile: resolvedConnectionProfile,
            dataTargetProfile: resolvedConnectionProfile,
            description: "",
            jobTitle: "Group Job",
            levelID: 3309,
            publishVariables,
            seq: 1,
            vtfnodeDesc: "02 - Conta Corrente PF",
            vtfnodeID: "11020",
            vtfnodeName: "02 - Conta Corrente PF",
            iterations: 1,
            csvDelimiter: null,
            csvQuotationMarks: null,
            configurationId: Number(configurationId),
          },
        ],
        testMatches: [],
        exportJobs: [],
        scheduledDt: scheduledIso,
        selfServiceEmailMandate: false,
        email: emailFromForm,
        globalThreadName: "ANY",
        scheduledDateTimeInMillis: Date.now(),
        currentDay: new Date().getDate(),
        currentMonth: new Date().getMonth() + 1,
        currentYear: new Date().getFullYear(),
        globalSourceConnection: resolvedConnectionProfile,
        globalTargetConnection: resolvedConnectionProfile,
        jobSubmissionOrder: "0",
        jobTitle: "Contas Correntes - PF Data Request",
        username: "m605128",
      },
      dataDesign: {
        projectID: 2476,
        versionID: 2477,
      },
      advancedToggleFlag: true,
    };

    try {
      setJobFlowStatus("Enviando request ao gateway integrado e aguardando conclusão do job...");

      const response = await fetch(`${GATEWAY_BASE_URL}/api/requests/submit-and-download`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "portal-tdm2",
        },
        body: JSON.stringify(rawRequestsPayload),
      });

      const contentType = response.headers.get("content-type") || "";
      const data = contentType.includes("application/json")
        ? await response.json()
        : await response.text();

      if (!response.ok) {
        const message =
          typeof data === "string"
            ? data
            : data?.message || data?.details || "Erro ao baixar ZIP automaticamente";
        throw new Error(message);
      }

      const jobId = extractJobId(data);

      if (!jobId) {
        setJobFlowStatus("Request processado, mas o gateway não retornou o jobId pai.");
        setResult(typeof data === "object" && data !== null ? data : null);
        return;
      }

      const effectiveJobId = data?.effectiveJobId || data?.childJobId || jobId;

      setJobFlowStatus(
        `Job pai ${data?.requestedJobId || jobId} concluído. Job filho ${
          data?.childJobId || effectiveJobId
        } identificado e ZIP salvo em ${data?.savedZipFile || `job/job-${effectiveJobId}.zip`}. Validando dados extraídos do Action_38_1_Workflow.log...`
      );

      let maResult = null;
      const extractedContaInfo = data?.extractedContaInfo || null;
      const agenciaGerada = String(extractedContaInfo?.agencia || "").trim();
      const contaGerada = String(extractedContaInfo?.conta || "").trim();
      const extractionReason = String(extractedContaInfo?.reason || "").trim();
      const extractionZipPath = String(
        extractedContaInfo?.zipPath || data?.savedZipFile || `job/job-${data?.requestedJobId || effectiveJobId}.zip`
      ).trim();
      const extractionTargetFile = String(extractedContaInfo?.targetFile || "Action_38_1_Workflow.log").trim();
      const extractionLine = String(extractedContaInfo?.line || "").trim();
      const maPayload = buildMaPayloadFromContaForm(formData, emailFromForm, contaGerada);

      if (maPayload) {
        if (!contaGerada) {
          throw new Error(
            `Não foi possível localizar a conta gerada no arquivo ${extractionTargetFile} dentro do ZIP ${extractionZipPath}.${extractionReason ? ` Motivo: ${extractionReason}` : ""}${extractionLine ? ` Linha encontrada: ${extractionLine}` : ""}`
          );
        }

        if (agenciaGerada) {
          setJobFlowStatus(
            `ZIP da abertura baixado em ${
              data?.savedZipFile || `job/job-${effectiveJobId}.zip`
            }. Agência encontrada no log: ${agenciaGerada}. Conta encontrada no log: ${contaGerada}. Iniciando Habilitar Conta MA...`
          );
        }

        const maResponse = await fetch(`${GATEWAY_BASE_URL}/api/debug/requests-raw`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "portal-tdm2",
          },
          body: JSON.stringify(maPayload),
        });

        const maContentType = maResponse.headers.get("content-type") || "";
        const maData = maContentType.includes("application/json")
          ? await maResponse.json()
          : await maResponse.text();

        if (!maResponse.ok) {
          const maMessage =
            typeof maData === "string"
              ? maData
              : maData?.message || maData?.details || "Erro ao executar Habilitar Conta MA";
          throw new Error(maMessage);
        }

        maResult = maData;
        const maJobId =
          maData?.data?.jobId || maData?.data?.id || maData?.jobId || maData?.id || null;

        if (!maJobId) {
          throw new Error("Habilitar Conta MA não retornou jobId para acompanhamento.");
        }

        const maStatusData = await pollJobUntilCompleted(maJobId, 24, 5000);
        const maFinalStatus = maStatusData?.data?.status || maStatusData?.status || "desconhecido";
        const maCompleted = !!maStatusData?.completed || String(maFinalStatus).toLowerCase() === "completed";
        const maTimedOut = !!maStatusData?.timedOut;

        if (!maCompleted && !maTimedOut) {
          const maStatusMessage =
            maStatusData?.data?.statusMessage ||
            maStatusData?.data?.runningStatus ||
            maStatusData?.data?.jobs?.find((job) => {
              const status = String(job?.status || "").toLowerCase();
              return ["failed", "cancelled", "canceled"].includes(status);
            })?.statusMessage ||
            maStatusData?.data?.jobs?.find((job) => {
              const status = String(job?.status || "").toLowerCase();
              return ["failed", "cancelled", "canceled"].includes(status);
            })?.runningStatus ||
            null;

          const maDetailedReason = maStatusMessage
            ? ` Motivo: ${maStatusMessage}`
            : "";

          throw new Error(
            `Habilitar Conta MA terminou com status ${maFinalStatus}.${maDetailedReason}`
          );
        }

        maResult = {
          ...maData,
          finalStatus: maFinalStatus,
          statusDetails: maStatusData,
          timedOut: maTimedOut,
        };

        if (maTimedOut) {
          const friendlyMessage =
            `Conta criada com sucesso.\n` +
            `Agência: ${agenciaGerada || getVal("p_agencia", "n/d")}\n` +
            `Conta: ${contaGerada || "n/d"}\n` +
            `A etapa "Habilitar Conta MA" não foi concluída dentro do tempo esperado.\n` +
            `O processo pode continuar rodando no TDM.\n` +
            `Acompanhe o job ${maJobId} em Submitted Requests.`;

          setFriendlyOutcome({
            type: "warning",
            title: "Conta criada com pendência na Habilitação MA",
            lines: [
              "Conta criada com sucesso.",
              `Agência: ${agenciaGerada || getVal("p_agencia", "n/d")}`,
              `Conta: ${contaGerada || "n/d"}`,
              'A etapa "Habilitar Conta MA" não foi concluída dentro do tempo esperado.',
              "O processo pode continuar rodando no TDM.",
              `Acompanhe o job ${maJobId} em Submitted Requests.`,
            ],
          });

          setJobFlowStatus(
            `Conta criada com sucesso. Agência ${agenciaGerada || getVal("p_agencia", "n/d")} e conta ${
              contaGerada || "n/d"
            } identificadas. A etapa Habilitar Conta MA não foi concluída dentro do tempo esperado e o processo pode continuar rodando no TDM (job ${maJobId}).`
          );

          alert(friendlyMessage);
        } else {
          setFriendlyOutcome({
            type: "success",
            title: "Conta criada e Habilitação MA concluída",
            lines: [
              "Conta criada com sucesso.",
              `Agência: ${agenciaGerada || getVal("p_agencia", "n/d")}`,
              `Conta: ${contaGerada || "n/d"}`,
              `Habilitar Conta MA concluído com sucesso no job ${maJobId}.`,
            ],
          });

          setJobFlowStatus(
            `ZIP da abertura baixado em ${
              data?.savedZipFile || `job/job-${effectiveJobId}.zip`
            }. Agência do log: ${agenciaGerada || "n/d"}. Conta do log: ${contaGerada || "n/d"}. Habilitar Conta MA concluído com status ${maFinalStatus}${maJobId ? ` (job ${maJobId})` : ""}.`
          );
        }
      } else {
        setJobFlowStatus(
          `ZIP da abertura baixado em ${
            data?.savedZipFile || `job/job-${effectiveJobId}.zip`
          }. Habilitar Conta MA não foi executado porque o ambiente não é TU.`
        );
      }

      if (!maResult?.timedOut) {
        alert(
          `Job pai ${data?.requestedJobId || jobId} concluído com sucesso.\nJob filho usado para o ZIP: ${
            data?.childJobId || effectiveJobId
          }\nArtefato salvo em ${data?.savedZipFile || `job/job-${effectiveJobId}.zip`}${
            maResult
              ? `\nHabilitar Conta MA concluído com sucesso. Job: ${
                  maResult?.data?.jobId || maResult?.data?.id || "n/d"
                }\nStatus final da MA: ${maResult?.finalStatus || "Completed"}`
              : "\nHabilitar Conta MA não executado porque o ambiente não é TU."
          }`
        );
      }

      setResult({
        request: data?.tdmResponse || data,
        jobStatus: {
          requestedJobId: data?.requestedJobId || jobId,
          childJobId: data?.childJobId || null,
          status: data?.parentStatus || "Completed",
        },
        extractedContaInfo,
        artifact: data,
        maRequest: maResult,
      });
    } catch (error) {
      console.error("Erro ao executar request (Contas Correntes PF):", error);
      const userFriendlyMessage =
        error.message || "Falha no fluxo do job.";
      setJobFlowStatus(userFriendlyMessage);
      alert(`O pedido de massa falhou.\n${userFriendlyMessage}`);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (catalogId, fieldKey, val) => {
    setInputs((prev) => ({
      ...prev,
      [catalogId]: { ...prev[catalogId], [fieldKey]: val }
    }));
  };

  const handleMockFormChange = (fieldKey, val) => {
    setMockFormData((prev) => ({
      ...prev,
      [fieldKey]: val,
    }));
  };

  const isContaCorrentePFCatalog = (catalogName) => {
    // Alguns catálogos podem vir como "Contas Correntes - PJ/PF" ou sem o sufixo,
    // então o gatilho precisa ser mais permissivo como era no portal-tdm2.
    return (
      catalogName &&
      String(catalogName).toLowerCase().includes('contas correntes')
    );
  };

  const isDebitoAutomaticoCatalog = (catalogName) => {
    if (!catalogName) return false;

    const normalizedName = String(catalogName)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    return normalizedName.includes('debito automatico');
  };

  const executarMassa = async (catalog, formDataOverride = null) => {
    setLoading(true);
    setResult(null);

    const payload = {
      catalogId: catalog.id,
      catalogName: catalog.name,
      projectId: catalog.projectId ?? projectId,
      versionId: catalog.versionId ?? versionId,
      parameters: formDataOverride || inputs[catalog.id] || {}
    };

    try {
      const response = await fetch('/api/tdm/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      let resData = null;
      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('application/json')) {
        resData = await response.json();
      } else {
        resData = await response.text();
      }

      if (!response.ok) {
        const message = typeof resData === 'string'
          ? resData
          : resData?.message || resData?.error || 'Erro ao executar';
        throw new Error(message);
      }

      setResult(typeof resData === 'object' && resData !== null ? (resData.data ?? resData) : null);
    } catch (error) {
      console.error('Erro ao executar massa:', error);
      alert(`Falha na geração da massa pelo TDM.${error.message ? `\n${error.message}` : ''}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bradesco-theme">
      {/* Topbar no tom clássico vermelho Bradesco */}
      <header className="navbar">
        <div className="navbar-container">
          <div className="logo-area">
            <img src={bradescoLogo} alt="Bradesco" className="brand-logo" />
            <span className="brand-divider">|</span>
            <span className="portal-name">PORTAL TDM NEGÓCIOS</span>
          </div>
          <div className="navbar-status-group">
            <div className={`connection-badge connection-badge--${connectionStatus.state}`}>
              <span className="connection-dot" />
              <span>{connectionStatus.label}</span>
            </div>
            <div className="user-badge">Olá, m605128</div>
          </div>
        </div>
      </header>

      <main className="content-container">
        {/* Barra de Filtros / Parâmetros do Projeto */}
        <section className="filter-card">
          <div style={{ display: 'none' }}>
            debug-projects-count: <span id="debug-projects-count">0</span>
          </div>
          <div className="filter-grid">
            <div className="input-group">
              <label>Projeto</label>
              <select
                value={selectedProject}
                onChange={(e) => {
                  const nextProject = e.target.value;
                  setSelectedProject(nextProject);

                  // Sempre que troca projeto/versão, zera a lista para evitar “estado fantasma”
                  setCatalogs([]);
                  setActiveCatalog(null);

                  console.log('[ui] projeto selecionado', nextProject);
                }}
              >
                <option value="">-- Selecione um Projeto --</option>
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name || proj.id}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={carregarCatalogos}
              disabled={!selectedProject}
              className="btn-primary"
            >
              Buscar Catálogos
            </button>
          </div>
        </section>

        {/* Grid de Catálogos (cards lado a lado) */}
        <section className="catalog-section">
          {filteredCatalogs.length === 0 && !loading && (
            <div className="empty-state">
              <p>Nenhum catálogo ativo carregado.</p>
              <small>Selecione um Projeto acima para ver os cards.</small>
            </div>
          )}

          {/* Lista de cards */}
          {!activeCatalog && (
            <div className="catalog-grid">
              {filteredCatalogs.map((cat) => (
                <div key={cat.id} className="catalog-card">
                  <div className="card-header">
                    <h3>{cat.name}</h3>
                    <span className="flow-badge">ID: {cat.id}</span>
                  </div>

                  <p className="card-description">
                    <strong>Projeto:</strong> {cat.projectName || selectedProject || projectId}
                  </p>

                  <button
                    className="btn-primary"
                    onClick={() => {
                      setSelectedCatalogId(cat.id);
                      setMockFormData({});
                      setActiveCatalog({
                        ...cat,
                        projectId: cat.projectId ?? projectId,
                        versionId: cat.versionId ?? versionId ?? null,
                      });
                    }}
                    disabled={loading}
                  >
                    Entrar / New Request
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Tela do catálogo selecionado */}
          {activeCatalog && (
            <div className="catalog-card">
              <div className="card-header">
                <h3>{activeCatalog.name}</h3>
                <span className="flow-badge">ID: {activeCatalog.id}</span>
              </div>

              <button
                className="btn-secondary"
                style={{ marginBottom: 16 }}
                onClick={() => setActiveCatalog(null)}
                disabled={loading}
              >
                Voltar para a lista de catálogos
              </button>

              {activeCatalog.id === 'cta-001' ? (
                <>
                  <div className="form-container">
                    <h4>Novo Request - Débito Automático</h4>

                    <div className="form-field">
                      <label>Banco Conveniado</label>
                      <input
                        type="text"
                        placeholder="Ex.: Companhia de Energia"
                        value={mockFormData.bancoConveniado || ''}
                        onChange={(e) => handleMockFormChange('bancoConveniado', e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label>Código do Convênio</label>
                      <input
                        type="text"
                        placeholder="Ex.: 123456"
                        value={mockFormData.codigoConvenio || ''}
                        onChange={(e) => handleMockFormChange('codigoConvenio', e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label>Agência</label>
                      <input
                        type="text"
                        placeholder="Ex.: 1234"
                        value={mockFormData.agencia || ''}
                        onChange={(e) => handleMockFormChange('agencia', e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label>Conta Corrente</label>
                      <input
                        type="text"
                        placeholder="Ex.: 12345-6"
                        value={mockFormData.contaCorrente || ''}
                        onChange={(e) => handleMockFormChange('contaCorrente', e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label>CPF/CNPJ do Favorecido</label>
                      <input
                        type="text"
                        placeholder="Digite o CPF ou CNPJ"
                        value={mockFormData.cpfCnpj || ''}
                        onChange={(e) => handleMockFormChange('cpfCnpj', e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label>Valor Limite</label>
                      <input
                        type="text"
                        placeholder="Ex.: 500,00"
                        value={mockFormData.valorLimite || ''}
                        onChange={(e) => handleMockFormChange('valorLimite', e.target.value)}
                      />
                    </div>
                  </div>

                  <button
                    className="btn-secondary"
                    onClick={() => {
                      alert('Mock de entrada de dados preenchido com sucesso.');
                    }}
                    disabled={loading}
                  >
                    Salvar / Simular Request
                  </button>
                </>
              ) : activeCatalog.id === 'cta-003' || isContaCorrentePFCatalog(activeCatalog.name) || activeCatalog.name === 'Abertura de Contas' ? (
                <ContaCorrentePFForm
                  onSubmit={handleContaCorrentePFSubmit}
                  loading={loading}
                />
              ) : (
                <>
                  <p className="card-description">
                    Catálogo ainda sem formulário dedicado. (Mantido o fluxo antigo de higienização como fallback.)
                  </p>

                  <div className="form-container">
                    <h4>Campos para Higienização (_ST)</h4>
                    {(activeCatalog.fields || []).map((f) => (
                      <div key={f.key} className="form-field">
                        <label>{f.label}</label>
                        <input
                          type={f.type}
                          placeholder={f.placeholder}
                          onChange={(e) => handleInputChange(activeCatalog.id, f.key, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>

                  <button
                    className="btn-secondary"
                    onClick={() => executarMassa(activeCatalog)}
                    disabled={loading}
                  >
                    {loading ? 'Processando...' : 'Solicitar Geração'}
                  </button>
                </>
              )}
            </div>
          )}
        </section>

        {jobFlowStatus && (
          <section className="results-card">
            <div className="results-header">
              <h2>📦 Status do Job</h2>
            </div>
            <div className="results-body">
              <p>{jobFlowStatus}</p>
            </div>
          </section>
        )}

        {friendlyOutcome && (
          <section className="results-card">
            <div className="results-header">
              <h2>{friendlyOutcome.type === "warning" ? "⚠️ Resultado do Processo" : "✅ Resultado do Processo"}</h2>
            </div>
            <div className="results-body">
              <p><strong>{friendlyOutcome.title}</strong></p>
              {friendlyOutcome.lines.map((line, index) => (
                <p key={`${friendlyOutcome.type}-${index}`}>{line}</p>
              ))}
            </div>
          </section>
        )}

        {/* Painel de Resultados */}
        {result?.MassaGerada && (
          <section className="results-card">
            <div className="results-header">
              <h2>🎉 Carga de Dados Gerada com Sucesso!</h2>
            </div>
            <div className="results-body">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Campo Destino (Target)</th>
                    <th>Valor Gerado / Formatado</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.MassaGerada).map(([key, value]) => (
                    <tr key={key}>
                      <td><strong>{key}</strong></td>
                      <td><code>{value}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {result?.artifact && (
          <section className="results-card">
            <div className="results-header">
              <h2>✅ Artefato baixado</h2>
            </div>
            <div className="results-body">
              <p><strong>Job solicitado (pai):</strong> {result.artifact.requestedJobId || result.request?.data?.jobId || result.request?.jobId}</p>
              <p><strong>Job efetivo do ZIP:</strong> {result.artifact.effectiveJobId || result.artifact.childJobId || result.artifact.jobId}</p>
              <p><strong>Status:</strong> {result.artifact.status}</p>
              <p><strong>Arquivo:</strong> {result.artifact.savedZipFile}</p>
              <p><strong>Tamanho:</strong> {result.artifact.sizeBytes} bytes</p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
