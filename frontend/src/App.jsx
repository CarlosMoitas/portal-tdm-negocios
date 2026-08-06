import React, { useState, useEffect, useMemo } from 'react';
import './App.css';
import ContaCorrentePFForm from './ContaCorrentePFForm';
import bradescoLogo from '../../img/bradesco-logo-branco.png';
import {
  buildContaCorrentePfPayload,
  buildDebitoAutomaticoPayloadFromContaForm,
  buildMaPayloadFromContaForm,
} from './builders/ccpfPayloadBuilders';
import { PROJECTS, getSelectedProjectMeta } from './config/projects';
import { MOCK_CATALOGS } from './mocks/catalogs.mock';
import {
  checkGatewayHealth,
  fetchJobStatus,
  submitAndDownloadRequest,
  submitDebitoAutomaticoRequest,
  submitRawDebugRequest,
} from './services/gatewayApi';

function App() {
  const [selectedProject, setSelectedProject] = useState('');
  // IDs efetivos usados para buscar catálogos e montar payload de request.
  // Não devem ter valores default fixos, senão o portal pode montar request com projeto/versão errados
  // antes do usuário selecionar.
  const [projectId, setProjectId] = useState('');
  const [versionId, setVersionId] = useState('');
  const [catalogs, setCatalogs] = useState([]);
  const [filteredCatalogs, setFilteredCatalogs] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');

  const globalCatalogs = useMemo(
    () =>
      Object.entries(MOCK_CATALOGS).flatMap(([sourceProjectId, projectCatalogs]) => {
        const projectMeta = getSelectedProjectMeta(sourceProjectId);

        return projectCatalogs.map((catalog) => ({
          ...catalog,
          sourceProjectId,
          projectName: catalog.projectName || projectMeta?.name || sourceProjectId,
          projectId: catalog.projectId ?? projectMeta?.tdmProjectId ?? sourceProjectId,
          versionId: catalog.versionId ?? projectMeta?.tdmVersionId ?? null,
        }));
      }),
    []
  );

  const [inputs, setInputs] = useState({});
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [selectedCatalogId, setSelectedCatalogId] = useState(null);
  const [activeCatalog, setActiveCatalog] = useState(null);
  const [mockFormData, setMockFormData] = useState({});
  // Ambiente escolhido diretamente no card (ex.: cta-004), antes de entrar
  // na tela do formulário. Usa a mesma variável TDOD "p_ambiente_gerar_conta"
  // já utilizada no envio do request de Contas Correntes - PF.
  const [cardAmbiente, setCardAmbiente] = useState({});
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

        await checkGatewayHealth();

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

  // Ao selecionar um projeto, carrega automaticamente os catálogos mockados
  // desse projeto, sem exigir o clique no botão "Buscar Catálogos".
  useEffect(() => {
    setActiveCatalog(null);
    setCatalogs(selectedProject ? MOCK_CATALOGS[selectedProject] || [] : []);
    setCatalogSearch('');
  }, [selectedProject]);

  // A busca atua somente sobre a lista exibida: não altera os cards carregados,
  // o catálogo em execução, nem qualquer payload da jornada encadeada.
  // Sem projeto selecionado, procura em todos os cards disponíveis.
  useEffect(() => {
    const normalizedSearch = catalogSearch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();

    const sourceCatalogs = selectedProject ? catalogs : globalCatalogs;

    if (!normalizedSearch) {
      // Sem termo de busca: exibe todos os cards do projeto selecionado
      // ou, se nenhum projeto foi escolhido, todos os cards de todos os
      // projetos (globalCatalogs). Ao digitar, a busca continua global.
      setFilteredCatalogs(sourceCatalogs);
      return;
    }

    setFilteredCatalogs(
      sourceCatalogs.filter((catalog) => {
        const searchableContent = [
          catalog?.id,
          catalog?.name,
          catalog?.description,
          catalog?.projectName,
          catalog?.sourceProjectId,
        ]
          .filter(Boolean)
          .join(' ')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();

        return searchableContent.includes(normalizedSearch);
      })
    );
  }, [catalogs, catalogSearch, globalCatalogs, selectedProject]);

  // Atualizar IDs quando seleções mudam
  useEffect(() => {
    const selectedProjectMeta = getSelectedProjectMeta(selectedProject);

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

      const data = await fetchJobStatus(jobId);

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

  const handleContaCorrentePFSubmit = async (formData) => {
    setLoading(true);
    setResult(null);
    setFriendlyOutcome(null);
    setJobFlowStatus("Preparando envio do request...");

    const {
      emailFromForm,
      payload: rawRequestsPayload,
    } = buildContaCorrentePfPayload(formData);

    try {
      setJobFlowStatus("Enviando request ao gateway integrado e aguardando conclusão do job...");

      const data = await submitAndDownloadRequest(rawRequestsPayload);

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

        const maData = await submitRawDebugRequest(maPayload);

        maResult = {
          ...maData,
          requestPayload: maPayload,
        };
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
          ...maResult,
          finalStatus: maFinalStatus,
          statusDetails: maStatusData,
          timedOut: maTimedOut,
        };

        if (maTimedOut) {
          const friendlyMessage =
            `Conta criada com sucesso.\n` +
            `Agência: ${agenciaGerada || formData?.p_agencia || "n/d"}\n` +
            `Conta: ${contaGerada || "n/d"}\n` +
            `A etapa "Habilitar Conta MA" não foi concluída dentro do tempo esperado.\n` +
            `O processo pode continuar rodando no TDM.\n` +
            `Acompanhe o job ${maJobId} em Submitted Requests.`;

          setFriendlyOutcome({
            type: "warning",
            title: "Conta criada com pendência na Habilitação MA",
            lines: [
              "Conta criada com sucesso.",
              `Agência: ${agenciaGerada || formData?.p_agencia || "n/d"}`,
              `Conta: ${contaGerada || "n/d"}`,
              'A etapa "Habilitar Conta MA" não foi concluída dentro do tempo esperado.',
              "O processo pode continuar rodando no TDM.",
              `Acompanhe o job ${maJobId} em Submitted Requests.`,
            ],
          });

          setJobFlowStatus(
            `Conta criada com sucesso. Agência ${agenciaGerada || formData?.p_agencia || "n/d"} e conta ${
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
              `Agência: ${agenciaGerada || formData?.p_agencia || "n/d"}`,
              `Conta: ${contaGerada || "n/d"}`,
              `Habilitar Conta MA concluído com sucesso no job ${maJobId}.`,
            ],
          });

          setJobFlowStatus(
            `ZIP da abertura baixado em ${
              data?.savedZipFile || `job/job-${effectiveJobId}.zip`
            }. Agência do log: ${agenciaGerada || "n/d"}. Conta do log: ${contaGerada || "n/d"}. Habilitar Conta MA concluído com status ${maFinalStatus}${maJobId ? ` (job ${maJobId})` : ""}. Iniciando Débito Automático - Pagamentos...`
          );

          const debitoAutomaticoPayload = buildDebitoAutomaticoPayloadFromContaForm(
            formData,
            emailFromForm,
            contaGerada
          );
          const debitoAutomaticoData = await submitDebitoAutomaticoRequest(
            debitoAutomaticoPayload
          );
          const debitoAutomaticoJobId =
            debitoAutomaticoData?.requestedJobId ||
            debitoAutomaticoData?.tdmResponse?.jobId ||
            debitoAutomaticoData?.tdmResponse?.id ||
            null;
          const debitoAutomaticoEffectiveJobId =
            debitoAutomaticoData?.effectiveJobId ||
            debitoAutomaticoData?.childJobId ||
            debitoAutomaticoJobId;

          if (
            String(debitoAutomaticoData?.parentStatus || "").toLowerCase() !== "completed"
          ) {
            throw new Error(
              `Débito Automático não foi concluído. Status do job ${debitoAutomaticoJobId || "n/d"}: ${
                debitoAutomaticoData?.parentStatus || "desconhecido"
              }.`
            );
          }

          maResult = {
            ...maResult,
            debitoAutomatico: debitoAutomaticoData,
          };

          setFriendlyOutcome({
            type: "success",
            title: "Conta criada, Habilitação MA e Débito Automático concluídos",
            lines: [
              "Conta criada com sucesso.",
              `Agência: ${agenciaGerada || formData?.p_agencia || "n/d"}`,
              `Conta: ${contaGerada || "n/d"}`,
              `Habilitar Conta MA concluído com sucesso no job ${maJobId}.`,
              `Débito Automático - Pagamentos concluído no job ${debitoAutomaticoJobId || "n/d"}${
                debitoAutomaticoEffectiveJobId &&
                debitoAutomaticoEffectiveJobId !== debitoAutomaticoJobId
                  ? ` (job filho ${debitoAutomaticoEffectiveJobId})`
                  : ""
              }.`,
              `ZIP salvo em: ${debitoAutomaticoData?.savedZipFile || "n/d"}`,
            ],
          });

          setJobFlowStatus(
            `Habilitar Conta MA concluído (job ${maJobId}). Débito Automático - Pagamentos concluído com status ${
              debitoAutomaticoData?.parentStatus
            } no job pai ${debitoAutomaticoJobId || "n/d"}${
              debitoAutomaticoEffectiveJobId &&
              debitoAutomaticoEffectiveJobId !== debitoAutomaticoJobId
                ? ` e job filho ${debitoAutomaticoEffectiveJobId}`
                : ""
            }. ZIP salvo em ${debitoAutomaticoData?.savedZipFile || "n/d"}.`
          );
        }
      }

      if (!maResult?.timedOut) {
        alert(
          `Job pai ${data?.requestedJobId || jobId} concluído com sucesso.\nJob filho usado para o ZIP: ${
            data?.childJobId || effectiveJobId
          }\nArtefato salvo em ${data?.savedZipFile || `job/job-${effectiveJobId}.zip`}${
            maResult
              ? `\nHabilitar Conta MA concluído com sucesso. Job: ${
                  maResult?.data?.jobId || maResult?.data?.id || "n/d"
                }\nStatus final da MA: ${maResult?.finalStatus || "Completed"}${
                  maResult?.debitoAutomatico
                    ? `\nDébito Automático - Pagamentos concluído com sucesso. Job: ${
                        maResult.debitoAutomatico.requestedJobId ||
                        maResult.debitoAutomatico.tdmResponse?.jobId ||
                        "n/d"
                      }\nStatus final do Débito Automático: ${
                        maResult.debitoAutomatico.parentStatus || "Completed"
                      }\nZIP do Débito Automático: ${
                        maResult.debitoAutomatico.savedZipFile || "n/d"
                      }`
                    : ""
                }`
              : "\nHabilitar Conta MA não executado."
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

  // Payload de teste fixo para o card paralelo cta-004. Usa os mesmos nomes
  // de variáveis TDOD já consumidos por buildContaCorrentePfPayload/
  // buildMaPayloadFromContaForm/buildDebitoAutomaticoPayloadFromContaForm,
  // preservando 100% da lógica de cards encadeados já validada no cta-003.
  // Valores baseados no último payload válido de Contas Correntes - PF
  // gerado com sucesso no ambiente PDB204P - TU.
  const buildFixedTestFormData = (ambiente) => ({
    p_ambiente_gerar_conta: ambiente || 'PDB204P - TU',
    p_SegmentoContaCorretePF: '000-CLIENTE CLASSIC',
    p_agencia: '3995',
    p_cpf: '0',
    p_qtdcontas_ger: '1',
    p_projeto_jira: 'CPTDM-CORPORATIVO | TDM',
    p_tp_disp: 'SEM DISPOSITIVO',
    __ccpf_tipo_conta_pf: '02 - Conta Corrente PF',
    __ccpf_configuration_id: '2982',
    __request_email: 'carlos.andremoitas@emeal.nttdata.com',
    __schedule_mode: 'now',
    __scheduled_datetime: '',
    __predefined_variables_mode: 'default',
    defaultParamsLoaded: true,
  });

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
              <label>Catálogos</label>
              <select
                value={selectedProject}
                onChange={(e) => {
                  const nextProject = e.target.value;
                  setSelectedProject(nextProject);

                  // O useEffect de [selectedProject] já carrega automaticamente
                  // os catálogos do projeto escolhido (ou limpa, se vazio),
                  // então não é necessário zerar manualmente aqui.
                  console.log('[ui] projeto selecionado', nextProject);
                }}
              >
                <option value="">-- Selecione --</option>
                {PROJECTS.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name || proj.id}
                  </option>
                ))}
              </select>
            </div>
            <div className="input-group catalog-search-group">
              <label htmlFor="catalog-search">Buscar card ou catálogo</label>
              <div className="catalog-search-control">
                <svg
                  className="catalog-search-icon"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="m21 21-4.35-4.35m1.35-5.15a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z" />
                </svg>
                <input
                  id="catalog-search"
                  type="search"
                  value={catalogSearch}
                  onChange={(event) => setCatalogSearch(event.target.value)}
                  placeholder="Ex.: contas, débito ou ID"
                  disabled={loading || !!activeCatalog}
                  aria-label="Buscar card ou catálogo em todos os projetos"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Grid de Catálogos (cards lado a lado) */}
        <section className="catalog-section">
          {filteredCatalogs.length === 0 && !loading && (
            <div className="empty-state">
              <p>
                {catalogSearch.trim()
                  ? 'Nenhum catálogo encontrado.'
                  : 'Nenhum catálogo disponível.'}
              </p>
              <small>
                {catalogSearch.trim()
                  ? 'Altere ou limpe o campo de busca para visualizar os cards disponíveis.'
                  : 'Selecione um projeto ou use o campo de busca para localizar um card específico.'}
              </small>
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

                  {cat.showAmbienteSelector ? (
                    <div className="form-group" style={{ margin: '8px 0 12px' }}>
                      <div className="radio-group">
                        {(cat.ambienteOptions || []).map((opt) => (
                          <label className="radio-option" key={opt}>
                            <input
                              type="radio"
                              name={`__card_ambiente_${cat.id}`}
                              value={opt}
                              checked={
                                (cardAmbiente[cat.id] || cat.ambienteOptions?.[0] || '') === opt
                              }
                              onChange={() =>
                                setCardAmbiente((prev) => ({ ...prev, [cat.id]: opt }))
                              }
                              disabled={loading}
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}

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
                    {/* Entrar / New Request */}
                    
                    Gerar Massa 🥐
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
              ) : activeCatalog.id === 'cta-004' ? (
                <>
                  <p className="card-description">
                    Card paralelo de teste. Ao clicar em "Executar fluxo de teste", o portal
                    dispara a mesma sequência encadeada já validada no card "Agendar Débito
                    Automático" (ID: cta-003) — Contas Correntes - PF → Habilitar Conta MA →
                    Débito Automático - Pagamentos — porém usando valores fixos/pré-definidos
                    no lugar do preenchimento manual do formulário.
                  </p>

                  <div className="form-container">
                    <h4>Payload de teste (fixo)</h4>
                    <pre
                      style={{
                        marginTop: 12,
                        padding: 16,
                        overflowX: "auto",
                        background: "#f6f7f9",
                        borderRadius: 8,
                        fontSize: 12,
                        lineHeight: 1.5,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {JSON.stringify(
                        buildFixedTestFormData(cardAmbiente[activeCatalog.id]),
                        null,
                        2
                      )}
                    </pre>
                  </div>

                  <button
                    className="btn-primary"
                    onClick={() =>
                      handleContaCorrentePFSubmit(
                        buildFixedTestFormData(cardAmbiente[activeCatalog.id])
                      )
                    }
                    disabled={loading}
                  >
                    {loading ? 'Processando...' : 'Executar fluxo de teste'}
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

        {result?.maRequest?.requestPayload && (
          <section className="results-card">
            <div className="results-header">
              <h2>📄 Payload enviado — Habilitar Conta MA</h2>
            </div>
            <div className="results-body">
              <p>
                Payload efetivamente enviado para o request de Habilitar Conta MA:
              </p>
              <details>
                <summary>Exibir payload JSON</summary>
                <pre
                  style={{
                    marginTop: 12,
                    padding: 16,
                    overflowX: "auto",
                    background: "#f6f7f9",
                    borderRadius: 8,
                    fontSize: 12,
                    lineHeight: 1.5,
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {JSON.stringify(result.maRequest.requestPayload, null, 2)}
                </pre>
              </details>
            </div>
          </section>
        )}

        {result?.artifact && (
          <section className="results-card">
            <div className="results-header">
              <h2>✅ ZIP baixado</h2>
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
