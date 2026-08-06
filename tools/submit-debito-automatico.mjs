import fs from "fs";
import https from "https";
import path from "path";
import { fileURLToPath } from "url";

const currentFile = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(currentFile), "..");
const envPath = path.join(projectRoot, "frontend", "gateway", ".env");
const payloadPath = path.join(projectRoot, "logs", "debito-automatico-teste-payload.json");
const logDir = path.join(projectRoot, "logs", "debito-automatico");
const jobDir = path.join(projectRoot, "job");

function readEnv(filePath) {
  const values = {};

  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const separatorIndex = line.indexOf("=");
    if (separatorIndex < 0) continue;

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    values[key] = value;
  }

  return values;
}

function requestJson({ method, url, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const request = https.request(
      {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || 443,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method,
        rejectUnauthorized: false,
        headers,
      },
      (response) => {
        const chunks = [];

        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const rawBody = Buffer.concat(chunks);
          const textBody = rawBody.toString("utf8");
          let data = textBody;

          try {
            data = textBody ? JSON.parse(textBody) : null;
          } catch {
            // Responses de artefato não são JSON.
          }

          resolve({
            status: response.statusCode || 0,
            headers: response.headers,
            data,
            rawBody,
          });
        });
      }
    );

    request.on("error", reject);

    if (body !== null) {
      request.write(body);
    }

    request.end();
  });
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function normalizedStatus(status) {
  return String(status || "").trim().toLowerCase();
}

function chooseChildJob(jobData) {
  const children = Array.isArray(jobData?.jobs) ? jobData.jobs : [];
  const completed = (job) => normalizedStatus(job?.status) === "completed";
  const publish = (job) => String(job?.type || "").toUpperCase() === "PUBLISH";

  return (
    children.find((job) => publish(job) && completed(job) && job?.artifactLocation) ||
    children.find((job) => publish(job) && completed(job)) ||
    children.find((job) => completed(job) && job?.artifactLocation) ||
    children.find((job) => completed(job)) ||
    null
  );
}

const env = readEnv(envPath);
const baseUrl = env.TDM_BASE_URL;
const username = env.TDM_USERNAME;
const password = env.TDM_PASSWORD;

if (!baseUrl || !username || !password) {
  throw new Error("TDM_BASE_URL, TDM_USERNAME ou TDM_PASSWORD não foram encontrados no .env do gateway.");
}

const payload = JSON.parse(fs.readFileSync(payloadPath, "utf8"));
const publishJob = payload?.jobPubParams?.publishJobs?.[0];

if (
  Number(payload?.dataDesign?.projectID) !== 2346 ||
  Number(payload?.dataDesign?.versionID) !== 2351 ||
  Number(publishJob?.levelID) !== 3101 ||
  String(publishJob?.vtfnodeID) !== "53470" ||
  Number(publishJob?.configurationId) !== 845
) {
  throw new Error("O payload não corresponde ao contexto autorizado de Débito Automático.");
}

const scheduledAt = new Date();
payload.jobPubParams.scheduledDateTimeInMillisec = scheduledAt.toISOString();
payload.jobPubParams.scheduledDt = scheduledAt.toISOString();
payload.jobPubParams.scheduledDateTimeInMillis = scheduledAt.getTime();
payload.jobPubParams.currentDay = scheduledAt.getDate();
payload.jobPubParams.currentMonth = scheduledAt.getMonth() + 1;
payload.jobPubParams.currentYear = scheduledAt.getFullYear();

const defaultConnection = payload?.jobPubParams?.globalSourceConnection || "DB204P";
if (!publishJob.dataSourceProfile) publishJob.dataSourceProfile = defaultConnection;
if (!publishJob.dataTargetProfile) publishJob.dataTargetProfile = defaultConnection;
if (!payload.jobPubParams.globalTargetConnection) {
  payload.jobPubParams.globalTargetConnection = defaultConnection;
}

fs.mkdirSync(logDir, { recursive: true });
fs.mkdirSync(jobDir, { recursive: true });
fs.writeFileSync(path.join(logDir, "requests-last.json"), JSON.stringify(payload, null, 2), "utf8");

const basicAuth = Buffer.from(`${username}:${password}`).toString("base64");
const loginResponse = await requestJson({
  method: "POST",
  url: `${baseUrl}/TestDataManager/user/login`,
  headers: {
    Accept: "application/json",
    Authorization: `Basic ${basicAuth}`,
  },
});

if (loginResponse.status < 200 || loginResponse.status >= 300 || !loginResponse.data?.token) {
  throw new Error(`Falha no login do TDM (${loginResponse.status}): ${JSON.stringify(loginResponse.data)}`);
}

