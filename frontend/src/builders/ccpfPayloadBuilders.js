function normalizeAmbienteValue(value) {
  return String(value || "")
    .trim()
    .replace(/\s*\+\s*/g, " ")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s{2,}/g, " ");
}

function getFormValue(formData, key, fallback) {
  const value = formData?.[key];
  if (value === undefined || value === null) return fallback;

  const normalizedValue = String(value).trim();
  return normalizedValue === "" ? fallback : normalizedValue;
}

function resolveTipoContaPfSelection(tipoContaPf) {
  const normalized = String(tipoContaPf || "").trim();
  if (!normalized) {
    return {
      vtfnodeDesc: "02 - Conta Corrente PF",
      vtfnodeID: "11020",
      vtfnodeName: "02 - Conta Corrente PF",
    };
  }

  const match = normalized.match(/^(\d+)\s*-\s*(.+)$/);
  if (!match) {
    return {
      vtfnodeDesc: normalized,
      vtfnodeID: "11020",
      vtfnodeName: normalized,
    };
  }

  const code = match[1].padStart(2, "0");
  return {
    vtfnodeDesc: normalized,
    vtfnodeID: `11${code}0`,
    vtfnodeName: normalized,
  };
}

export function inferConnectionProfile(ambiente, configurationId) {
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

export function isTuAmbiente(ambiente) {
  return normalizeAmbienteValue(ambiente).toUpperCase() === "PDB204P - TU";
}

function isNovoTiAmbiente(ambiente) {
  return normalizeAmbienteValue(ambiente).toUpperCase().includes("NOVO TI");
}

export function buildContaCorrentePfPayload(formData) {
  const emailFromForm = getFormValue(
    formData,
    "__request_email",
    "carlos.andremoitas@emeal.nttdata.com"
  );
  const scheduleMode = getFormValue(formData, "__schedule_mode", "now");
  const scheduledFromForm = getFormValue(formData, "__scheduled_datetime", "");
  const scheduledIso =
    scheduleMode === "schedule" && scheduledFromForm
      ? new Date(scheduledFromForm).toISOString()
      : new Date().toISOString();

  const ambienteSelecionado = normalizeAmbienteValue(
    getFormValue(formData, "p_ambiente_gerar_conta", "PDB204P - TU")
  );
  const configurationId = isNovoTiAmbiente(ambienteSelecionado)
    ? "2985"
    : isTuAmbiente(ambienteSelecionado)
      ? "2982"
      : getFormValue(formData, "__ccpf_configuration_id", "");
  const resolvedConnectionProfile = inferConnectionProfile(
    ambienteSelecionado,
    configurationId
  );

  const tipoContaPfSelection = resolveTipoContaPfSelection(
    getFormValue(formData, "__ccpf_tipo_conta_pf", "02 - Conta Corrente PF")
  );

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
      value: getFormValue(formData, "p_SegmentoContaCorretePF", "000-CLIENTE CLASSIC"),
    },
    {
      name: "p_agencia",
      preResolveError: "",
      preResolveValue: "",
      value: getFormValue(formData, "p_agencia", ""),
    },
    {
      name: "p_cpf",
      preResolveError: "",
      preResolveValue: "",
      value: getFormValue(formData, "p_cpf", "0"),
    },
    {
      name: "p_qtdcontas_ger",
      preResolveError: "",
      preResolveValue: "",
      value: getFormValue(formData, "p_qtdcontas_ger", "1"),
    },
    {
      name: "p_projeto_jira",
      preResolveError: "",
      preResolveValue: "",
      value: getFormValue(formData, "p_projeto_jira", ""),
    },
    {
      name: "p_tp_disp",
      preResolveError: "",
      preResolveValue: "",
      value: getFormValue(formData, "p_tp_disp", "SEM DISPOSITIVO"),
    },
  ];

  return {
    emailFromForm,
    scheduledIso,
    ambienteSelecionado,
    configurationId,
    resolvedConnectionProfile,
    payload: {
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
            vtfnodeDesc: tipoContaPfSelection.vtfnodeDesc,
            vtfnodeID: tipoContaPfSelection.vtfnodeID,
            vtfnodeName: tipoContaPfSelection.vtfnodeName,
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
    },
  };
}

