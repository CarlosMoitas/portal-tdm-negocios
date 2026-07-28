import { CCPF } from "./ccpfConstants";

function normalizePortalDependentValue(value) {
  if (value === undefined || value === null) return "";

  return String(value)
    .trim()
    .replace(/\s*\+\s*/g, " ")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s{2,}/g, " ");
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await res.json()
    : await res.text();

  if (!res.ok) {
    const msg = typeof data === "string"
      ? data
      : data?.details || data?.message || data?.error || "Erro na API";
    throw new Error(msg);
  }
  return data;
}

function buildCcpfVariablesFallback(error) {
  const fallback = [
      {
        variableName: CCPF.names.ambiente,
        displayType: "RB",
        isOptional: false,
        variableType: "STRING",
        variableDefaultValue: "PDB204P - TU",
        listDefinition: "@list(PDB204P - TU, PCM2AB - NOVO TI)@",
        helpMessage:
          "SELECIONAR O AMBIENTE ONDE SERÁ CRIADA A CONTA CORRENTE. DEVERÁ SER O MESMO AMBIENTE SELECIONADO NO SELECT CONFIGURATION.",
        defined: true,
      },
      {
        variableName: CCPF.names.segmento,
        displayType: "DDLB",
        isOptional: false,
        variableType: "STRING",
        variableDefaultValue: "",
        listDefinition:
          "@list(000-CLIENTE CLASSIC,001-VAREJO - SEGTO 1-PF,002-VAREJO EXCLUSIVE PF,003-SEGMENTO 3,004-SEGMENTO 4,005-SEGMENTO 5,006-SEGMENTO 6,007-VAREJO FISICA,008-SEGMENTO 8,009-VAREJO EMPRESA PF)@",
        helpMessage: "",
        defined: true,
      },
      {
        variableName: CCPF.names.agencia,
        displayType: "TEXT",
        isOptional: false,
        variableType: "STRING",
        variableDefaultValue: "",
        listDefinition: "",
        helpMessage: "",
        defined: true,
      },
      {
        variableName: CCPF.names.cpf,
        displayType: "TEXT",
        isOptional: false,
        variableType: "NUMBER",
        variableDefaultValue: "0",
        listDefinition: "",
        helpMessage:
          "Digitar somente os números do CPF validado (com o digito e precisa existir no PSDC) ou 0 para o TDM selecionar os CPF",
        defined: true,
      },
      {
        variableName: CCPF.names.qtd,
        displayType: "TEXT",
        isOptional: false,
        variableType: "NUMBER",
        variableDefaultValue: "1",
        listDefinition: "",
        helpMessage: "Permite no máximo 05 Contas por execução",
        defined: true,
      },
      {
        variableName: CCPF.names.projetoJira,
        displayType: "DDLB",
        isOptional: false,
        variableType: "STRING",
        variableDefaultValue: "",
        listDefinition:
          "@list(AGENTIX-AGENTIX | AgentiX,CERTSV-CORPORATIVO | Engenharia da Qualidade Virtualizacao,CPTDM-CORPORATIVO | TDM,ENGPBIA-ENGENHARIA DE PLATAFORMA | BIA TECH,ENGPTB-ENGENHARIA DE PLATAFORMA | Tribo)@",
        helpMessage: "",
        defined: true,
      },
      {
        variableName: CCPF.names.dispositivo,
        displayType: "RB",
        isOptional: false,
        variableType: "STRING",
        variableDefaultValue: "SEM DISPOSITIVO",
        listDefinition: "@list(SEM DISPOSITIVO, TANCODE)@",
        helpMessage:
          "Sem dispositivo = Gera a conta sem nenhum dispositivo de segurança. Tancode = Gera a conta com o Tancode. O Tancode associado é apagado no dia seguinte no ambiente de TU.",
        defined: true,
      },
    ];

  fallback.__fallback = true;
  fallback.__fallbackReason =
    error?.message || "Falha ao carregar metadados reais do TDM.";

  return fallback;
}

export async function getCcpfVariables() {
  const { projectId, versionId, levelId } = CCPF;

  try {
    const data = await fetchJson(
      `/gw/api/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variables`
    );

    if (Array.isArray(data)) {
      data.__fallback = false;
      data.__fallbackReason = "";
    }

    return data;
  } catch (e) {
    // Fallback fixo (quando gateway/TDM não estão disponíveis).
    // Mantém o formulário funcional e com dropdowns populados conforme telas fornecidas.
    return buildCcpfVariablesFallback(e);
  }
}

/**
 * Resolve LOVs dependentes no TDM.
 * changedVariable/changingValue vai na querystring; o estado inteiro das variáveis vai no body.
 */
