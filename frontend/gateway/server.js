import express from "express";
import cors from "cors";
import axios from "axios";
import dotenv from "dotenv";
import https from "https";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { execFile } from "child_process";
import { promisify } from "util";

dotenv.config();

console.log("[gateway-env] cwd=", process.cwd());
console.log("[gateway-env] TDM_BASE_URL=", process.env.TDM_BASE_URL);
console.log("[gateway-env] TDM_USERNAME=", process.env.TDM_USERNAME);

const app = express();
app.use(cors());

// Aceitar JSON grande e também casos onde o body vem cru (curl/clients sem header esperado).
app.use(express.json({ limit: "10mb", type: ["application/json", "application/*+json"] }));
app.use(express.text({ limit: "10mb", type: ["text/plain", "application/json", "application/*+json"] }));

// ⚠️ Em ambiente corporativo com certificado interno
// pode ser necessário ignorar SSL self-signed (apenas para teste)
const httpsAgent = new https.Agent({
  rejectUnauthorized: false,
});

const TDM_BASE_URL = process.env.TDM_BASE_URL;
const TDM_USERNAME = process.env.TDM_USERNAME;
const TDM_PASSWORD = process.env.TDM_PASSWORD;
const TDM_BEARER_TOKEN = process.env.TDM_BEARER_TOKEN || "";

const TDM_PORTAL_ORIGIN = process.env.TDM_ORIGIN || TDM_BASE_URL;
const TDM_PORTAL_REFERER = process.env.TDM_REFERER || `${TDM_PORTAL_ORIGIN}/`;

const CURRENT_FILE = fileURLToPath(import.meta.url);
const GATEWAY_DIR = path.dirname(CURRENT_FILE);
const PROJECT_ROOT_DIR = path.resolve(GATEWAY_DIR, "..", "..");
const ROOT_LOGS_DIR = path.join(PROJECT_ROOT_DIR, "logs");
const ROOT_JOB_DIR = path.join(PROJECT_ROOT_DIR, "job");
const ROOT_MA_LOGS_DIR = path.join(ROOT_LOGS_DIR, "habilitar-conta-ma");
const ROOT_DEBITO_AUTOMATICO_LOGS_DIR = path.join(ROOT_LOGS_DIR, "debito-automatico");
const execFileAsync = promisify(execFile);

let cachedBearerToken = null;
let cachedBearerTokenAtMs = 0;

// TTL defensivo: 10 minutos.
const TOKEN_TTL_MS = 10 * 60 * 1000;

async function tdmLogin({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedBearerToken && (now - cachedBearerTokenAtMs) < TOKEN_TTL_MS) {
    return cachedBearerToken;
  }

  if (!force && TDM_BEARER_TOKEN && String(TDM_BEARER_TOKEN).trim()) {
    cachedBearerToken = String(TDM_BEARER_TOKEN).trim();
    cachedBearerTokenAtMs = now;
    return cachedBearerToken;
  }

  const url = `${TDM_BASE_URL}/TestDataManager/user/login`;
  const response = await axios.post(url, null, {
    httpsAgent,
    headers: { Accept: "application/json" },
    auth: {
      username: TDM_USERNAME,
      password: TDM_PASSWORD,
    },
    validateStatus: () => true,
  });

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      `Falha no login do TDM (status ${response.status}): ${JSON.stringify(response.data).slice(0, 300)}`
    );
  }

  const token = response.data?.token;
  if (!token) throw new Error("Login do TDM não retornou token.");

  cachedBearerToken = token;
  cachedBearerTokenAtMs = now;
  return token;
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function isMaPayload(payload) {
  const publishJob = payload?.jobPubParams?.publishJobs?.[0];
  const levelId = Number(publishJob?.levelID);
  const nodeName = String(publishJob?.vtfnodeName || publishJob?.vtfnodeDesc || "").toLowerCase();
  const rootJobTitle = String(payload?.jobPubParams?.jobTitle || "").toLowerCase();

  return (
    levelId === 4588 ||
    levelId === 4593 ||
    nodeName.includes("habilitar conta ma") ||
    rootJobTitle.includes("habilitar conta ma")
  );
}

function saveMaPayloadLogs(payload, response = null) {
  if (!isMaPayload(payload)) return null;

  ensureDir(ROOT_MA_LOGS_DIR);

  const publishJob = payload?.jobPubParams?.publishJobs?.[0] || {};
  const responseJobId =
    response?.data?.jobId ||
    response?.data?.id ||
    response?.data?.data?.jobId ||
    response?.data?.data?.id;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const flowName = String(publishJob?.vtfnodeName || publishJob?.vtfnodeDesc || "habilitar-conta-ma")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "habilitar-conta-ma";

  const lastPayloadFile = path.join(ROOT_MA_LOGS_DIR, "requests-raw-last.json");
  fs.writeFileSync(lastPayloadFile, JSON.stringify(payload, null, 2), "utf8");

  const historyPayloadName = responseJobId
    ? `requests-raw-job-${responseJobId}.json`
    : `requests-raw-${flowName}-${stamp}.json`;
  const historyPayloadFile = path.join(ROOT_MA_LOGS_DIR, historyPayloadName);
  fs.writeFileSync(historyPayloadFile, JSON.stringify(payload, null, 2), "utf8");

  let lastResponseRelative = null;
  let historyResponseRelative = null;

  if (response) {
    const lastResponseFile = path.join(ROOT_MA_LOGS_DIR, "requests-raw-last.response.json");
    fs.writeFileSync(
      lastResponseFile,
      JSON.stringify(
        {
          status: response.status,
          headers: response.headers,
          data: response.data,
        },
        null,
        2
      ),
      "utf8"
    );
    lastResponseRelative = "logs/habilitar-conta-ma/requests-raw-last.response.json";

    const historyResponseName = responseJobId
      ? `requests-raw-job-${responseJobId}.response.json`
      : `requests-raw-${flowName}-${stamp}.response.json`;
    const historyResponseFile = path.join(ROOT_MA_LOGS_DIR, historyResponseName);
    fs.writeFileSync(
      historyResponseFile,
      JSON.stringify(
        {
          status: response.status,
          headers: response.headers,
          data: response.data,
        },
        null,
        2
      ),
      "utf8"
    );
    historyResponseRelative = `logs/habilitar-conta-ma/${historyResponseName}`;
  }

  return {
    savedPayloadFile: "logs/habilitar-conta-ma/requests-raw-last.json",
    savedHistoryFile: `logs/habilitar-conta-ma/${historyPayloadName}`,
    savedResponseFile: lastResponseRelative,
    savedHistoryResponseFile: historyResponseRelative,
  };
}

