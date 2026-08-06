const GATEWAY_BASE_URL = "/gw";

async function parseResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  return contentType.includes("application/json")
    ? response.json()
    : response.text();
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const data = await parseResponse(response);

  if (!response.ok) {
    if (typeof data === "string") {
      throw new Error(data);
    }

    const summary = data?.message || data?.error || "Erro na integração do gateway";
    const tdmMessage =
      data?.data?.message ||
      data?.details?.message ||
      data?.details?.data?.message ||
      "";
    const details =
      typeof data?.details === "string"
        ? data.details.trim()
        : data?.details
          ? JSON.stringify(data.details)
          : "";
    const diagnosticLines = [
      `HTTP ${response.status}: ${summary}`,
      tdmMessage && tdmMessage !== summary ? `Detalhe do TDM: ${tdmMessage}` : "",
      details && details !== summary ? details : "",
    ].filter(Boolean);

    throw new Error(diagnosticLines.join("\n"));
  }

  return data;
}

export async function checkGatewayHealth() {
  return requestJson(`${GATEWAY_BASE_URL}/health`);
}

export async function fetchJobStatus(jobId) {
  return requestJson(`${GATEWAY_BASE_URL}/api/jobs/${jobId}/status`);
}

export async function downloadJobArtifact(jobId) {
  return requestJson(`${GATEWAY_BASE_URL}/api/jobs/${jobId}/download-artifact`, {
    method: "POST",
  });
}

export async function submitAndDownloadRequest(payload) {
  return requestJson(`${GATEWAY_BASE_URL}/api/requests/submit-and-download`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "portal-tdm2",
    },
    body: JSON.stringify(payload),
  });
}

export async function submitRawDebugRequest(payload) {
  return requestJson(`${GATEWAY_BASE_URL}/api/debug/requests-raw`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "portal-tdm2",
    },
    body: JSON.stringify(payload),
  });
}

export async function submitDebitoAutomaticoRequest(payload) {
  // Reaproveita a rota consolidada do gateway, já usada na abertura de contas:
  // ela submete o payload, acompanha job pai/filho e baixa o artefato.
  // Isso garante compatibilidade com a instância atual do monólito em /gw.
  return requestJson(`${GATEWAY_BASE_URL}/api/requests/submit-and-download`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "portal-tdm2",
    },
    body: JSON.stringify(payload),
  });
}

export async function fetchPublishConfigurations({ projectId, versionId, levelId }) {
  return requestJson(
    `${GATEWAY_BASE_URL}/api/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/publishConfigurations`
  );
}

export async function fetchPublishConfigurationParams({
  projectId,
  versionId,
  levelId,
  configurationId,
}) {
  return requestJson(
    `${GATEWAY_BASE_URL}/api/tdod/projects/${projectId}/versions/${versionId}/levels/${levelId}/publishConfigurations/${configurationId}/params`
  );
}
