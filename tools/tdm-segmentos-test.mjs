/**
 * Teste rápido para resgatar os valores do combo:
 * "Selecione o Segmento da Conta" (p_SegmentoContaCorretePF)
 *
 * Como funciona:
 * - Chama o endpoint do Portal TDM (TDOD) variableResolveDependents
 * - Extrai do response o item com name === "p_SegmentoContaCorretePF"
 * - Faz parse do preResolveValue (que vem como @aslist(...)) e imprime todos os itens
 *
 * Uso:
 *   node tools/tdm-segmentos-test.mjs
 *
 * Pré-requisito:
 * - Ter as variáveis de ambiente do gateway configuradas (mesmas do monólito/gateway).
 *   Este script tenta ler de:
 *     - frontend/gateway/.env
 *     - e também do process.env (se você já exportou no terminal)
 *
 * Observação:
 * - Em ambientes TDM geralmente há TLS com certificado interno.
 *   Este script usa rejectUnauthorized=false por padrão para não falhar em dev.
 */

import fs from "node:fs";
import path from "node:path";
import https from "node:https";

function readDotEnvFileIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);
    const out = {};
    for (const line of lines) {
      const l = line.trim();
      if (!l || l.startsWith("#")) continue;
      const idx = l.indexOf("=");
      if (idx === -1) continue;
      const key = l.slice(0, idx).trim();
      let val = l.slice(idx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
    return out;
  } catch {
    return {};
  }
}