async function tdmRequest(config, { retryAuth = true } = {}) {
  let token = await tdmLogin();

  const doRequest = async (bearer) =>
    axios({
      httpsAgent,
      validateStatus: () => true,
      ...config,
      headers: {
        Accept: "application/json",
        ...(config.headers || {}),
        Authorization: `Bearer ${bearer}`,
      },
    });

  let response = await doRequest(token);

  if (retryAuth && (response.status === 401 || response.status === 403)) {
    token = await tdmLogin({ force: true });
    response = await doRequest(token);
  }

  const refreshToken = response.headers?.refreshtoken || response.headers?.refreshToken;
  if (refreshToken) {
    cachedBearerToken = refreshToken;
    cachedBearerTokenAtMs = Date.now();
  }

  return response;
}

async function tdmGetJson(url, token) {
  const bearer = token || (await tdmLogin());
  return axios.get(url, {
    httpsAgent,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${bearer}`,
    },
    validateStatus: () => true,
  });
}

function normalizeJobStatus(status) {
  return String(status || "").trim().toLowerCase();
}

function isCompletedStatus(status) {
  return normalizeJobStatus(status) === "completed";
}

function getChildJobs(jobData) {
  return Array.isArray(jobData?.jobs) ? jobData.jobs : [];
}

function pickDownloadableChildJob(jobData) {
  const children = getChildJobs(jobData);
  return (
    children.find(
      (child) =>
        String(child?.type || "").toUpperCase() === "PUBLISH" &&
        isCompletedStatus(child?.status) &&
        child?.artifactLocation
    ) ||
    children.find(
      (child) =>
        String(child?.type || "").toUpperCase() === "PUBLISH" &&
        isCompletedStatus(child?.status)
    ) ||
    children.find((child) => isCompletedStatus(child?.status) && child?.artifactLocation) ||
    children.find((child) => isCompletedStatus(child?.status)) ||
    children.find((child) => normalizeJobStatus(child?.status) !== "failed") ||
    null
  );
}

function normalizeArtifactBuffer(data) {
  if (Buffer.isBuffer(data)) return data;

  if (data instanceof ArrayBuffer) {
    return Buffer.from(data);
  }

  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }

  if (typeof data === "string") {
    const trimmed = data.trim();
    if (/^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length % 2 === 0) {
      return Buffer.from(trimmed, "hex");
    }
    return Buffer.from(trimmed, "utf8");
  }

  if (data && typeof data === "object" && typeof data.data === "string") {
    const nested = String(data.data).trim();
    if (/^[0-9a-fA-F]+$/.test(nested) && nested.length % 2 === 0) {
      return Buffer.from(nested, "hex");
    }
  }

  return Buffer.from(JSON.stringify(data), "utf8");
}

async function fetchJobDetails(jobId) {
  const url = `${TDM_BASE_URL}/TDMJobService/api/ca/v1/jobs/${jobId}`;
  const response = await tdmRequest({
    method: "GET",
    url,
  });

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      `TDM retornou erro ao consultar job ${jobId} (status ${response.status})`
    );
  }

  return response.data;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function extractContaInfoFromArtifactZip(jobZipPath) {
  const pythonScript = `
import json
import re
import sys
import zipfile


# Busca o arquivo do log
zip_path = sys.argv[1]
target_name = 'Action_38_1_Workflow.log'
response_line = None

with zipfile.ZipFile(zip_path, 'r') as zf:
    names = zf.namelist()
    target = next((name for name in names if name.endswith(target_name)), None)
    if not target:
        print(json.dumps({
            "found": False,
            "reason": f"Arquivo {target_name} não encontrado dentro do ZIP.",
            "zipEntries": names[:200]
        }))
        sys.exit(0)

    raw = zf.read(target).decode('utf-8', errors='ignore')
    for line in raw.splitlines():
        if 'response.Content:' in line and 'Agencia' in line and 'Nova Conta' in line:
            response_line = line.strip()

if not response_line:
    print(json.dumps({
        "found": False,
        "reason": "Nenhuma linha com Agencia e Nova Conta foi encontrada no log.",
        "targetFile": target
    }))
    sys.exit(0)

agencia_match = re.search(r'\"Agencia\":\"(\\d+)\"', response_line)
conta_match = re.search(r'\"Nova Conta\":\"(\\d+)\"', response_line)

print(json.dumps({
    "found": bool(agencia_match and conta_match),
    "targetFile": target,
    "line": response_line,
    "agencia": agencia_match.group(1) if agencia_match else None,
    "conta": conta_match.group(1) if conta_match else None
}))
`;

  const { stdout, stderr } = await execFileAsync("python", ["-c", pythonScript, jobZipPath], {
    cwd: PROJECT_ROOT_DIR,
    windowsHide: true,
    maxBuffer: 1024 * 1024 * 10,
  });

  const rawOutput = String(stdout || "").trim();
  if (!rawOutput) {
    return {
      found: false,
      reason: "Extractor não retornou saída.",
      stderr: String(stderr || "").trim() || null,
      zipPath: jobZipPath,
    };
  }

  const parsed = JSON.parse(rawOutput);
  return {
    ...parsed,
    zipPath: path.relative(PROJECT_ROOT_DIR, jobZipPath).replaceAll("\\\\", "/"),
    stderr: String(stderr || "").trim() || null,
  };
}

async function waitForJobAndResolveChild(jobId, { maxAttempts = 24, delayMs = 5000 } = {}) {
  let lastJobData = null;
  let resolvedChildJob = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const parentJobData = await fetchJobDetails(jobId);
    lastJobData = parentJobData;
    resolvedChildJob = pickDownloadableChildJob(parentJobData);

    if (isCompletedStatus(parentJobData?.status)) {
      if (!resolvedChildJob || isCompletedStatus(resolvedChildJob?.status)) {
        return {
          parentJobData,
          childJob: resolvedChildJob,
          attempts: attempt,
        };
      }
    }

    if (["failed", "cancelled", "canceled"].includes(normalizeJobStatus(parentJobData?.status))) {
      const failedChild = getChildJobs(parentJobData).find((child) =>
        ["failed", "cancelled", "canceled"].includes(normalizeJobStatus(child?.status))
      );
      const failureReason =
        failedChild?.statusMessage ||
        failedChild?.runningStatus ||
        parentJobData?.statusMessage ||
        parentJobData?.runningStatus ||
        "";

      throw new Error(
        `O job pai ${jobId} terminou com status ${parentJobData?.status}.${failureReason ? ` Motivo: ${failureReason}` : ""}`
      );
    }

    if (
      resolvedChildJob &&
      ["failed", "cancelled", "canceled"].includes(normalizeJobStatus(resolvedChildJob?.status))
    ) {
      const failureReason =
        resolvedChildJob?.statusMessage ||
        resolvedChildJob?.runningStatus ||
        "";

      throw new Error(
        `O job filho ${resolvedChildJob?.jobId} terminou com status ${resolvedChildJob?.status}.${failureReason ? ` Motivo: ${failureReason}` : ""}`
      );
    }

    if (attempt < maxAttempts) {
      await sleep(delayMs);
    }
  }

  throw new Error(
    `Timeout aguardando o job ${jobId} e seu filho concluírem. Último status pai: ${lastJobData?.status || "desconhecido"}.`
  );
}

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "Gateway TDM ativo" });
});

// Debug: obter nodes usando Bearer token (para mapear levelID/vtfnodeID/configurationId)
app.get("/api/debug/nodes", async (req, res) => {
  try {
    const { projectId, versionId } = req.query;
    if (!projectId || !versionId) {
      return res.status(400).json({ message: "Informe projectId e versionId" });
    }

    let token = await tdmLogin();

    const url = `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/projects/${projectId}/versions/${versionId}/nodes`;
    console.log("[debug/nodes] GET", url);

    const response = await axios.post(
      url,
      null,
      {
        httpsAgent,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        validateStatus: () => true,
      }
    );

    if (response.status < 200 || response.status >= 300) {
      console.error("[debug/nodes] status:", response.status);
      console.error("[debug/nodes] headers:", response.headers);
      console.error("[debug/nodes] data:", response.data);
      return res.status(502).json({
        message: "TDM retornou erro ao buscar nodes",
        status: response.status,
        data: response.data,
      });
    }

    res.json(response.data);
  } catch (error) {
    console.error("Erro ao buscar nodes (debug):", error?.response?.data || error.message);
    res.status(500).json({
      message: "Erro ao buscar nodes (debug)",
      details: error?.response?.data || error.message,
    });
  }
});

/**
 * Debug: validar qual usuário está associado ao Bearer token atual.
 * Isso garante que GeneratorService e /requests estão executando com o usuário esperado (ex.: m605128).
 */
app.get("/api/debug/whoami", async (req, res) => {
  try {
    let token = await tdmLogin();
    const url = `${TDM_BASE_URL}/TestDataManager/api/ca/v1/user/actions/getUserInfo?userName=m605128`;
    console.log("[debug/whoami] GET", url);

    const response = await axios.get(url, {
      httpsAgent,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      validateStatus: () => true,
    });

    return res.status(response.status).json({
      calledUrl: url,
      status: response.status,
      data: response.data,
    });
  } catch (error) {
    console.error("[debug/whoami] error:", error?.response?.data || error.message);
    res.status(500).json({
      message: "Erro ao validar usuário do token (whoami)",
      details: error?.response?.data || error.message,
    });
  }
});


// Debug: obter publish configurations do GeneratorService (para validar configurationId)
app.get("/api/debug/publish-configs", async (req, res) => {
  try {
    const { levelID, projectId, versionId } = req.query;
    if (!levelID || !projectId || !versionId) {
      return res.status(400).json({
        message: "Informe levelID, projectId e versionId",
      });
    }

    const url = `${TDM_BASE_URL}/TDMGeneratorService/api/ca/v1/generators/${levelID}/publishConfigurations?projectId=${projectId}&versionId=${versionId}`;
    console.log("[debug/publish-configs] GET", url);

    const response = await tdmRequest({
      method: "GET",
      url,
    });

    if (response.status < 200 || response.status >= 300) {
      console.error("[debug/publish-configs] status:", response.status);
      console.error("[debug/publish-configs] data:", response.data);
      return res.status(502).json({
        message: "TDM retornou erro ao buscar publish configurations",
        status: response.status,
        data: response.data,
      });
    }

    res.json(response.data);
  } catch (error) {
    console.error(
      "Erro ao buscar publish configs (debug):",
      error?.response?.data || error.message
    );
    res.status(500).json({
      message: "Erro ao buscar publish configs (debug)",
      details: error?.response?.data || error.message,
    });
  }
});

app.get("/api/tdod/projects/:projectId/versions/:versionId/levels/:levelId/publishConfigurations", async (req, res) => {
  try {
    const { projectId, versionId, levelId } = req.params;
    const url = `${TDM_BASE_URL}/TDMGeneratorService/api/ca/v1/generators/${levelId}/publishConfigurations?projectId=${projectId}&versionId=${versionId}`;
    console.log("[tdod/publish-configurations] GET", url);

    const response = await tdmRequest({
      method: "GET",
      url,
    });

    if (response.status < 200 || response.status >= 300) {
      return res.status(502).json({
        message: "TDM retornou erro ao buscar publish configurations",
        status: response.status,
        data: response.data,
      });
    }

    return res.json(response.data);
  } catch (error) {
    console.error(
      "[tdod/publish-configurations] error:",
      error?.response?.data || error.message
    );
    return res.status(500).json({
      message: "Erro ao buscar publish configurations",
      details: error?.response?.data || error.message,
    });
  }
});

app.get("/api/tdod/projects/:projectId/versions/:versionId/levels/:levelId/publishConfigurations/:configurationId/params", async (req, res) => {
  try {
    const { projectId, versionId, levelId, configurationId } = req.params;
    const url = `${TDM_BASE_URL}/TDMGeneratorService/api/ca/v1/generators/${levelId}/publishConfigurations/${configurationId}/params?projectId=${projectId}&versionId=${versionId}`;
    console.log("[tdod/publish-configuration-params] GET", url);

    const response = await tdmRequest({
      method: "GET",
      url,
    });

    if (response.status < 200 || response.status >= 300) {
      return res.status(502).json({
        message: "TDM retornou erro ao buscar parâmetros da publish configuration",
        status: response.status,
        data: response.data,
      });
    }

    return res.json(response.data);
  } catch (error) {
    console.error(
      "[tdod/publish-configuration-params] error:",
      error?.response?.data || error.message
    );
    return res.status(500).json({
      message: "Erro ao buscar parâmetros da publish configuration",
      details: error?.response?.data || error.message,
    });
  }
});


/**
 * ===============================
 * TDOD (metadata de variáveis / LOV resolve / verification)
 * ===============================
 *
 * Esses endpoints são proxies do Portal TDM:
 * - GET  /TestDataManager/api/ca/v1/tdod/projects/:projectId/versions/:versionId/levels/:levelId/variables
 * - POST /TestDataManager/api/ca/v1/tdod/projects/:projectId/versions/:versionId/levels/:levelId/variableResolveDependents
 * - POST /TestDataManager/api/ca/v1/tdod/projects/:projectId/versions/:versionId/levels/:levelId/variablesMultipleVerification
 *
 * Eles permitem que o nosso portal local busque os valores reais dos dropdowns (DDLB/RB),
 * sem precisar interpretar @sqllist/@execsql do listDefinition no frontend.
 */
app.get(
  "/api/tdod/projects/:projectId/versions/:versionId/levels/:levelId/variables",
  async (req, res) => {
    try {
      const { projectId, versionId, levelId } = req.params;

      const url = `${TDM_BASE_URL}/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variables`;
      console.log("[tdod/variables] GET", url);

      const response = await tdmRequest({
        method: "GET",
        url,
        headers: {
          Accept: "application/json",
        },
      });

      return res.status(response.status).json(response.data);
    } catch (error) {
      console.error("[tdod/variables] error:", error?.response?.data || error.message);
      return res.status(500).json({
        message: "Erro ao buscar variables (TDOD)",
        details: error?.response?.data || error.message,
      });
    }
  }
);

app.post(
  "/api/tdod/projects/:projectId/versions/:versionId/levels/:levelId/variableResolveDependents",
  async (req, res) => {
    try {
      const { projectId, versionId, levelId } = req.params;
      const { changedVariable, changedVariableValue } = req.query;

      if (!changedVariable) {
        return res.status(400).json({ message: "Query param 'changedVariable' é obrigatório." });
      }

      const qs = new URLSearchParams();
      qs.set("changedVariable", String(changedVariable));
      if (changedVariableValue !== undefined && changedVariableValue !== null) {
        qs.set("changedVariableValue", String(changedVariableValue));
      }

      const url = `${TDM_BASE_URL}/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variableResolveDependents?${qs.toString()}`;
      console.log("[tdod/resolve-dependents] POST", url);

      const response = await tdmRequest({
        method: "POST",
        url,
        data: req.body,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      });

      return res.status(response.status).json(response.data);
    } catch (error) {
      console.error(
        "[tdod/resolve-dependents] error:",
        error?.response?.data || error.message
      );
      return res.status(500).json({
        message: "Erro ao resolver variáveis dependentes (TDOD)",
        details: error?.response?.data || error.message,
      });
    }
  }
);

app.post(
  "/api/tdod/projects/:projectId/versions/:versionId/levels/:levelId/variablesMultipleVerification",
  async (req, res) => {
    try {
      const { projectId, versionId, levelId } = req.params;

      const url = `${TDM_BASE_URL}/TestDataManager/api/ca/v1/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/variablesMultipleVerification`;
      console.log("[tdod/variables-multi-verification] POST", url);

      const response = await tdmRequest({
        method: "POST",
        url,
        data: req.body,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      });

      return res.status(response.status).json(response.data);
    } catch (error) {
      console.error(
        "[tdod/variables-multi-verification] error:",
        error?.response?.data || error.message
      );
      return res.status(500).json({
        message: "Erro ao executar variablesMultipleVerification (TDOD)",
        details: error?.response?.data || error.message,
      });
    }
  }
);

// ===============================
// LISTAR PROJETOS
// ===============================
app.get("/api/tdm/projects", async (req, res) => {
  try {
    const response = await axios.get(
      `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/projects`,
      {
        httpsAgent,
        auth: {
          username: TDM_USERNAME,
          password: TDM_PASSWORD,
        },
      }
    );

    res.json(response.data);
  } catch (error) {
    console.error("Erro ao listar projetos:", error?.response?.data || error.message);
    res.status(500).json({
      message: "Erro ao listar projetos",
      details: error?.response?.data || error.message,
    });
  }
});

// ===============================
// LISTAR VERSÕES DO PROJETO
// ===============================
app.get("/api/tdm/projects/:projectId/versions", async (req, res) => {
  try {
    const { projectId } = req.params;

    const response = await axios.get(
      `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/projects/${projectId}/versions`,
      {
        httpsAgent,
        auth: {
          username: TDM_USERNAME,
          password: TDM_PASSWORD,
        },
      }
    );

    res.json(response.data);
  } catch (error) {
    console.error("Erro ao listar versões:", error?.response?.data || error.message);
    res.status(500).json({
      message: "Erro ao listar versões",
      details: error?.response?.data || error.message,
    });
  }
});

// ===============================
// LISTAR CATALOGS DA VERSÃO
// ===============================
app.get("/api/tdm/projects/:projectId/versions/:versionId/catalogs", async (req, res) => {
  try {
    const { projectId, versionId } = req.params;

    const response = await axios.get(
      `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/projects/${projectId}/versions/${versionId}/nodes`,
      {
        httpsAgent,
        auth: {
          username: TDM_USERNAME,
          password: TDM_PASSWORD,
        },
      }
    );

    res.json(response.data);
  } catch (error) {
    console.error("Erro ao listar catalogs:", error?.response?.data || error.message);
    res.status(500).json({
      message: "Erro ao listar catalogs",
      details: error?.response?.data || error.message,
    });
  }
});

/**
 * Debug: executa o /requests do TDM com payload RAW (enviado 1:1 pelo portal).
 * Uso: o frontend chama `POST http://localhost:3002/api/debug/requests-raw`
 * body: JSON completo do /TDMDataFlowService/api/ca/v1/requests
 */
app.post("/api/debug/requests-raw", async (req, res) => {
  try {
    console.log("[debug/requests-raw] headers:", {
      "content-type": req.get("content-type"),
      "content-length": req.get("content-length"),
      "transfer-encoding": req.get("transfer-encoding"),
    });
    console.log("[debug/requests-raw] typeof req.body:", typeof req.body);
    console.log(
      "[debug/requests-raw] req.body preview:",
      typeof req.body === "string"
        ? req.body.slice(0, 200)
        : JSON.stringify(req.body).slice(0, 200)
    );

    let token = await tdmLogin();

    // Em alguns ambientes, o /requests exige headers de navegação (Origin/Referer)
    // para evitar 403. Como este gateway é um proxy, aplicamos defaults seguros.
    const origin = TDM_PORTAL_ORIGIN;
    const referer = TDM_PORTAL_REFERER;

    // Ajuste defensivo: mesmo no modo RAW, preencher profiles/targets caso venham vazios.
    // Isso evita diferença de execução entre o request capturado do Portal TDM e o que chega aqui.
    let payload = req.body;

    // Se o body veio como string (por ex. quando express.text pegou), parseia como JSON.
    if (typeof payload === "string") {
      const trimmed = payload.trim();
      if (trimmed) {
        try {
          payload = JSON.parse(trimmed);
        } catch (e) {
          console.warn("[debug/requests-raw] body string não é JSON válido:", e?.message || e);
        }
      }
    }

    // Se o debug for chamado sem body (ou body vazio), carregue o último payload salvo.
    // Isso é útil para reproduzir rapidamente o erro via curl, e evitar enviar "{}" ao TDM.
    if (!payload || (typeof payload === "object" && Object.keys(payload).length === 0)) {
      try {
        const { default: fs } = await import("fs");
        const { default: path } = await import("path");
        const lastFileAbs = path.join(process.cwd(), "logs", "requests-raw-last.json");
        if (fs.existsSync(lastFileAbs)) {
          const txt = fs.readFileSync(lastFileAbs, "utf8");
          payload = JSON.parse(txt);
          console.log("[debug/requests-raw] body vazio; usando logs/requests-raw-last.json");
        }
      } catch (e) {
        console.warn("[debug/requests-raw] body vazio e falhou ao carregar last payload:", e?.message || e);
      }
    }

    try {
      const pubJob0 = payload?.jobPubParams?.publishJobs?.[0];
      if (pubJob0) {
        const defaultConn =
          payload?.jobPubParams?.globalSourceConnection ||
          payload?.jobPubParams?.globalTargetConnection ||
          "DB204P";

        if (!pubJob0.dataSourceProfile) pubJob0.dataSourceProfile = defaultConn;
        if (!pubJob0.dataTargetProfile) pubJob0.dataTargetProfile = defaultConn;

        if (!payload.jobPubParams.globalTargetConnection) {
          payload.jobPubParams.globalTargetConnection = defaultConn;
        }
      }
    } catch (_) {
      // no-op
    }

    // Salvar payload recebido para auditoria/debug (para validar parâmetros enviados pelo portal)
    // Arquivo fica em logs/requests-raw-last.json (quando rodando via monólito)
    const { default: fs } = await import("fs");
    const { default: path } = await import("path");
    const logsDir = path.join(process.cwd(), "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    const lastFileAbs = path.join(logsDir, "requests-raw-last.json");
    fs.writeFileSync(lastFileAbs, JSON.stringify(payload, null, 2), "utf8");

    const url = `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/requests`;
    console.log("[debug/requests-raw] POST", url);
    console.log("[debug/requests-raw] payload:", JSON.stringify(payload).slice(0, 4000));

    const doPost = async (bearer) =>
      axios.post(url, payload, {
        httpsAgent,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${bearer}`,
          Origin: origin,
          Referer: referer,
          // Alguns ambientes aplicam regra anti-CSRF/anti-bot e exigem header de navegação.
          "X-Requested-With": req.get("x-requested-with") || "portal-tdm",
          "User-Agent": req.get("user-agent") || "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        },
        validateStatus: () => true,
      });

    let response = await doPost(token);

    // Se o TDM invalidar o token / exigir novo login, refaz login 1x e tenta novamente.
    if (response.status === 401 || response.status === 403) {
      token = await tdmLogin({ force: true });
      response = await doPost(token);
    }

    // Capturar refresh token e persistir (se o TDM devolver). Ajuda a manter sessão viva.
    const refreshToken = response.headers?.refreshtoken || response.headers?.refreshToken;
    if (refreshToken) {
      cachedBearerToken = refreshToken;
      cachedBearerTokenAtMs = Date.now();
    }

    // Salvar também a RESPOSTA do TDM para diagnosticar falhas (401/403/400/etc)
    const lastResponseAbs = path.join(logsDir, "requests-raw-last.response.json");
    fs.writeFileSync(
      lastResponseAbs,
      JSON.stringify(
        {
          status: response.status,
          headers: response.headers,
          data: response.data,
        },
        null,
        2
      ),
      "utf8"
    );

    // Salvar histórico (um arquivo por execução).
    // Preferência: jobId (se existir), senão timestamp.
    const jobId =
      response?.data?.jobId ||
      response?.data?.id ||
      response?.data?.data?.jobId ||
      response?.data?.data?.id;

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const historyName = jobId
      ? `requests-raw-job-${jobId}.json`
      : `requests-raw-${stamp}.json`;

    const historyFileAbs = path.join(logsDir, historyName);
    fs.writeFileSync(historyFileAbs, JSON.stringify(payload, null, 2), "utf8");

    const maLogInfo = saveMaPayloadLogs(payload, response);

    return res.status(response.status).json({
      success: response.status >= 200 && response.status < 300,
      status: response.status,
      data: response.data,
      savedPayloadFile: "logs/requests-raw-last.json",
      savedResponseFile: "logs/requests-raw-last.response.json",
      savedHistoryFile: `logs/${historyName}`,
      maLogs: maLogInfo,
    });
  } catch (error) {
    console.error(
      "[debug/requests-raw] error:",
      error?.response?.data || error.message
    );
    res.status(500).json({
      success: false,
      message: "Erro ao executar /requests RAW no TDM",
      details: error?.response?.data || error.message,
    });
  }
});

// ===============================
// DÉBITO AUTOMÁTICO
// ===============================
// Fluxo independente: reaproveita a mesma mecânica de Habilitar MA
// (submeter, aguardar job pai/filho e baixar ZIP), mas mantém logs próprios.
app.post("/api/debito-automatico/submit-and-download", async (req, res) => {
  try {
    let payload = req.body;

    if (typeof payload === "string") {
      const trimmed = payload.trim();
      payload = trimmed ? JSON.parse(trimmed) : {};
    }

    const publishJob = payload?.jobPubParams?.publishJobs?.[0];
    if (
      !payload ||
      typeof payload !== "object" ||
      !publishJob ||
      Number(publishJob.levelID) !== 3101 ||
      String(publishJob.vtfnodeID) !== "53470" ||
      ![845, 2369].includes(Number(publishJob.configurationId)) ||
      Number(payload?.dataDesign?.projectID) !== 2346 ||
      Number(payload?.dataDesign?.versionID) !== 2351
    ) {
      return res.status(400).json({
        success: false,
        message: "Payload inválido para a rotina Débito Automático.",
      });
    }

    const defaultConnection = payload?.jobPubParams?.globalSourceConnection || "DB204P";
    if (!publishJob.dataSourceProfile) publishJob.dataSourceProfile = defaultConnection;
    if (!publishJob.dataTargetProfile) publishJob.dataTargetProfile = defaultConnection;
    if (!payload.jobPubParams.globalTargetConnection) {
      payload.jobPubParams.globalTargetConnection = defaultConnection;
    }

    ensureDir(ROOT_DEBITO_AUTOMATICO_LOGS_DIR);
    fs.writeFileSync(
      path.join(ROOT_DEBITO_AUTOMATICO_LOGS_DIR, "requests-last.json"),
      JSON.stringify(payload, null, 2),
      "utf8"
    );

    const submitResponse = await tdmRequest({
      method: "POST",
      url: `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/requests`,
      data: payload,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: TDM_PORTAL_ORIGIN,
        Referer: TDM_PORTAL_REFERER,
        "X-Requested-With": req.get("x-requested-with") || "portal-tdm",
        "User-Agent": req.get("user-agent") || "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
    });

    const responseSnapshot = {
      status: submitResponse.status,
      headers: submitResponse.headers,
      data: submitResponse.data,
    };
    fs.writeFileSync(
      path.join(ROOT_DEBITO_AUTOMATICO_LOGS_DIR, "requests-last.response.json"),
      JSON.stringify(responseSnapshot, null, 2),
      "utf8"
    );

    if (submitResponse.status < 200 || submitResponse.status >= 300) {
      return res.status(502).json({
        success: false,
        message: "TDM retornou erro ao executar Débito Automático.",
        status: submitResponse.status,
        data: submitResponse.data,
      });
    }

    const parentJobId =
      submitResponse?.data?.jobId ||
      submitResponse?.data?.id ||
      submitResponse?.data?.data?.jobId ||
      submitResponse?.data?.data?.id;

    if (!parentJobId) {
      return res.status(502).json({
        success: false,
        message: "TDM não retornou jobId após a submissão de Débito Automático.",
        data: submitResponse.data,
      });
    }

    const { parentJobData, childJob, attempts } = await waitForJobAndResolveChild(parentJobId);
    const effectiveJobId = childJob?.jobId ? Number(childJob.jobId) : Number(parentJobId);
    const { requestZipPath, sizeBytes } = await downloadArtifactToRequestJobZip(
      Number(parentJobId),
      effectiveJobId
    );

    const historyBaseName = `request-job-${parentJobId}`;
    fs.writeFileSync(
      path.join(ROOT_DEBITO_AUTOMATICO_LOGS_DIR, `${historyBaseName}.json`),
      JSON.stringify(payload, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(ROOT_DEBITO_AUTOMATICO_LOGS_DIR, `${historyBaseName}.response.json`),
      JSON.stringify(responseSnapshot, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(ROOT_DEBITO_AUTOMATICO_LOGS_DIR, `job-${parentJobId}.status.json`),
      JSON.stringify(parentJobData, null, 2),
      "utf8"
    );

    return res.json({
      success: true,
      submitted: true,
      routine: "debito-automatico",
      requestedJobId: Number(parentJobId),
      childJobId: childJob?.jobId ? Number(childJob.jobId) : null,
      effectiveJobId,
      parentStatus: parentJobData?.status || null,
      childStatus: childJob?.status || null,
      childType: childJob?.type || null,
      artifactLocation: childJob?.artifactLocation || null,
      savedZipFile: `job/job-${parentJobId}.zip`,
      effectiveSavedZipFile: `job/job-${effectiveJobId}.zip`,
      sizeBytes,
      attempts,
      tdmResponse: submitResponse.data,
      logs: {
        payload: "logs/debito-automatico/requests-last.json",
        response: "logs/debito-automatico/requests-last.response.json",
        status: `logs/debito-automatico/job-${parentJobId}.status.json`,
      },
    });
  } catch (error) {
    console.error("[debito-automatico] error:", error?.response?.data || error.message);
    return res.status(500).json({
      success: false,
      message: "Erro ao submeter Débito Automático e baixar o artefato.",
      details: error?.response?.data || error.message,
    });
  }
});

// ===============================
// JOBS / REQUESTS / ARTIFACTS
// ===============================
app.get("/api/jobs", async (req, res) => {
  try {
    const {
      projectId = 2476,
      versionId,
      createdBy,
      status,
      name,
      page = 1,
      size = 25,
      order = "desc",
      sort = "jobId",
      origin = "flow_origin",
    } = req.query;

    const qParts = [];
    if (origin) qParts.push(`(origin=${origin})`);
    if (projectId) qParts.push(`(projectId=${projectId})`);
    if (versionId) qParts.push(`(versionId=${versionId})`);

    const qs = new URLSearchParams({
      q: qParts.join("+"),
      page: String(page),
      size: String(size),
      sort: String(sort),
      order: String(order),
    });

    const url = `${TDM_BASE_URL}/TDMJobService/api/ca/v1/jobs?${qs.toString()}`;
    console.log("[jobs] GET", url);

    const response = await tdmRequest({
      method: "GET",
      url,
    });

    if (response.status < 200 || response.status >= 300) {
      return res.status(502).json({
        message: "TDM retornou erro ao listar jobs",
        status: response.status,
        data: response.data,
      });
    }

    let elements = Array.isArray(response.data?.elements) ? response.data.elements : [];
    if (createdBy) {
      const expected = String(createdBy).toLowerCase();
      elements = elements.filter((it) => String(it?.createdBy || "").toLowerCase() === expected);
    }
    if (status) {
      const expected = normalizeJobStatus(status);
      elements = elements.filter((it) => normalizeJobStatus(it?.status) === expected);
    }
    if (name) {
      const expected = String(name).toLowerCase();
      elements = elements.filter((it) => String(it?.name || "").toLowerCase().includes(expected));
    }

    return res.json({
      ...response.data,
      elements,
      filteredCount: elements.length,
    });
  } catch (error) {
    console.error("[jobs] error:", error?.response?.data || error.message);
    return res.status(500).json({
      message: "Erro ao listar jobs",
      details: error?.response?.data || error.message,
    });
  }
});

app.get("/api/jobs/:jobId/status", async (req, res) => {
  try {
    const { jobId } = req.params;
    const url = `${TDM_BASE_URL}/TDMJobService/api/ca/v1/jobs/${jobId}`;
    console.log("[job-status] GET", url);

    const response = await tdmRequest({
      method: "GET",
      url,
    });

    if (response.status < 200 || response.status >= 300) {
      return res.status(502).json({
        message: "TDM retornou erro ao consultar job",
        status: response.status,
        data: response.data,
      });
    }

    const childJob = pickDownloadableChildJob(response.data);

    return res.json({
      success: true,
      jobId: Number(jobId),
      completed: isCompletedStatus(response.data?.status),
      childJobId: childJob?.jobId ? Number(childJob.jobId) : null,
      childCompleted: childJob ? isCompletedStatus(childJob?.status) : false,
      childType: childJob?.type || null,
      childArtifactLocation: childJob?.artifactLocation || null,
      data: response.data,
    });
  } catch (error) {
    console.error("[job-status] error:", error?.response?.data || error.message);
    return res.status(500).json({
      message: "Erro ao consultar status do job",
      details: error?.response?.data || error.message,
    });
  }
});

async function downloadArtifactToRequestJobZip(parentJobId, effectiveJobId) {
  ensureDir(ROOT_JOB_DIR);

  const artifactUrl = `${TDM_BASE_URL}/TDMJobService/api/ca/v1/jobs/${effectiveJobId}/actions/downloadArtifact`;
  console.log("[download-artifact] POST", artifactUrl);

  const artifactResponse = await tdmRequest({
    method: "POST",
    url: artifactUrl,
    headers: {
      Accept: "application/octet-stream, application/zip, */*",
    },
    responseType: "arraybuffer",
  });

  if (artifactResponse.status < 200 || artifactResponse.status >= 300) {
    throw new Error(
      `TDM retornou erro ao baixar artefato (status ${artifactResponse.status})`
    );
  }

  const artifactBuffer = normalizeArtifactBuffer(artifactResponse.data);
  const requestZipPath = path.join(ROOT_JOB_DIR, `job-${parentJobId}.zip`);
  fs.writeFileSync(requestZipPath, artifactBuffer);

  if (Number(effectiveJobId) !== Number(parentJobId)) {
    const effectiveZipPath = path.join(ROOT_JOB_DIR, `job-${effectiveJobId}.zip`);
    fs.writeFileSync(effectiveZipPath, artifactBuffer);
  }

  return {
    requestZipPath,
    sizeBytes: fs.statSync(requestZipPath).size,
  };
}

app.post("/api/jobs/:jobId/download-artifact", async (req, res) => {
  try {
    const { jobId } = req.params;
    const parentJobData = await fetchJobDetails(jobId);

    if (!isCompletedStatus(parentJobData?.status)) {
      return res.status(409).json({
        success: false,
        message: "O job pai ainda não está Completed",
        jobId: Number(jobId),
        status: parentJobData?.status || null,
        data: parentJobData,
      });
    }

    const childJob = pickDownloadableChildJob(parentJobData);
    const effectiveJobId = childJob?.jobId ? Number(childJob.jobId) : Number(jobId);
    const effectiveJobData =
      childJob?.jobId && Number(childJob.jobId) !== Number(jobId)
        ? await fetchJobDetails(childJob.jobId)
        : parentJobData;

    if (!isCompletedStatus(effectiveJobData?.status)) {
      return res.status(409).json({
        success: false,
        message: "O job efetivo para download ainda não está Completed",
        jobId: Number(jobId),
        effectiveJobId,
        parentStatus: parentJobData?.status || null,
        effectiveStatus: effectiveJobData?.status || null,
        data: effectiveJobData,
      });
    }

    const { requestZipPath, sizeBytes } = await downloadArtifactToRequestJobZip(
      Number(jobId),
      effectiveJobId
    );

    ensureDir(ROOT_LOGS_DIR);
    fs.writeFileSync(
      path.join(ROOT_LOGS_DIR, `job-${jobId}.status.json`),
      JSON.stringify(parentJobData, null, 2),
      "utf8"
    );

    if (effectiveJobId !== Number(jobId)) {
      fs.writeFileSync(
        path.join(ROOT_LOGS_DIR, `job-${effectiveJobId}.status.json`),
        JSON.stringify(effectiveJobData, null, 2),
        "utf8"
      );
    }

    return res.json({
      success: true,
      requestedJobId: Number(jobId),
      effectiveJobId,
      childJobId: childJob?.jobId ? Number(childJob.jobId) : null,
      status: effectiveJobData?.status || null,
      parentStatus: parentJobData?.status || null,
      savedZipFile: `job/job-${jobId}.zip`,
      effectiveSavedZipFile: `job/job-${effectiveJobId}.zip`,
      artifactLocation: effectiveJobData?.artifactLocation || null,
      sizeBytes,
      extractedFromZipFile: path.relative(PROJECT_ROOT_DIR, requestZipPath).replaceAll("\\", "/"),
    });
  } catch (error) {
    console.error("[download-artifact] error:", error?.response?.data || error.message);
    return res.status(500).json({
      message: "Erro ao baixar artefato do job",
      details: error?.response?.data || error.message,
    });
  }
});

app.post("/api/requests/submit-and-download", async (req, res) => {
  try {
    const origin = TDM_PORTAL_ORIGIN;
    const referer = TDM_PORTAL_REFERER;
    let payload = req.body;

    if (typeof payload === "string") {
      const trimmed = payload.trim();
      payload = trimmed ? JSON.parse(trimmed) : {};
    }

    if (!payload || typeof payload !== "object") {
      return res.status(400).json({
        success: false,
        message: "Payload inválido para submissão do request.",
      });
    }

    try {
      const pubJob0 = payload?.jobPubParams?.publishJobs?.[0];
      if (pubJob0) {
        const defaultConn =
          payload?.jobPubParams?.globalSourceConnection ||
          payload?.jobPubParams?.globalTargetConnection ||
          "DB204P";

        if (!pubJob0.dataSourceProfile) pubJob0.dataSourceProfile = defaultConn;
        if (!pubJob0.dataTargetProfile) pubJob0.dataTargetProfile = defaultConn;

        if (!payload.jobPubParams.globalTargetConnection) {
          payload.jobPubParams.globalTargetConnection = defaultConn;
        }
      }
    } catch (_) {
      // no-op
    }

    ensureDir(ROOT_LOGS_DIR);
    fs.writeFileSync(
      path.join(ROOT_LOGS_DIR, "requests-raw-last.json"),
      JSON.stringify(payload, null, 2),
      "utf8"
    );

    const submitUrl = `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/requests`;
    const submitResponse = await tdmRequest({
      method: "POST",
      url: submitUrl,
      data: payload,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: origin,
        Referer: referer,
        "X-Requested-With": req.get("x-requested-with") || "portal-tdm",
        "User-Agent": req.get("user-agent") || "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
    });

    fs.writeFileSync(
      path.join(ROOT_LOGS_DIR, "requests-raw-last.response.json"),
      JSON.stringify(
        {
          status: submitResponse.status,
          headers: submitResponse.headers,
          data: submitResponse.data,
        },
        null,
        2
      ),
      "utf8"
    );

    const maLogInfo = saveMaPayloadLogs(payload, submitResponse);

    if (submitResponse.status < 200 || submitResponse.status >= 300) {
      return res.status(502).json({
        success: false,
        message: "TDM retornou erro ao executar request",
        status: submitResponse.status,
        data: submitResponse.data,
      });
    }

    const parentJobId =
      submitResponse?.data?.jobId ||
      submitResponse?.data?.id ||
      submitResponse?.data?.data?.jobId ||
      submitResponse?.data?.data?.id;

    if (!parentJobId) {
      return res.status(502).json({
        success: false,
        message: "TDM não retornou jobId após a submissão do request.",
        data: submitResponse.data,
      });
    }

    const { parentJobData, childJob } = await waitForJobAndResolveChild(parentJobId);
    const effectiveJobId = childJob?.jobId ? Number(childJob.jobId) : Number(parentJobId);

    const artifactUrl = `${TDM_BASE_URL}/TDMJobService/api/ca/v1/jobs/${effectiveJobId}/actions/downloadArtifact`;
    const artifactResponse = await tdmRequest({
      method: "POST",
      url: artifactUrl,
      headers: {
        Accept: "application/octet-stream, application/zip, */*",
      },
      responseType: "arraybuffer",
    });

    if (artifactResponse.status < 200 || artifactResponse.status >= 300) {
      return res.status(502).json({
        success: false,
        message: "TDM retornou erro ao baixar artefato após a conclusão do job",
        status: artifactResponse.status,
        requestedJobId: Number(parentJobId),
        effectiveJobId,
        data:
          Buffer.isBuffer(artifactResponse.data)
            ? artifactResponse.data.toString("utf8")
            : artifactResponse.data,
      });
    }

    const { requestZipPath, sizeBytes } = await downloadArtifactToRequestJobZip(
      Number(parentJobId),
      effectiveJobId
    );

    ensureDir(ROOT_LOGS_DIR);
    fs.writeFileSync(
      path.join(ROOT_LOGS_DIR, `job-${parentJobId}.status.json`),
      JSON.stringify(parentJobData, null, 2),
      "utf8"
    );

    const extractedContaInfo = await extractContaInfoFromArtifactZip(requestZipPath);
    console.log("[submit-and-download] extractedContaInfo:", extractedContaInfo);

    return res.json({
      success: true,
      submitted: true,
      requestedJobId: Number(parentJobId),
      childJobId: childJob?.jobId ? Number(childJob.jobId) : null,
      effectiveJobId,
      parentStatus: parentJobData?.status || null,
      childStatus: childJob?.status || null,
      childType: childJob?.type || null,
      artifactLocation: childJob?.artifactLocation || null,
      savedZipFile: `job/job-${parentJobId}.zip`,
      effectiveSavedZipFile: `job/job-${effectiveJobId}.zip`,
      sizeBytes,
      extractedContaInfo,
      tdmResponse: submitResponse.data,
      maLogs: maLogInfo,
    });
  } catch (error) {
    console.error("[submit-and-download] error:", error?.response?.data || error.message);
    return res.status(500).json({
      success: false,
      message: "Erro ao submeter o request e baixar o artefato automaticamente",
      details: error?.response?.data || error.message,
    });
  }
});

// Executar Catalog no Broadcom TDM
app.post("/api/tdm/broadcom/execute", async (req, res) => {
  try {
    const {
      levelID,
      vtfnodeID,
      vtfnodeName,
      configurationId,
      projectID,
      versionID,
      username,
      email,
      parameters,
      dataSourceProfile,
      dataTargetProfile,
      globalSourceConnection,
      globalTargetConnection,
    } = req.body;

    const now = new Date();

    // Defaults para alinhar com o payload "correto" (DB204P/DB204P)
    // Se o caller não enviar explicitamente, usamos o globalSourceConnection.
    const resolvedGlobalSourceConnection =
      globalSourceConnection || dataSourceProfile || "DB204P";
    const resolvedGlobalTargetConnection =
      globalTargetConnection || dataTargetProfile || resolvedGlobalSourceConnection;

    const resolvedDataSourceProfile = dataSourceProfile || resolvedGlobalSourceConnection;
    const resolvedDataTargetProfile = dataTargetProfile || resolvedGlobalTargetConnection;

    const payload = {
      jobPubParams: {
        scheduledDateTimeInMillisec: now.toISOString(),
        almjobs: [],
        rallyJobs: [],
        jobParams: [],
        publishJobs: [
          {
            batchEngineThread: "ANY",
            dataSourceProfile: resolvedDataSourceProfile,
            dataTargetProfile: resolvedDataTargetProfile,
            description: "",
            jobTitle: "Group Job",
            levelID,
            publishVariables: Object.entries(parameters || {}).map(
              ([key, value]) => ({
                name: key,
                preResolveError: "",
                preResolveValue: "",
                // Normalizar para evitar diferenças sutis do Portal TDM (ex.: "PDB204P - TU" vs "PDB204P-TU")
                // e evitar whitespace acidental em selects/inputs.
                value:
                  value === null || value === undefined
                    ? ""
                    : String(value)
                        .trim()
                        .replace(/\s*-\s*/g, "-"),
              })
            ),
            seq: 1,
            vtfnodeDesc: vtfnodeName,
            vtfnodeID,
            vtfnodeName,
            iterations: 1,
            csvDelimiter: null,
            csvQuotationMarks: null,
            configurationId,
          },
        ],
        testMatches: [],
        exportJobs: [],
        scheduledDt: now.toISOString(),
        selfServiceEmailMandate: false,
        email,
        globalThreadName: "ANY",
        scheduledDateTimeInMillis: now.getTime(),
        currentDay: now.getDate(),
        currentMonth: now.getMonth() + 1,
        currentYear: now.getFullYear(),

        // IMPORTANT: Para ficar idêntico ao payload que você capturou no Portal TDM,
        // mantemos esses campos preenchidos (não vazio).
        globalSourceConnection: resolvedGlobalSourceConnection,
        globalTargetConnection: resolvedGlobalTargetConnection,

        jobSubmissionOrder: "0",
        // Igual ao Portal TDM
        jobTitle: "Contas Correntes - PF Data Request",
        username,
      },
      dataDesign: {
        projectID,
        versionID,
      },
      advancedToggleFlag: true,
    };

    // TDM /requests está retornando 401 com Basic Auth; usar Bearer token via login
    const token = await tdmLogin();

    const url = `${TDM_BASE_URL}/TDMDataFlowService/api/ca/v1/requests`;
    console.log("[execute] POST", url);
    console.log("[execute] payload:", JSON.stringify(payload).slice(0, 4000));

    const response = await axios.post(url, payload, {
      httpsAgent,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      validateStatus: () => true,
    });

    if (response.status < 200 || response.status >= 300) {
      console.error("[execute] status:", response.status);
      console.error("[execute] headers:", response.headers);
      console.error("[execute] data:", response.data);
      return res.status(502).json({
        success: false,
        message: "TDM retornou erro ao executar request",
        status: response.status,
        data: response.data,
      });
    }

    // Salvar payload que o gateway realmente enviou (com campos preenchidos/normalizados)
    // Arquivo fica em frontend/gateway/logs/requests-raw-last.json
    const { default: fs } = await import("fs");
    const { default: path } = await import("path");
    const logsDir = path.join(process.cwd(), "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    const lastFileAbs = path.join(logsDir, "requests-raw-last.json");
    fs.writeFileSync(lastFileAbs, JSON.stringify(payload, null, 2), "utf8");

    res.json({
      success: true,
      tdmResponse: response.data,
      savedPayloadFile: "frontend/gateway/logs/requests-raw-last.json",
    });
  } catch (error) {
    console.error("Erro ao chamar TDM:", error?.response?.data || error.message);

    res.status(500).json({
      success: false,
      message: "Erro ao executar catalog no TDM",
      details: error?.response?.data || error.message,
    });
  }
});

export function createGatewayApp() {
  return app;
}

// Se executado diretamente (modo legado), continua subindo na 3002.
// Se importado pelo monolito, apenas exporta o app.
const isDirectExecution =
  !!process.argv[1] && path.resolve(process.argv[1]) === CURRENT_FILE;

if (isDirectExecution) {
  const PORT = process.env.PORT ? Number(process.env.PORT) : 3002;
  app.listen(PORT, () => {
    console.log(`Gateway TDM rodando na porta ${PORT}`);
  });
}