export async function resolveCcpfDependents({
  changedVariable,
  changedVariableValue,
  variablesState,
}) {
  const { projectId, versionId, levelId } = CCPF;

  const qs = new URLSearchParams();
  qs.set("changedVariable", changedVariable);
  if (changedVariableValue !== undefined && changedVariableValue !== null) {
    qs.set("changedVariableValue", changedVariableValue);
  }

  try {
    return await fetchJson(
      `/gw/api/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variableResolveDependents?${qs.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(variablesState),
      }
    );
  } catch {
    return [];
  }
}

/**
 * Resolve combos do CCPF usando a mesma lógica do Portal:
 * - parse local quando listDefinition é @aslist(@list(...))@
 * - resolve via variableResolveDependents (retorno vem em preResolveValue como CSV)
 *
 * Retorna um mapa: { [variableName]: string[] } (lista de labels/values).
 */
export async function getCcpfDropdownOptions({
  seedAmbienteGerarConta = "PDB204P - TU",
  seedAmbienteVinc = "TU",
} = {}) {
  const variables = await getCcpfVariables();

  // Normaliza nome vindo do TDM: pode ser variableName ou name dependendo do endpoint.
  const getName = (v) => v?.variableName || v?.name;

  const dropdowns = (Array.isArray(variables) ? variables : []).filter((v) =>
    ["DDLB", "RB"].includes(String(v?.displayType || "").toUpperCase())
  );

  // 1) parse local das listas literais
  const optionsByName = {};
  for (const v of dropdowns) {
    const name = getName(v);
    const listDef = String(v?.listDefinition || "");

    // compatível com os testes: "@aslist(@list(A,B)@)@"
    const m = listDef.match(/@aslist\(\s*@list\(([\s\S]*?)\)@\s*\)@/i);
    if (m) {
      optionsByName[name] = m[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  // 2) resolve via dependents para pegar LOVs SQL (Segmento/Serviço/Produto)
  const baseState = [
    { name: "Repeat_3309", preResolveError: "", preResolveValue: "1", value: "" },
    {
      name: "p_ambiente_gerar_conta",
      preResolveError: "",
      preResolveValue: seedAmbienteGerarConta,
      value: seedAmbienteGerarConta,
    },
    {
      name: "P_ambiente_vinc",
      preResolveError: "",
      preResolveValue: seedAmbienteVinc,
      value: seedAmbienteVinc,
    },
  ];

  // 2.1 Segmento depende do ambiente gerar conta
  const changedVariableValueAmbGerar = normalizePortalDependentValue(seedAmbienteGerarConta);

  const resolvedAmbGerar = await resolveCcpfDependents({
    changedVariable: "p_ambiente_gerar_conta",
    changedVariableValue: changedVariableValueAmbGerar,
    variablesState: baseState,
  });

  if (Array.isArray(resolvedAmbGerar)) {
    for (const it of resolvedAmbGerar) {
      const name = it?.name;
      if (!name) continue;

      const opts = parsePreResolveList(it?.preResolveValue);
      if (opts.length > 1) {
        optionsByName[name] = opts;
      }
    }
  }

  // 2.2 Serviço/Produto dependem do ambiente vinc
  const resolvedAmbVinc = await resolveCcpfDependents({
    changedVariable: "P_ambiente_vinc",
    changedVariableValue: seedAmbienteVinc,
    variablesState: baseState,
  });

  if (Array.isArray(resolvedAmbVinc)) {
    for (const it of resolvedAmbVinc) {
      const name = it?.name;
      if (!name) continue;

      const opts = parsePreResolveList(it?.preResolveValue);
      if (opts.length > 1) {
        optionsByName[name] = opts;
      }
    }
  }

  // Normalização: também expõe em camelcase onde aplicável
  if (optionsByName.P_SEGMENTOCONTACORRETEPF && !optionsByName.p_SegmentoContaCorretePF) {
    optionsByName.p_SegmentoContaCorretePF = optionsByName.P_SEGMENTOCONTACORRETEPF;
  }
  if (optionsByName.P_SERVICO && !optionsByName.P_SERVICO) {
    // noop (já está)
  }
  if (optionsByName.P_PRODUTO && !optionsByName.P_PRODUTO) {
    // noop (já está)
  }

  return optionsByName;
}

export async function verifyCcpfMultiple(variablesState) {
  const { projectId, versionId, levelId } = CCPF;
  try {
    return await fetchJson(
      `/gw/api/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variablesMultipleVerification`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(variablesState),
      }
    );
  } catch {
    return [];
  }
}

/**
 * Converte o preResolveValue do TDM (string separada por vírgula) em opções.
 * Alguns catálogos retornam coisas vazias ou placeholders (~EMPTY~).
 */
export function parsePreResolveList(preResolveValue) {
  if (preResolveValue === undefined || preResolveValue === null) return [];

  // Alguns endpoints podem retornar array já resolvido, ou string.
  if (Array.isArray(preResolveValue)) {
    return preResolveValue.map((s) => String(s).trim()).filter(Boolean);
  }

  const str = String(preResolveValue).trim();
  if (!str || str === "~EMPTY~") return [];

  // O TDM normalmente manda CSV, mas já vimos casos com quebra de linha.
  return str
    .split(/[\r\n,]+/g)
    .map((s) => s.trim())
    .filter(Boolean);
}
