import dotenv from 'dotenv';
import https from 'https';
import axios from 'axios';

// Carrega os mesmos .env usados no gateway, sem impactar runtime do portal.
// (opção A: script isolado)
dotenv.config({ path: 'frontend/gateway/.env' });
dotenv.config(); // fallback para .env na raiz, se existir

const httpsAgent = new https.Agent({ rejectUnauthorized: false });

const TDM_BASE_URL =
  process.env.TDM_BASE_URL ||
  (process.env.TDM_HOST
    ? `https://${process.env.TDM_HOST}:${process.env.TDM_PORT || '8443'}`
    : '');
const TDM_USERNAME = process.env.TDM_USERNAME || '';
const TDM_PASSWORD = process.env.TDM_PASSWORD || '';
const TDM_BEARER_TOKEN = process.env.TDM_BEARER_TOKEN || '';

function required(name, value) {
  if (!value) throw new Error(`Missing env var: ${name}`);
  return value;
}

async function tdmLogin() {
  if (TDM_BEARER_TOKEN && String(TDM_BEARER_TOKEN).trim()) {
    return String(TDM_BEARER_TOKEN).trim();
  }

  required('TDM_USERNAME', TDM_USERNAME);
  required('TDM_PASSWORD', TDM_PASSWORD);

  const url = `${required('TDM_BASE_URL', TDM_BASE_URL)}/TestDataManager/user/login`;
  const resp = await axios.post(url, null, {
    httpsAgent,
    headers: { Accept: 'application/json' },
    auth: { username: TDM_USERNAME, password: TDM_PASSWORD },
    validateStatus: () => true,
  });

  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(
      `Login failed (status ${resp.status}): ${JSON.stringify(resp.data).slice(0, 500)}`
    );
  }
  const token = resp.data?.token;
  if (!token) throw new Error('Login OK but token missing.');
  return token;
}

async function tdmGet(url, token) {
  const resp = await axios.get(url, {
    httpsAgent,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    validateStatus: () => true,
  });
  return resp;
}

async function tdmPost(url, token, body = null, params = undefined) {
  const resp = await axios.post(url, body, {
    httpsAgent,
    params,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    validateStatus: () => true,
  });
  return resp;
}

function isDropdown(v) {
  // O TDOD costuma expor esse "tipo" em campos diferentes.
  // Vamos olhar vários atributos e também cair para heurística pelo listDefinition.
  const candidates = [
    v?.type,
    v?.variableType,
    v?.dataType,
    v?.controlType,
    v?.uiType,
    v?.uiControlType,
    v?.inputType,
    v?.fieldType,
    v?.displayType,
  ]
    .filter(Boolean)
    .map((x) => String(x).toUpperCase());

  const all = candidates.join(' ');

  // Heurística extra: listDefinition preenchido normalmente indica LOV/Dropdown/Radio.
  const hasListDefinition =
    v?.listDefinition !== undefined &&
    v?.listDefinition !== null &&
    String(v.listDefinition).trim() !== '';

  return /DDLB|DROPDOWN|COMBO|RADIO|RB\b|SELECT|LOV/.test(all) || hasListDefinition;
}

function pickName(v) {
  return v?.name || v?.variableName || v?.key;
}

function simplifyOptions(raw) {
  // Unknown shape; normalize common patterns to [{value,label}]
  if (!raw) return [];
  const arr =
    Array.isArray(raw) ? raw :
    Array.isArray(raw?.values) ? raw.values :
    Array.isArray(raw?.value) ? raw.value :
    Array.isArray(raw?.items) ? raw.items :
    Array.isArray(raw?.list) ? raw.list :
    Array.isArray(raw?.lov) ? raw.lov :
    Array.isArray(raw?.options) ? raw.options :
    [];

  return arr.map((x) => {
    if (typeof x === 'string') return { value: x, label: x };
    const value = x?.value ?? x?.key ?? x?.id ?? x?.code ?? x?.name ?? x?.displayValue ?? JSON.stringify(x);
    const label = x?.label ?? x?.name ?? x?.description ?? x?.displayName ?? String(value);
    return { value: String(value), label: String(label) };
  });
}