function parseAsListExpression(s) {
  // Casos que a gente já viu no projeto:
  // "@aslist(@sqllist(... )@)@" (string com vários itens retornados pelo backend)
  // "@aslist(@list(A,B,C)@)@" (estático)
  //
  // Quando vem via variableResolveDependents, frequentemente o preResolveValue já é
  // uma string "expandida" com itens separados por vírgula OU um @list(...)
  // O parse abaixo tenta cobrir ambos.

  if (!s) return [];

  // Se for ~EMPTY~
  if (s === "~EMPTY~") return [];

  // Se vier @aslist(@list(... )@)@
  const listMatch = s.match(/@list\(([\s\S]*?)\)@/i);
  if (listMatch?.[1]) {
    return listMatch[1]
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  }

  // Se vier algo tipo @aslist(@sqllist(..., SELECT ... )@)@
  // nesse caso muitas vezes o backend já substitui por "A,B,C" no preResolveValue,
  // então tentamos extrair o conteúdo entre @aslist( ... )@ e splitar por vírgula,
  // mas sem quebrar o SQL original. Como o SQL contém vírgulas, isso não é confiável.
  //
  // Alternativa: quando o backend retorna a lista expandida ele costuma retornar
  // sem o SQL. Se ainda tiver "SELECT" dentro, não é uma lista expandida.
  if (/select\s+/i.test(s) || /@sqllist\(/i.test(s) || /@execsql\(/i.test(s)) {
    return [];
  }

  // Caso genérico: split por vírgula
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function httpsJson({ baseUrl, path, method, headers, body }) {
  return new Promise((resolve, reject) => {
    const u = new URL(path, baseUrl);
    const req = https.request(
      u,
      {
        method,
        headers,
        agent: new https.Agent({ rejectUnauthorized: false }),
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 400) {
            return reject(
              new Error(
                `HTTP ${res.statusCode} ${res.statusMessage}\n${data.slice(0, 2000)}`
              )
            );
          }
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(
              new Error(
                `Falha ao parsear JSON: ${e?.message}\nBody (primeiros 2000):\n${data.slice(
                  0,
                  2000
                )}`
              )
            );
          }
        });
      }
    );

    req.on("error", reject);

    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function main() {
  const envFromFile = readDotEnvFileIfExists(
    path.resolve("frontend/gateway/.env")
  );

  const TDM_BASE_URL =
    process.env.TDM_BASE_URL ||
    envFromFile.TDM_BASE_URL ||
    "https://10.198.2.185:8443";

  // No projeto costuma ser algo como "Bearer <token>" ou só o token;
  // aceitamos os dois: se não começar com Bearer, prefixamos.
  const rawAuth =
    process.env.TDM_AUTHORIZATION ||
    process.env.AUTHORIZATION ||
    process.env.TDM_BEARER_TOKEN ||
    envFromFile.TDM_AUTHORIZATION ||
    envFromFile.AUTHORIZATION ||
    envFromFile.TDM_BEARER_TOKEN ||
    "";

  const authorization = rawAuth
    ? rawAuth.toLowerCase().startsWith("bearer ")
      ? rawAuth
      : `Bearer ${rawAuth}`
    : "";

  if (!authorization) {
    console.error(
      [
        "Sem token de autorização.",
        "Defina uma destas vars:",
        "- TDM_AUTHORIZATION (recomendado) ou AUTHORIZATION",
        "Ou preencha no frontend/gateway/.env",
      ].join("\n")
    );
    process.exit(1);
  }

  const projectId = 2476;
  const versionId = 2477;
  const levelId = 3309;

  const changedVariable = "p_ambiente_gerar_conta";
  const changedVariableValue = "PDB204P - TU";

  // O Portal (código em frontend/src/tdod/tdodApi.js) transforma:
  // "PDB204P - TU" -> "PDB204P+-+-+TU" na querystring
  const changedVariableValueForQs = String(changedVariableValue)
    .trim()
    .replace(/\s+/g, "+-+");

  // Importante: variableResolveDependents espera o "estado" no formato:
  // [{ name, preResolveError, preResolveValue, value }]
  // (igual o Portal envia)
  // Para o TDM efetivamente resolver as dependências, o body precisa conter
  // TODAS (ou quase todas) as variáveis do level, como o Portal faz.
  // Então buscamos primeiro /variables e montamos o body completo.
  const variablesUrl = `/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variables`;

  const variables = await httpsJson({
    baseUrl: TDM_BASE_URL,
    path: variablesUrl,
    method: "GET",
    headers: {
      Authorization: authorization,
      Accept: "application/json",
    },
  });

  const variablesArr = Array.isArray(variables)
    ? variables
    : variables?.variables || variables?.content || [];

  function pickName(v) {
    return v?.name || v?.variableName || v?.key;
  }

  function pickDefaultValue(v) {
    return (
      v?.variableDefaultValue ??
      v?.defaultValue ??
      v?.value ??
      ""
    );
  }

  const seedValues = {
    Repeat_3309: "1",
    p_ambiente_gerar_conta: changedVariableValue,
    P_ambiente_vinc: "TU",
  };

  const variablesState = variablesArr
    .filter((v) => pickName(v))
    .map((v) => {
      const name = pickName(v);
      const def = pickDefaultValue(v);

      const value =
        seedValues[name] ??
        (typeof def === "string" && def !== "~EMPTY~" ? def : "");

      return {
        name,
        preResolveError: "",
        // O Portal preenche com listDefinition ou defaultValue.
        preResolveValue: v?.listDefinition || def || "",
        value: value === "~EMPTY~" ? "" : String(value),
      };
    });

  const endpointPath = `/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variableResolveDependents?changedVariable=${encodeURIComponent(
    changedVariable
  )}&changedVariableValue=${encodeURIComponent(changedVariableValueForQs)}`;

  const response = await httpsJson({
    baseUrl: TDM_BASE_URL,
    path: endpointPath,
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: variablesState,
  });

  // Debug (para entender o shape real do retorno)
  fs.mkdirSync("tmp", { recursive: true });
  fs.writeFileSync(
    "tmp/segmentos-tdm-raw-response.json",
    JSON.stringify(response, null, 2),
    "utf8"
  );

  const segmento = (response || []).find((x) => {
    const n = String(x?.name || "");
    return (
      n === "p_SegmentoContaCorretePF" ||
      n === "P_SEGMENTOCONTACORRETEPF" ||
      n === "P_SegmentoContaCorretePF"
    );
  });

  if (!segmento) {
    console.error(
      `Não achei "p_SegmentoContaCorretePF" no response. Campos retornados: ${(
        response || []
      )
        .map((x) => x?.name)
        .filter(Boolean)
        .join(", ")}`
    );
    process.exit(2);
  }

  const items = parseAsListExpression(segmento.preResolveValue);

  console.log("TDM_BASE_URL:", TDM_BASE_URL);
  console.log("Endpoint:", endpointPath);
  console.log(
    `\nname=${segmento.name}\nvalue(atual)=${segmento.value}\npreResolveError=${segmento.preResolveError}\n`
  );

  if (!items.length) {
    console.log(
      [
        "Não consegui extrair itens do preResolveValue (a string parece ser uma expressão SQL não expandida).",
        "preResolveValue bruto:",
        segmento.preResolveValue,
        "",
        "Duas opções:",
        "1) Usar o endpoint que o Portal usa para trazer a LOV já expandida (o projeto tem getCcpfDropdownOptions).",
        "2) Ajustar o parse para o formato exato que o TDM está devolvendo nesse ambiente.",
      ].join("\n")
    );
    process.exit(3);
  }

  console.log(`Itens (${items.length}):`);
  for (const it of items) console.log(it);

  // Salva também em arquivo para inspeção
  fs.mkdirSync("tmp", { recursive: true });
  fs.writeFileSync(
    "tmp/segmentos-tdm.json",
    JSON.stringify(
      {
        fetchedAt: new Date().toISOString(),
        baseUrl: TDM_BASE_URL,
        endpointPath,
        segmento,
        items,
      },
      null,
      2
    ),
    "utf8"
  );
  console.log("\nSalvo em tmp/segmentos-tdm.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(99);
});
