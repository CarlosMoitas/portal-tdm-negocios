import React, { useEffect, useMemo, useState } from "react";
import "./ContaCorrentePFForm.css";
import { fetchPublishConfigurations } from "./services/gatewayApi";
import { CCPF } from "./tdod/ccpfConstants";
import {
  getCcpfDropdownOptions,
  getCcpfVariables,
  parsePreResolveList,
  resolveCcpfDependents,
  verifyCcpfMultiple,
} from "./tdod/tdodApi";

function getVar(state, name) {
  return state.find((v) => v.name === name);
}

function upsertVar(state, partial) {
  const idx = state.findIndex((v) => v.name === partial.name);
  if (idx === -1) return [...state, partial];
  const next = [...state];
  next[idx] = { ...next[idx], ...partial };
  return next;
}

function mergeResolvedState(current, resolved) {
  // resolved é array [{name, preResolveValue, value, preResolveError}]
  // fazemos merge por name.
  let next = [...current];
  for (const r of resolved || []) {
    next = upsertVar(next, r);
  }
  return next;
}

export default function ContaCorrentePFForm({ onSubmit, loading, initialPredefinedMode, initialAmbiente }) {
  const [tdodMeta, setTdodMeta] = useState(null);
  const [varState, setVarState] = useState([]);
  const [lovs, setLovs] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dropdownOptions, setDropdownOptions] = useState(null);
  const [tdmConnectionDetails, setTdmConnectionDetails] = useState({
    mode: "checking",
    message: "Validando metadados do TDM...",
  });

  // Predefined variables (como no Portal TDM)
  // - Default Values: usa defaults vindos do TDOD (variableDefaultValue)
  // - Last Used Values: carrega os últimos valores preenchidos pelo usuário (localStorage)
  const [predefinedMode, setPredefinedMode] = useState(
    initialPredefinedMode === "last" ? "last" : "default"
  ); // default | last
  const LAST_USED_KEY = "ccpf:lastUsedValues:v1";

  // Campos estáticos/locais (não TDOD) para compor o payload do request
  const [tipoContaPf, setTipoContaPf] = useState("02 - Conta Corrente PF");
  const [tipoContaPfOptions, setTipoContaPfOptions] = useState([
    "01 - Click Conta (Menor 16 anos)",
    "02 - Conta Corrente PF",
    "03 - Conta Corrente Pura",
    "04 - Conta Corrente Outras Instituições Razão 07-53",
    "05 - Conta Corrente Solidária e Conjunta New",
    "06 - Conta Depósito Judicial - PF",
    "07 - Conta Domiciliada no Exterior - DAC PF",
    "08 - Conta Domiciliado no Exterior - PF",
    "09 - Conta INSS",
    "10 - Conta Mercado Segurador",
    "11 - Conta NEXT",
    "12 - Conta Poupança PF",
    "13 - Conta Poupança Solidária e Conjunta",
    "14 - Conta Salário",
    "15 - Conta SMART",
    "16 - Conta Universitária",
  ]);
  const [ccpfConfigurationId, setCcpfConfigurationId] = useState("2982"); // Select configuration (TDM Generator configId)
  const [requestEmail, setRequestEmail] = useState("carlos.andremoitas@emeal.nttdata.com");
  const [selectConfigurations, setSelectConfigurations] = useState([]);
  const [scheduleMode, setScheduleMode] = useState("now"); // now | schedule
  const [scheduledDateTime, setScheduledDateTime] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16); // yyyy-MM-ddTHH:mm (para input datetime-local)
  });

  const isBusy = loading || busy;

  const visibleFields = useMemo(() => {
    // Labels precisam bater com o Portal TDM
    // Ordem ajustada para o ambiente aparecer primeiro (como no Portal TDM)
    return [
      {
        key: CCPF.names.ambiente,
        label:
          "VERIFICAR AMBIENTE PARA GERAR CONTA. DEVERÁ SER O MESMO AMBIENTE SELECIONADO NO SELECT CONFIGURATION. (***  ATENÇÃO , O AMBIENTE DE TI SERÁ DESABILITADO PARA NOVAS CONTAS ** )",
      },
      {
        key: "__ccpf_select_configuration",
        label: "Select configuration",
        kind: "STATIC_DDLB",
        required: true,
      },
      {
        key: "__ccpf_tipo_conta_pf",
        label: "Informe que tipo de Conta Corrente PF deseja abrir",
        kind: "STATIC_DDLB",
        required: true,
      },
      { key: CCPF.names.segmento, label: "Selecione o Segmento da Conta" },
      { key: CCPF.names.agencia, label: "Informar a Agência." },
      {
        key: CCPF.names.cpf,
        label:
          "Digitar somente os números do CPF validado (com o digito e precisa existir no PSDC) ou 0 para o TDM selecionar os CPF",
      },
      {
        key: CCPF.names.qtd,
        label: "Quantidade de contas a serem geradas (05 contas por geração)",
      },
      {
        key: CCPF.names.projetoJira,
        label: "Selecione o Projeto a qual você atende no momento",
      },
      {
        key: CCPF.names.dispositivo,
        label:
          "Deseja gerar a conta com dispositivo de segurança (SEM DISPOSITIVO gera a conta sem nenhum dispositivo de segurança).",
      },
    ];
  }, []);

  const sanitizeStateForTdm = (state) =>
    state.map(({ __displayType, __helpMessage, __isOptional, __defined, ...rest }) => rest);

  const syncTipoContaPfOptions = (options) => {
    if (!Array.isArray(options) || !options.length) return;

    const normalizedOptions = options
      .map((opt) => String(opt || "").trim())
      .filter(Boolean);

    if (!normalizedOptions.length) return;

    setTipoContaPfOptions(normalizedOptions);
    setTipoContaPf((current) =>
      normalizedOptions.includes(current) ? current : (normalizedOptions[0] || "")
    );
  };

  const loadSelectConfigurations = async () => {
    try {
      const configs = await fetchPublishConfigurations({
        projectId: CCPF.projectId,
        versionId: CCPF.versionId,
        levelId: CCPF.levelId,
      });

      const activeConfigs = (Array.isArray(configs) ? configs : [])
        .filter((config) => String(config?.configActive || "").toUpperCase() === "Y")
        .map((config) => ({
          id: String(config.configId),
          name: String(config.configName || config.configDescription || config.configId).trim(),
        }))
        .filter((config) => config.id && config.name);

      const nextConfigurationId = activeConfigs.some((config) => config.id === ccpfConfigurationId)
        ? ccpfConfigurationId
        : (activeConfigs[0]?.id || "");

      setSelectConfigurations(activeConfigs);
      setCcpfConfigurationId(nextConfigurationId);
    } catch (e) {
      console.warn("Falha ao carregar publish configurations do TDM.", e);
      setSelectConfigurations([]);
      setCcpfConfigurationId("");
    }
  };

  const loadInitial = async () => {
    setError(null);
    setBusy(true);
    try {
      await loadSelectConfigurations();

      const meta = await getCcpfVariables();
      setTdodMeta(meta);
      setTdmConnectionDetails({
        mode: meta?.__fallback ? "degraded" : "online",
        message: meta?.__fallback
          ? `Formulário carregado em modo contingência. Motivo: ${meta.__fallbackReason}`
          : "Metadados do formulário carregados diretamente do TDM.",
      });

      // Inicializa varState com defaults do TDOD (variableDefaultValue) quando existir.
      let initialState = (meta || []).map((v) => ({
        name: v.variableName,
        preResolveError: "",
        preResolveValue: v.variableDefaultValue ?? "",
        value:
          v.variableDefaultValue && v.variableDefaultValue !== "~EMPTY~"
            ? v.variableDefaultValue
            : "",
        // guardamos displayType para facilitar render
        __displayType: v.displayType,
        __helpMessage: v.helpMessage,
        __isOptional: v.isOptional,
        __defined: v.defined,
      }));

      // Se um ambiente foi escolhido diretamente no card (antes de entrar no
      // formulário), sobrescreve o valor inicial da variável de ambiente
      // (mesma variável usada no envio do request de Contas Correntes - PF).
      if (initialAmbiente) {
        initialState = initialState.map((v) =>
          v.name === CCPF.names.ambiente
            ? { ...v, value: initialAmbiente, preResolveValue: initialAmbiente }
            : v
        );
      }

      // Se usuário escolheu "Last Used Values", sobrescreve com valores salvos localmente.
      if (predefinedMode === "last") {
        try {
          const raw = localStorage.getItem(LAST_USED_KEY);
          const lastUsed = raw ? JSON.parse(raw) : null;
          if (lastUsed && typeof lastUsed === "object") {
            initialState = initialState.map((v) => ({
              ...v,
              value:
                lastUsed[v.name] !== undefined && lastUsed[v.name] !== null
                  ? String(lastUsed[v.name])
                  : v.value,
              preResolveValue:
                lastUsed[v.name] !== undefined && lastUsed[v.name] !== null
                  ? String(lastUsed[v.name])
                  : v.preResolveValue,
            }));
          }
        } catch (e) {
          console.warn("Falha ao carregar Last Used Values:", e);
        }
      }

      setVarState(initialState);

      // Para listas estáticas (RB/DDLB com @list), tentamos extrair do variable.listDefinition direto.
      // Para listas dinâmicas (sqllist/execsql), vamos resolver via variableResolveDependents
      // depois de ter um ambiente inicial.
      const nextLovs = {};
      for (const v of meta || []) {
        const name = v.variableName;
        const isList = v.displayType === "DDLB" || v.displayType === "RB";
        if (!isList) continue;

        const ld = v.listDefinition || "";
        const listMatch = ld.match(/@list\(([^)]*)\)@/i);
        if (listMatch && listMatch[1]) {
          const items = listMatch[1]
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          nextLovs[name] = items;
        }
      }
      setLovs(nextLovs);

      // Resolve dependências iniciais a partir do ambiente default (se existir)
      const ambiente = getVar(initialState, CCPF.names.ambiente);
      if (ambiente?.value) {
        // A API do TDM espera o estado completo das variáveis (não pode ser []).
        // Isso influencia LOVs dinâmicas (sqllist/execsql) como Segmento e Projeto Jira.
        const resolved = await resolveCcpfDependents({
          changedVariable: CCPF.names.ambiente,
          changedVariableValue: ambiente.value,
          variablesState: sanitizeStateForTdm(initialState),
        });

        const merged = mergeResolvedState(initialState, resolved);
        setVarState(merged);

        // Atualiza LOVs com base no preResolveValue retornado
        const updatedLovs = { ...nextLovs };
        for (const r of resolved || []) {
          const items = parsePreResolveList(r.preResolveValue);
          if (items.length) updatedLovs[r.name] = items;
        }
        setLovs(updatedLovs);

        // Combos completos (Portal): usa exatamente os endpoints capturados no teste.
        // Isso traz a lista grande de Segmento e também Serviço/Produto.
        try {
          const dd = await getCcpfDropdownOptions({
            seedAmbienteGerarConta: ambiente.value,
            seedAmbienteVinc: "TU",
          });

          setDropdownOptions(dd);
          syncTipoContaPfOptions(
            dd?.__ccpf_tipo_conta_pf ||
              dd?.tipoContaPf ||
              dd?.tipoContaCorrentePf ||
              dd?.P_TIPO_CONTA_PF ||
              dd?.p_tipo_conta_pf
          );

          // Mescla com o lovs atual, preferindo a lista completa quando existir.
          const mergedLovs = { ...updatedLovs };
          const mapKeys = [
            [CCPF.names.segmento, "p_SegmentoContaCorretePF"],
            [CCPF.names.segmento, "P_SEGMENTOCONTACORRETEPF"],
            ["P_SERVICO", "P_SERVICO"],
            ["P_PRODUTO", "P_PRODUTO"],
          ];

          for (const [targetKey, sourceKey] of mapKeys) {
            const items = dd?.[sourceKey];
            if (Array.isArray(items) && items.length) {
              mergedLovs[targetKey] = items;
            }
          }

          setLovs(mergedLovs);
        } catch (e) {
          console.warn("getCcpfDropdownOptions falhou (fallback mantido):", e);
        }
      }
    } catch (e) {
      console.error("Erro ao carregar TDOD (CCPF):", e);
      setError(e?.message || String(e));
      setTdmConnectionDetails({
        mode: "offline",
        message: e?.message || "Falha ao carregar metadados do TDM.",
      });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [predefinedMode]);

  const updateValue = async (name, value) => {
    // Atualiza state local
    const next = upsertVar(varState, { name, value });
    setVarState(next);

    // Regras de dependência: quando ambiente muda, resolve dependents
    if (name === CCPF.names.ambiente) {
      setBusy(true);
      try {
        const resolved = await resolveCcpfDependents({
          changedVariable: name,
          changedVariableValue: value,
          variablesState: sanitizeStateForTdm(next),
        });

        const merged = mergeResolvedState(next, resolved);
        setVarState(merged);

        const updatedLovs = { ...lovs };
        for (const r of resolved || []) {
          const items = parsePreResolveList(r.preResolveValue);
          if (items.length) updatedLovs[r.name] = items;
        }
        setLovs(updatedLovs);

        // Ao trocar ambiente, precisamos re-obter as LOVs "completas" do Portal (Segmento/Serviço/Produto)
        // para não ficar com lista parcial / fallback.
        try {
          const dd = await getCcpfDropdownOptions({
            seedAmbienteGerarConta: value,
            seedAmbienteVinc: "TU",
          });

          setDropdownOptions(dd);
          syncTipoContaPfOptions(
            dd?.__ccpf_tipo_conta_pf ||
              dd?.tipoContaPf ||
              dd?.tipoContaCorrentePf ||
              dd?.P_TIPO_CONTA_PF ||
              dd?.p_tipo_conta_pf
          );

          const mergedLovs = { ...updatedLovs };
          const mapKeys = [
            [CCPF.names.segmento, "p_SegmentoContaCorretePF"],
            [CCPF.names.segmento, "P_SEGMENTOCONTACORRETEPF"],
            ["P_SERVICO", "P_SERVICO"],
            ["P_PRODUTO", "P_PRODUTO"],
          ];

          for (const [targetKey, sourceKey] of mapKeys) {
            const items = dd?.[sourceKey];
            if (Array.isArray(items) && items.length) {
              mergedLovs[targetKey] = items;
            }
          }

          setLovs(mergedLovs);
        } catch (e) {
          console.warn("getCcpfDropdownOptions falhou ao trocar ambiente:", e);
        }
      } catch (e) {
        console.error("Erro ao resolver dependências:", e);
        alert(`Falha ao resolver listas dependentes no TDM.\n${e?.message || ""}`);
      } finally {
        setBusy(false);
      }
      return;
    }

    // Validações: se cpf ou qtd mudar, podemos chamar variablesMultipleVerification (opcional)
    if (name === CCPF.names.cpf || name === CCPF.names.qtd) {
      setBusy(true);
      try {
        const verifyPayload = [getVar(next, CCPF.names.cpf), getVar(next, CCPF.names.qtd)]
          .filter(Boolean)
          .map(({ __displayType, __helpMessage, __isOptional, __defined, ...rest }) => rest);

        if (verifyPayload.length) {
          const verified = await verifyCcpfMultiple(verifyPayload);
          const merged = mergeResolvedState(next, verified);
          setVarState(merged);
        }
      } catch (e) {
        console.warn("variablesMultipleVerification falhou (ignorado):", e);
      } finally {
        setBusy(false);
      }
    }
  };

  const handleRequest = async () => {
    if (!tdodMeta || !varState.length) {
      alert("Os metadados do TDM ainda não foram carregados.");
      return;
    }

    const requiredMissing = visibleFields
      .filter((field) => field.required || !(tdodMeta || []).find((m) => m.variableName === field.key)?.isOptional)
      .filter((field) => !String(
        field.key === "__ccpf_tipo_conta_pf"
          ? tipoContaPf
          : field.key === "__ccpf_select_configuration"
            ? ccpfConfigurationId
            : getVar(varState, field.key)?.value ?? ""
      ).trim())
      .map((field) => field.label);

    if (requiredMissing.length) {
      alert(`Preencha os campos obrigatórios antes de enviar:\n- ${requiredMissing.join("\n- ")}`);
      return;
    }

    // Converte varState -> { [name]: value } para o onSubmit
    const params = {};
    for (const v of varState) {
      if (!v?.name) continue;
      params[v.name] = v.value;
    }

    // Salvar "Last Used Values" (apenas variáveis TDOD)
    try {
      const toSave = {};
      for (const v of varState) {
        if (!v?.name) continue;
        toSave[v.name] = v.value;
      }
      localStorage.setItem(LAST_USED_KEY, JSON.stringify(toSave));
    } catch (e) {
      console.warn("Falha ao salvar Last Used Values:", e);
    }

    // Campos locais para o request (payload)
    params.__ccpf_tipo_conta_pf = tipoContaPf;
    params.__ccpf_configuration_id = ccpfConfigurationId;
    params.__request_email = requestEmail;
    params.__schedule_mode = scheduleMode;
    params.__scheduled_datetime = scheduledDateTime;

    // metadata da seleção (útil para debug/auditoria)
    params.__predefined_variables_mode = predefinedMode;

    // Alinhar com payload do Portal TDM (ele envia esse flag quando Default/Last Used é selecionado)
    // true quando "Default Values" está ativo.
    params.defaultParamsLoaded = predefinedMode === "default";

    return onSubmit(params);
  };

  const renderField = (fieldKey, label, fieldDef = null) => {
    if (fieldKey === "__ccpf_tipo_conta_pf") {
      const options = tipoContaPfOptions;
      return (
        <div className="form-group" key={fieldKey}>
          <label>
            {label}
            <span className="required"> *</span>
          </label>
          <select
            className="form-select"
            value={tipoContaPf}
            onChange={(e) => setTipoContaPf(e.target.value)}
            disabled={isBusy}
          >
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (fieldKey === "__ccpf_select_configuration") {
      return (
        <div className="form-group" key={fieldKey}>
          <label>
            {label}
            <span className="required"> *</span>
          </label>
          <select
            className="form-select"
            value={ccpfConfigurationId}
            onChange={(e) => setCcpfConfigurationId(e.target.value)}
            disabled={isBusy}
          >
            {selectConfigurations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      );
    }

    const meta = (tdodMeta || []).find((m) => m.variableName === fieldKey);
    const displayType = meta?.displayType;
    const isOptional = meta?.isOptional;

    const current = getVar(varState, fieldKey);
    const currentValue = current?.value ?? "";

    const FORCE_SEGMENTO_OPTIONS = true;

    const options = (() => {
      if (fieldKey === CCPF.names.segmento && FORCE_SEGMENTO_OPTIONS) {
        return [
          "000-CLIENTE CLASSIC",
          "001-VAREJO - SEGTO 1-PF",
          "002-VAREJO EXCLUSIVE PF",
          "003-SEGMENTO  3",
          "004-SEGMENTO  4",
          "005-SEGMENTO  5",
          "006-SEGMENTO  6",
          "007-VAREJO FISICA",
          "008-SEGMENTO  8",
          "009-VAREJO EMPRESA PF",
          "013-SEGMENTO  13",
          "014-014-CONTA APP MOBILE",
          "017-PLAT EXCLUSIVE",
          "021-CONTA JOVEM",
          "024-BRADESCO DIGITAL",
          "413-PRINCIPAL LIG P3",
          "030-SEGMENTO 30",
          "031-BRADESCO DIGITAL 1",
          "032-SEGMENTO  32",
          "033-SEGMENTO 33",
          "034-SEGMENTO  34",
          "036-SEGMENTO 036",
          "040-SEGMENTO  40",
          "041-SEGMENTO  41",
          "042-SEGMENTO  42",
          "043-SEGMENTO 043",
          "044-SEGMENTO 044",
          "046-SEGENTO 046",
          "047-SEGMENTO 047",
          "051-CTA ESPECIAL",
          "060-CTA ESPECIAL COM NIS",
          "061-CTA ESPECIAL",
          "065-CTA ESPECIAL COM NIS",
          "076-EXCLUS.APP MOBILE PF",
          "080-SEGMENTO  080",
          "421-PJ BASE",
          "099-VAREJO PF",
          "100-PRIME 100",
          "101-PRIME 101",
          "102-SEGMENTO  102",
          "103-SEGMENTO  103",
          "104-SEGMENTO  104",
          "105-SEGMENTO  105",
          "106-SEGMENTO  106",
          "107-SEGMENTO  107",
          "108-SEGMENTO  108",
          "109-SEGMENTO  109",
          "110-SEGMENTO  110",
          "111-SEGMENTO  111",
          "112-SEGMENTO  112",
          "113-SEGMENTO  113",
          "114-SEGMENTO  114",
          "115-SEGMENTO  115",
          "116-PLAT PRIME 1",
          "117-PLAT PRIME",
          "118-SEGMENTO  118",
          "119-SEGMENTO  119",
          "120-SEGMENTO  120",
          "121-SEGMENTO  121",
          "122-SEGMENTO  122",
          "123-SEGMENTO  123",
          "422-PJ PLUS",
          "124-SEGMENTO  124",
          "125-SEGMENTO  125",
          "126-PLAT PRIME FRANQUIA",
          "127-SEGMENTO  127",
          "128-SEGMENTO  128",
          "129-SEGMENTO  129",
          "130-SEGMENTO  130",
          "131-SEGMENTO  131",
          "132-SEGMENTO  132",
          "133-CONTA DIGITAL PRIME",
          "134-SEGMENTO  134",
          "135-SEGMENTO  135",
          "136-SEGMENTO  136",
          "137-SEGMENTO  137",
          "138-SEGMENTO  138",
          "139-PRIME - SEGTO 139-PF",
          "140-SEGMENTO  140",
          "141-PLAT PRIME INVEST",
          "143-SEGMENTO 143",
          "144-SEGMENTO 144",
          "146-SEGMENTO 146",
          "148-PRIME-SEGTO 148 - PF",
          "149-PRIME PF",
          "423-PJ SUPERIOR",
          "150-PRIVATE TESTE",
          "151-PRIVATE/PRIME",
          "152-SEGMENTO  152",
          "153-SEGMENTO  153",
          "154-SEGMENTO  154",
          "155-SEGMENTO  155",
          "156-SEGMENTO  156",
          "157-SEGMENTO  157",
          "158-SEGMENTO  158",
          "159-SEGMENTO  159",
          "160-SEGMENTO  160",
          "165-SEGMENTO  166",
          "166-SEGMENTO  166",
          "167-SEGMENTO  167",
          "200-PRIVATE",
          "201-CORPORATE TESTE",
          "202-CORPORATE SP3",
          "203-CORPORATE SP4",
          "204-CORPORATE 204",
          "209-CORPORATE MG",
          "220-CORPORATE",
          "240-CORPORATE EURO DESK",
          "249-CORP./LARGE CORP.",
          "531-MASSIFICADO 2",
          "250-EMPRESAS",
          "258-PRIME",
          "280-HIGH MIDDLE I",
          "285-HIGH MIDDLE II",
          "290-E. E. CONE SUL",
          "295-E. E. CONE NORTE",
          "299-EMPRESAS",
          "300-SEGMENTO 300",
          "301-SEGMENTO 301",
          "302-SEGMENTO  302 PF",
          "304-SEGMENTO  304",
          "305-SEGMENTO  305",
          "307-SEGMENTO  307",
          "308-SEGMENTO  308",
          "310-SEGMENTO  310 PF",
          "311-SEGMENTO  311",
          "600-SEGMENTO 600",
          "998-NAO CORRENTISTAS",
          "999-SEGMENTO 999",
          "400-PRINCIPAL",
          "440-AFLUENTES PLUS",
          "444-AFLUENTES HIGH",
          "401-PRINCIPAL P1",
          "402-PRINCIPAL P2",
          "403-PRINCIPAL P3",
          "411-PRINCIPAL LIG P1",
          "412-PRINCIPAL LIG P2",
          "500-MASSIFICADO",
          "054-NEGOCIOS 1",
          "055-NEGOCIOS 2",
          "019-PLAT CONTABIL PRIME",
          "524-MASSIFICADO 1",
        ];
      }

      if (lovs[fieldKey]) return lovs[fieldKey];

      if (fieldKey === CCPF.names.projetoJira) {
        return [
          "AGENTIX-AGENTIX | AgentiX",
          "CERTSV-CORPORATIVO | Engenharia da Qualidade Virtualizacao",
          "CPTDM-CORPORATIVO | TDM",
          "ENGPBIA-ENGENHARIA DE PLATAFORMA | BIA TECH",
          "ENGPTB-ENGENHARIA DE PLATAFORMA | Tribo",
        ];
      }

      if (fieldKey === "__ccpf_select_configuration") {
        return [
          "Gerar Contas - NOVO TI",
          "Gerar Contas - NOVO TI (tabelas TRAG)",
          "Gerar Contas - TU",
          "Gerar Contas - TU (tabelas TRAG)",
        ];
      }

      return [];
    })();

    if (displayType === "DDLB") {
      return (
        <div className="form-group" key={fieldKey}>
          <label>
            {label}
            {!isOptional ? <span className="required"> *</span> : null}
          </label>
          <select
            className="form-select"
            value={currentValue}
            onChange={(e) => updateValue(fieldKey, e.target.value)}
            disabled={isBusy}
          >
            <option value=""></option>
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          {meta?.helpMessage ? <small>{meta.helpMessage}</small> : null}
        </div>
      );
    }

    if (displayType === "RB") {
      return (
        <div className="form-group" key={fieldKey}>
          <label>
            {label}
            {!isOptional ? <span className="required"> *</span> : null}
          </label>
          <div className="radio-group">
            {options.map((opt) => (
              <label className="radio-option" key={opt}>
                <input
                  type="radio"
                  name={fieldKey}
                  value={opt}
                  checked={currentValue === opt}
                  onChange={(e) => updateValue(fieldKey, e.target.value)}
                  disabled={isBusy}
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
          {meta?.helpMessage ? <small>{meta.helpMessage}</small> : null}
        </div>
      );
    }

    // Default: input text/number
    const inputType = meta?.variableType === "NUMBER" ? "number" : "text";

    return (
      <div className="form-group" key={fieldKey}>
        <label>
          {label}
          {!isOptional ? <span className="required"> *</span> : null}
        </label>
        <input
          className="form-input"
          type={inputType}
          value={currentValue}
          onChange={(e) => updateValue(fieldKey, e.target.value)}
          disabled={isBusy}
        />
        {meta?.helpMessage ? <small>{meta.helpMessage}</small> : null}
      </div>
    );
  };

  return (
    <div className="conta-corrente-pf-form">
      <div className="form-header">
        <h2>New Request - Contas Correntes - PF</h2>
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: "100%" }} />
        </div>
        <div className="step-indicator">Running Publish Job Count: 0</div>
      </div>

      <div
        className={
          tdmConnectionDetails.mode === "online"
            ? "ccpf-success"
            : tdmConnectionDetails.mode === "degraded"
              ? "ccpf-warning"
              : tdmConnectionDetails.mode === "offline"
                ? "ccpf-error"
                : "ccpf-loading"
        }
      >
        <strong>
          {tdmConnectionDetails.mode === "online"
            ? "Conexão do formulário com TDM concluída"
            : tdmConnectionDetails.mode === "degraded"
              ? "Conexão parcial do formulário com TDM"
              : tdmConnectionDetails.mode === "offline"
                ? "Falha na conexão do formulário com TDM"
                : "Validando conexão do formulário com TDM"}
        </strong>
        <div>{tdmConnectionDetails.message}</div>
      </div>

      {error ? (
        <div className="ccpf-error">
          <strong>Erro ao carregar metadados do TDM</strong>
          <div>{error}</div>
        </div>
      ) : null}

      {!tdodMeta && !error ? <div className="ccpf-loading">Carregando campos...</div> : null}

      {tdodMeta ? (
        <div className="form-body">
          <div className="form-step">
            <h3>02 - Conta Corrente PF</h3>

            <div className="form-group" style={{ marginBottom: 16 }}>
              <label>Predefined variables</label>
              <div className="radio-group">
                <label className="radio-option">
                  <input
                    type="radio"
                    name="__predefined_variables"
                    value="default"
                    checked={predefinedMode === "default"}
                    onChange={() => setPredefinedMode("default")}
                    disabled={isBusy}
                  />
                  <span>Default Values</span>
                </label>
                <label className="radio-option">
                  <input
                    type="radio"
                    name="__predefined_variables"
                    value="last"
                    checked={predefinedMode === "last"}
                    onChange={() => setPredefinedMode("last")}
                    disabled={isBusy}
                  />
                  <span>Last Used Values</span>
                </label>
              </div>
            </div>

            <div className="step-description">
              {getVar(varState, CCPF.names.ambiente)?.__helpMessage ||
                "Preencha os campos conforme o Portal TDM."}
            </div>

            {visibleFields.map((f) => renderField(f.key, f.label, f))}
          </div>

          <div className="form-footer">
            <button className="btn-cancel" type="button" disabled={isBusy}>
              Cancel
            </button>

            <div className="button-group">
              <button className="btn-back" type="button" disabled={isBusy}>
                Back
              </button>
              <button className="btn-request" type="button" onClick={handleRequest} disabled={isBusy}>
                {isBusy ? "Processando..." : "Request"}
              </button>
            </div>
          </div>

          <div className="form-step" style={{ marginTop: 24 }}>
            <h3>Configure request</h3>

            <div className="form-group">
              <label>Email</label>
              <input
                className="form-input"
                type="email"
                value={requestEmail}
                onChange={(e) => setRequestEmail(e.target.value)}
                disabled={isBusy}
              />
              <small>
                If you leave this field blank, the Request will be sent to your registered email
                address.
              </small>
            </div>

            <div className="form-group">
              <label>Schedule</label>
              <div className="radio-group">
                <label className="radio-option">
                  <input
                    type="radio"
                    name="__schedule"
                    value="now"
                    checked={scheduleMode === "now"}
                    onChange={() => setScheduleMode("now")}
                    disabled={isBusy}
                  />
                  <span>Now</span>
                </label>
                <label className="radio-option">
                  <input
                    type="radio"
                    name="__schedule"
                    value="schedule"
                    checked={scheduleMode === "schedule"}
                    onChange={() => setScheduleMode("schedule")}
                    disabled={isBusy}
                  />
                  <span>Schedule</span>
                </label>
              </div>
            </div>

            <div className="form-group">
              <input
                className="form-input"
                type="datetime-local"
                value={scheduledDateTime}
                onChange={(e) => setScheduledDateTime(e.target.value)}
                disabled={isBusy || scheduleMode !== "schedule"}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