export function buildDebitoAutomaticoPayloadFromContaForm(
  formData,
  emailFromForm,
  contaGerada
) {
  const ambienteSelecionado = normalizeAmbienteValue(
    getFormValue(formData, "p_ambiente_gerar_conta", "PDB204P - TU")
  );
  const isNovoTi = ambienteSelecionado.toUpperCase().includes("NOVO TI");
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
          levelID: 3101,
          publishVariables: [
            {
              name: "p_combo_ctpo_crtl_db_uf",
              preResolveError: "",
              preResolveValue: "",
              value: "01-SP                                      ",
            },
            {
              name: "p_combo_ctpo_crtl_db",
              preResolveError: "",
              preResolveValue: "",
              value: "001-Energia Elétrica                   ",
            },
            {
              name: "p_combo_empresa",
              preResolveError: "",
              preResolveValue: "",
              value: "2269651-0000000906-CETRIL/SP                                - 01237               ",
            },
            {
              name: "p_agencia",
              preResolveError: "",
              preResolveValue: "",
              value: getFormValue(formData, "p_agencia", ""),
            },
            {
              name: "p_conta",
              preResolveError: "",
              preResolveValue: "",
              value: String(contaGerada || "").trim(),
            },
            {
              name: "p_combo_contratante",
              preResolveError: "",
              preResolveValue: "",
              value: "999-NOVO CONTRATO",
            },
            {
              name: "p_qntd",
              preResolveError: "",
              preResolveValue: "",
              value: "1",
            },
            {
              name: "p_projeto_jira",
              preResolveError: "",
              preResolveValue: "",
              value: getFormValue(formData, "p_projeto_jira", ""),
            },
          ],
          seq: 1,
          vtfnodeDesc: "Débito Automático Corrente Mobile e TF",
          vtfnodeID: "53470",
          vtfnodeName: "Débito Automático Corrente Mobile e TF",
          iterations: 1,
          csvDelimiter: null,
          csvQuotationMarks: null,
          configurationId: isNovoTi ? 2369 : 845,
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
      jobTitle: "Débito Automático Data Request",
      username: "m605128",
    },
    dataDesign: {
      projectID: 2346,
      versionID: 2351,
    },
    advancedToggleFlag: true,
  };
}

export function buildMaPayloadFromContaForm(formData, emailFromForm, contaGerada) {
  const ambienteSelecionado = normalizeAmbienteValue(
    getFormValue(formData, "p_ambiente_gerar_conta", "PDB204P - TU")
  );
  const isNovoTi = ambienteSelecionado.toUpperCase().includes("NOVO TI");

  const maConfiguration = isNovoTi
    ? {
        configurationId: 3032,
        levelID: 4593,
        vtfnodeDesc: "Habilitar MA NOVO TI",
        vtfnodeID: "540",
        vtfnodeName: "Habilitar MA NOVO TI",
      }
    : {
        configurationId: 3019,
        levelID: 4588,
        vtfnodeDesc: "Habilitar Conta MA TU",
        vtfnodeID: "420",
        vtfnodeName: "Habilitar Conta MA TU",
      };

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
          levelID: maConfiguration.levelID,
          publishVariables: [
            {
              name: "P_AGENCIA_MA",
              preResolveError: "",
              preResolveValue: "",
              value: getFormValue(formData, "p_agencia", ""),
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
              value: getFormValue(formData, "p_projeto_jira", ""),
            },
          ],
          seq: 1,
          vtfnodeDesc: maConfiguration.vtfnodeDesc,
          vtfnodeID: maConfiguration.vtfnodeID,
          vtfnodeName: maConfiguration.vtfnodeName,
          iterations: 1,
          csvDelimiter: null,
          csvQuotationMarks: null,
          configurationId: maConfiguration.configurationId,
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