let bearerToken = loginResponse.data.token;
const serializedPayload = JSON.stringify(payload);
const submitHeaders = {
  Accept: "application/json",
  "Content-Type": "application/json",
  "Content-Length": Buffer.byteLength(serializedPayload),
  Authorization: `Bearer ${bearerToken}`,
  Origin: env.TDM_ORIGIN || baseUrl,
  Referer: env.TDM_REFERER || `${env.TDM_ORIGIN || baseUrl}/`,
  "X-Requested-With": "portal-tdm",
  "User-Agent": "Portal-TDM-Negocios/1.0",
};

const submitResponse = await requestJson({
  method: "POST",
  url: `${baseUrl}/TDMDataFlowService/api/ca/v1/requests`,
  headers: submitHeaders,
  body: serializedPayload,
});

fs.writeFileSync(
  path.join(logDir, "requests-last.response.json"),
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

if (submitResponse.status < 200 || submitResponse.status >= 300) {
  throw new Error(`TDM rejeitou a submissão (${submitResponse.status}): ${JSON.stringify(submitResponse.data)}`);
}

const parentJobId =
  submitResponse.data?.jobId ||
  submitResponse.data?.id ||
  submitResponse.data?.data?.jobId ||
  submitResponse.data?.data?.id;

if (!parentJobId) {
  throw new Error(`TDM não retornou jobId: ${JSON.stringify(submitResponse.data)}`);
}

fs.writeFileSync(
  path.join(logDir, `request-job-${parentJobId}.json`),
  JSON.stringify(payload, null, 2),
  "utf8"
);
fs.writeFileSync(
  path.join(logDir, `request-job-${parentJobId}.response.json`),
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

let parentJobData = null;
let childJob = null;

for (let attempt = 1; attempt <= 24; attempt += 1) {
  const statusResponse = await requestJson({
    method: "GET",
    url: `${baseUrl}/TDMJobService/api/ca/v1/jobs/${parentJobId}`,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${bearerToken}`,
    },
  });

  if (statusResponse.headers.refreshtoken) {
    bearerToken = statusResponse.headers.refreshtoken;
  }

  if (statusResponse.status < 200 || statusResponse.status >= 300) {
    throw new Error(`Falha ao consultar job ${parentJobId} (${statusResponse.status}).`);
  }

  parentJobData = statusResponse.data;
  childJob = chooseChildJob(parentJobData);
  const parentStatus = normalizedStatus(parentJobData?.status);
  const childStatus = normalizedStatus(childJob?.status);

  if (
    parentStatus === "completed" &&
    (!childJob || childStatus === "completed")
  ) {
    break;
  }

  if (["failed", "cancelled", "canceled"].includes(parentStatus) || ["failed", "cancelled", "canceled"].includes(childStatus)) {
    throw new Error(`Job ${parentJobId} terminou com status pai=${parentJobData?.status}, filho=${childJob?.status || "n/d"}.`);
  }

  if (attempt === 24) {
    throw new Error(`Timeout aguardando o job ${parentJobId}. Último status: ${parentJobData?.status || "desconhecido"}.`);
  }

  await sleep(5000);
}

const effectiveJobId = Number(childJob?.jobId || parentJobId);
const artifactResponse = await requestJson({
  method: "POST",
  url: `${baseUrl}/TDMJobService/api/ca/v1/jobs/${effectiveJobId}/actions/downloadArtifact`,
  headers: {
    Accept: "application/octet-stream, application/zip, */*",
    Authorization: `Bearer ${bearerToken}`,
  },
});

if (artifactResponse.status < 200 || artifactResponse.status >= 300) {
  throw new Error(`Falha ao baixar artefato do job ${effectiveJobId} (${artifactResponse.status}).`);
}

const parentZipPath = path.join(jobDir, `job-${parentJobId}.zip`);
fs.writeFileSync(parentZipPath, artifactResponse.rawBody);

if (effectiveJobId !== Number(parentJobId)) {
  fs.writeFileSync(path.join(jobDir, `job-${effectiveJobId}.zip`), artifactResponse.rawBody);
}

fs.writeFileSync(
  path.join(logDir, `job-${parentJobId}.status.json`),
  JSON.stringify(parentJobData, null, 2),
  "utf8"
);

const result = {
  success: true,
  routine: "debito-automatico",
  requestedJobId: Number(parentJobId),
  childJobId: childJob?.jobId ? Number(childJob.jobId) : null,
  effectiveJobId,
  parentStatus: parentJobData?.status || null,
  childStatus: childJob?.status || null,
  savedZipFile: `job/job-${parentJobId}.zip`,
  effectiveSavedZipFile: `job/job-${effectiveJobId}.zip`,
  sizeBytes: artifactResponse.rawBody.length,
  logs: {
    payload: "logs/debito-automatico/requests-last.json",
    response: "logs/debito-automatico/requests-last.response.json",
    status: `logs/debito-automatico/job-${parentJobId}.status.json`,
  },
};

fs.writeFileSync(path.join(logDir, "execution-result.json"), JSON.stringify(result, null, 2), "utf8");
console.log(JSON.stringify(result, null, 2));