function extractAsListLiteral(listDefinition) {
  // Ex.: "@aslist(@list(PDB204P - TU,PCM2AB  - NOVO TI)@)@"
  const s = String(listDefinition || '');
  const m = s.match(/@aslist\(\s*@list\(([\s\S]*?)\)@\s*\)@/i);
  if (!m) return null;

  // Conteúdo pode ter vírgulas e espaços; no Portal TDM essa lista normalmente é simples.
  // Mantemos trimming e preservamos o texto como label=value.
  return m[1]
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((v) => ({ value: v, label: v }));
}

async function main() {
  const projectId = process.argv[2] || '2476';
  const versionId = process.argv[3] || '2477';
  const levelId = process.argv[4] || '3309';

  const baseUrl = required('TDM_BASE_URL', TDM_BASE_URL);
  const token = await tdmLogin();

  const variablesUrl = `${baseUrl}/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variables`;
  const varsResp = await tdmGet(variablesUrl, token);

  if (varsResp.status < 200 || varsResp.status >= 300) {
    throw new Error(
      `TDOD variables failed (status ${varsResp.status}): ${JSON.stringify(varsResp.data).slice(0, 800)}`
    );
  }

  const variables = Array.isArray(varsResp.data)
    ? varsResp.data
    : varsResp.data?.variables || varsResp.data?.content || [];

  const dropdownVars = variables.filter(isDropdown);

  const report = {
    input: { projectId, versionId, levelId },
    found: {
      totalVariables: variables.length,
      dropdownVariables: dropdownVars.length,
    },
    // Para investigarmos rapidamente o shape vindo do TDOD
    variablesSample: variables.slice(0, 5),
    dropdowns: dropdownVars.map((v) => ({
      name: pickName(v),
      type: v?.type ?? v?.variableType ?? null,
      dataType: v?.dataType ?? v?.controlType ?? null,
      controlType: v?.controlType ?? null,
      uiType: v?.uiType ?? null,
      listDefinition: v?.listDefinition ?? null,
      defaultValue: v?.defaultValue ?? null,
    })),
    options: {},
    probes: {},
    notes: [
      'This tool probes TDOD variables and tries to identify dropdown-like variables.',
      'Options are resolved by: (a) parsing @aslist(@list(...))@ locally, (b) calling TDOD variablesMultipleVerification for sql/exec-based LOVs.',
    ],
  };

  // 1) Resolver localmente listas literais (@aslist(@list(...))@)
  for (const v of dropdownVars) {
    const varName = pickName(v);
    if (!varName) continue;

    const listDef = v?.listDefinition || '';
    const literal = extractAsListLiteral(listDef);
    if (literal) {
      report.options[varName] = {
        source: 'parsed:@aslist(@list(...))@',
        options: literal,
      };
    }
  }

  // 2) Resolver LOVs dependentes via TDOD variableResolveDependents (igual ao Portal TDM)
  // Exemplo capturado no DevTools:
  // POST .../variableResolveDependents?changedVariable=p_ambiente_gerar_conta&changedVariableValue=PDB204P+-+TU
  // Body: array de objetos {name, preResolveError, preResolveValue, value}
  //
  // Observação: o retorno do resolve geralmente vem em `preResolveValue` com lista separada por vírgulas,
  // e o valor selecionado no campo `value`.
  const dropdownNames = dropdownVars
    .map((v) => pickName(v))
    .filter(Boolean);

  function buildResolveBody(seedValues = {}) {
    // Monta body com o formato do Portal: [{name, preResolveError, preResolveValue, value}]
    // Usamos `preResolveValue` do TDOD como "pré-resolução" e colocamos `value` com o valor atual.
    return variables
      .filter((v) => pickName(v))
      .map((v) => {
        const name = pickName(v);
        const defaultValue =
          v?.variableDefaultValue ??
          v?.defaultValue ??
          '';

        const value =
          seedValues[name] ??
          (typeof defaultValue === 'string' && defaultValue !== '~EMPTY~' && defaultValue !== '~EMPTY~'
            ? defaultValue
            : '');

        return {
          name,
          preResolveError: '',
          preResolveValue: v?.listDefinition || defaultValue || '',
          value: value === '~EMPTY~' ? '' : String(value),
        };
      });
  }

  function parseCommaLov(s) {
    return String(s || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((v) => ({ value: v, label: v }));
  }

  // Fazemos um resolve inicial variando a variável "p_ambiente_gerar_conta"
  // porque ela impacta p_SegmentoContaCorretePF.
  const baseSeed = {
    // O Portal envia esse campo no body; sem ele algumas listDefinitions falham.
    Repeat_3309: '1',
    p_ambiente_gerar_conta:
      report.options.p_ambiente_gerar_conta?.options?.[0]?.value || 'PDB204P - TU',
    P_ambiente_vinc: report.options.P_ambiente_vinc?.options?.[0]?.value || 'TU',
  };

  const resolveUrl = `${baseUrl}/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variableResolveDependents`;

  // 2.1 Resolve dependents para p_ambiente_gerar_conta
  // O Portal usa o formato "PDB204P+-+TU" (espaços viram "+-+").
  {
    const changedVariable = 'p_ambiente_gerar_conta';
    const changedVariableValue = String(baseSeed.p_ambiente_gerar_conta).trim().replace(/\s+/g, '+-+');
    const resp = await tdmPost(
      `${resolveUrl}?changedVariable=${changedVariable}&changedVariableValue=${changedVariableValue}`,
      token,
      buildResolveBody(baseSeed)
    );

    report.probes.resolveDependents_p_ambiente_gerar_conta = {
      status: resp.status,
      sample: resp.status >= 200 && resp.status < 300 ? (Array.isArray(resp.data) ? resp.data.slice(0, 3) : resp.data) : resp.data,
    };

    if (resp.status >= 200 && resp.status < 300 && Array.isArray(resp.data)) {
      for (const it of resp.data) {
        const name = it?.name;
        if (!name) continue;

        // O Portal coloca a LOV resolvida em preResolveValue (string grande separada por vírgula)
        // quando a variável é DDLB/RB.
        if (!report.options[name] && it?.preResolveValue && String(it.preResolveValue).includes(',')) {
          const opts = parseCommaLov(it.preResolveValue);
          if (opts.length > 0) {
            report.options[name] = {
              source: `tdod:variableResolveDependents (changed=${changedVariable})`,
              options: opts,
            };
          }
        }

        // Segmento PF: o retorno costuma vir com name em uppercase (P_SEGMENTOCONTACORRETEPF)
        if (/SEGMENTOCONTACORRETEPF/i.test(name)) {
          report.probes.segmentoPF = {
            name,
            preResolveError: it?.preResolveError || '',
            preResolveValue: it?.preResolveValue || '',
            value: it?.value || '',
          };

          // Se vier como string separada por vírgula, convertemos para options.
          if (
            !report.options.p_SegmentoContaCorretePF &&
            typeof it?.preResolveValue === 'string' &&
            it.preResolveValue.includes(',')
          ) {
            const opts = parseCommaLov(it.preResolveValue);
            if (opts.length > 0) {
              report.options.p_SegmentoContaCorretePF = {
                source: `tdod:variableResolveDependents (changed=${changedVariable})`,
                options: opts,
              };
            }
          }
        }
      }
    }
  }

  // 2.2 Resolve dependents para P_ambiente_vinc (impacta P_SERVICO / P_PRODUTO)
  {
    const changedVariable = 'P_ambiente_vinc';
    const changedVariableValue = encodeURIComponent(String(baseSeed.P_ambiente_vinc).replace(/\s/g, '+'));
    const resp = await tdmPost(
      `${resolveUrl}?changedVariable=${changedVariable}&changedVariableValue=${changedVariableValue}`,
      token,
      buildResolveBody(baseSeed)
    );

    report.probes.resolveDependents_P_ambiente_vinc = {
      status: resp.status,
      sample: resp.status >= 200 && resp.status < 300 ? (Array.isArray(resp.data) ? resp.data.slice(0, 3) : resp.data) : resp.data,
    };

    if (resp.status >= 200 && resp.status < 300 && Array.isArray(resp.data)) {
      for (const it of resp.data) {
        const name = it?.name;
        if (!name) continue;

        if (!report.options[name] && it?.preResolveValue && String(it.preResolveValue).includes(',')) {
          const opts = parseCommaLov(it.preResolveValue);
          if (opts.length > 0) {
            report.options[name] = {
              source: `tdod:variableResolveDependents (changed=${changedVariable})`,
              options: opts,
            };
          }
        }
      }
    }
  }

  // Output
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error('[tdm-tdod-probe] ERROR:', err?.message || err);
  process.exitCode = 1;
});
