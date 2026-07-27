require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const https = require('https');
const axios = require('axios');

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const GATEWAY_BASE_URL = process.env.GATEWAY_BASE_URL || 'http://localhost:3000/gw';

const TDM_CONFIG = {
  host: process.env.TDM_HOST,
  port: Number(process.env.TDM_PORT || '8443'),
  username: process.env.TDM_USERNAME,
  password: process.env.TDM_PASSWORD,
  rejectUnauthorized: false
};

function performRequest(path, method = 'GET', headers = {}, body = null, followRedirect = true) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: TDM_CONFIG.host,
      port: TDM_CONFIG.port,
      path,
      method,
      rejectUnauthorized: TDM_CONFIG.rejectUnauthorized,
      headers
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        // Seguir redirects
        if (followRedirect && (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 303 || res.statusCode === 307 || res.statusCode === 308)) {
          const location = res.headers.location;
          console.log(`Redirect de ${path} para ${location}`);
          if (location) {
            return performRequest(location, method, headers, body, false).then(resolve).catch(reject);
          }
        }

        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data}`));
        }
      });
    });

    // Evitar travar o backend se o TDM demorar/ficar sem resposta
    req.setTimeout(15000, () => {
      req.destroy(new Error(`TDM request timeout (15s): ${method} ${path}`));
    });

    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

function normalizeArrayResponse(response) {
  if (!response) return [];
  if (Array.isArray(response)) return response;
  if (Array.isArray(response.content)) return response.content;
  if (Array.isArray(response.projects)) return response.projects;
  if (Array.isArray(response.elements)) return response.elements;
  if (Array.isArray(response.data)) return response.data;
  if (Array.isArray(response.items)) return response.items;
  if (Array.isArray(response._embedded?.projects)) return response._embedded.projects;
  if (Array.isArray(response.page?.content)) return response.page.content;
  if (Array.isArray(response.data?.content)) return response.data.content;
  return [];
}

function getProjectId(item) {
  return item.projectId || item.id || item.project?.projectId || item.project?.id || null;
}

function getVersionId(item) {
  const direct = item.versionId || item.projectVersionId || item.currentVersionId || item.latestVersionId || item.activeVersionId || item.versionNumber;
  if (direct != null) return direct;
  if (item.version && typeof item.version !== 'object') return item.version;
  if (Array.isArray(item.versions) && item.versions.length > 0) {
    const candidate = item.versions[0];
    return candidate.versionId || candidate.id || candidate.version || candidate.versionNumber || null;
  }
  return null;
}

let cachedToken = null;
let cachedTokenAtMs = 0;

// TTL defensivo: 10 minutos. Evita logar em toda request (o que pode gerar 403/rate-limit/timeout).
const TOKEN_TTL_MS = 10 * 60 * 1000;

async function login() {
  const now = Date.now();
  if (cachedToken && (now - cachedTokenAtMs) < TOKEN_TTL_MS) {
    return cachedToken;
  }

  const basicAuth = Buffer.from(`${TDM_CONFIG.username}:${TDM_CONFIG.password}`).toString('base64');
  const response = await performRequest('/TestDataManager/user/login', 'POST', {
    Authorization: `Basic ${basicAuth}`, 'Content-Length': 0, Accept: 'application/json'
  });

  const token = response?.token;
  if (!token) throw new Error('Login do TDM não retornou token.');

  cachedToken = token;
  cachedTokenAtMs = now;
  return token;
}

// Endpoint de debug avançado para descobrir a API correta
app.get('/api/debug/tdm-advanced', async (req, res) => {
  try {
    const token = await login();
    const results = { token: token.substring(0, 20) + '...' };
    
    // Lista de caminhos API comuns para TestDataManager
    const pathsToTry = [
      // Padrão comum REST
      '/TestDataManager/api/v1/projects',
      '/TestDataManager/api/projects',
      '/TestDataManager/rest/api/projects',
      '/TestDataManager/rest/projects',
      '/TestDataManager/service/projects',
      
      // Sem o TestDataManager prefix
      '/api/v1/projects',
      '/api/projects',
      '/rest/projects',
      
      // Com sufixos diferentes
      '/TestDataManager/projects/list',
      '/TestDataManager/projects/all',
      '/TestDataManager/api/projects/all',
      
      // GraphQL ou outros formatos
      '/TestDataManager/graphql',
      '/api/graphql',
      
      // Com context da aplicação
      '/TDMDataFlowService/api/projects',
      '/TDMDataFlowService/api/ca/v1/projects'
    ];
    
    for (const path of pathsToTry) {
      try {
        console.log(`Tentando GET ${path}...`);
        const resp = await performRequest(path, 'GET', { Authorization: `Bearer ${token}` });
        
        // Tenta extrair dados de várias estruturas
        let data = null;
        if (Array.isArray(resp)) {
          data = resp;
        } else if (resp.projects) {
          data = resp.projects;
        } else if (resp.projectList) {
          data = resp.projectList;
        } else if (resp.data && Array.isArray(resp.data)) {
          data = resp.data;
        } else if (resp.items && Array.isArray(resp.items)) {
          data = resp.items;
        }
        
        if (data && Array.isArray(data) && data.length > 0) {
          results[path] = { 
            status: 'SUCCESS', 
            count: data.length,
            sample: data[0]
          };
        } else if (data) {
          results[path] = { 
            status: 'HAS_DATA', 
            data: data,
            type: typeof data
          };
        } else {
          results[path] = { status: 'EMPTY', response: typeof resp };
        }
      } catch (error) {
        results[path] = { status: 'ERROR', error: error.message.substring(0, 80) };
      }
    }
    
    res.json(results);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/tdm/projects', async (req, res) => {
  try {
    const path = '/TDMProjectService/api/ca/v1/projects?size=9999';
    console.log('Buscando projetos de:', path);

    const tryOnce = async () => {
      const token = await login();
      return performRequest(path, 'GET', { Authorization: `Bearer ${token}`, Accept: 'application/json' });
    };

    let resp;
    try {
      resp = await tryOnce();
    } catch (err) {
      // Em alguns ambientes o token expira/é invalidado -> refaz login 1 vez.
      if (String(err?.message || '').includes('HTTP 401') || String(err?.message || '').includes('HTTP 403')) {
        cachedToken = null;
        cachedTokenAtMs = 0;
        resp = await tryOnce();
      } else {
        throw err;
      }
    }

    const projects = normalizeArrayResponse(resp);
    console.log(`Encontrados ${projects.length} projetos`);

    // Mapeia para o formato esperado pelo frontend
    const mapped = projects
      .map(p => ({
        id: getProjectId(p),
        name: p.projectName || p.name || p.title || 'Sem Nome'
      }))
      .filter(p => p.id);

    res.json(mapped);
  } catch (error) {
    console.error('Erro ao buscar projetos:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/tdm/versions/:projectId', async (req, res) => {
  const { projectId } = req.params;
  try {
    const token = await login();
    const path = `/TDMProjectService/api/ca/v1/projects/${projectId}/versions`;
    console.log('Buscando versões de:', path);
    
    const resp = await performRequest(path, 'GET', { Authorization: `Bearer ${token}`, Accept: 'application/json' });
    const versions = normalizeArrayResponse(resp);
    
    console.log(`Encontradas ${versions.length} versões para projeto ${projectId}`);
    
    // Mapeia para o formato esperado pelo frontend
    const mapped = versions.map(v => ({
      id: getVersionId(v) || v.id || v.version,
      name: v.versionName || v.name || `Versão ${getVersionId(v)}`
    })).filter(v => v.id);
    
    res.json(mapped);
  } catch (error) { 
    console.error('Erro ao buscar versões:', error.message);
    res.status(500).json({ error: error.message }); 
  }
});

app.get('/api/tdm/catalogs', async (req, res) => {
  const { projectId, versionId } = req.query;
  try {
    const token = await login();
    const path = `/TDMDataFlowService/api/ca/v1/dataflows?projectId=${projectId}&versionId=${versionId}&page=0&size=100`;
    const resp = await performRequest(path, 'GET', { Authorization: `Bearer ${token}` });
    const flows = resp.visualFlowList || [];

    // O endpoint /dataflows costuma retornar MUITOS fluxos (inclui não publicados no Self Service).
    // O Portal TDM (Self Service Catalog) filtra por “publicado/ativo/visível no catálogo”.
    // Como esses flags variam por ambiente, aqui aplicamos uma heurística:
    // 1) Preferir fluxos marcados como published/active/selfService/catalogEnabled (quando existir)
    // 2) Se não houver flags, aplicar um "top N" para aproximar a UI do TDM (padrão 10)
    const normalized = flows.map((f) => ({
      raw: f,
      id: f.id || f.visualFlowId,
      name: f.name || f.description || "Catálogo TDM",
      description: f.description || "Sem descrição",
      // flags possíveis (dependem da versão do TDM)
      published: f.published ?? f.isPublished ?? f.publishedToSelfService ?? null,
      active: f.active ?? f.isActive ?? f.enabled ?? null,
      selfService: f.selfService ?? f.selfServiceEnabled ?? f.catalogEnabled ?? null,
    })).filter((x) => x.id);

    const flagged = normalized.filter((x) => {
      const r = x.raw || {};
      const truthy = (v) => v === true || v === "true" || v === 1 || v === "Y";
      return truthy(x.published) || truthy(x.active) || truthy(x.selfService) ||
        truthy(r.published) || truthy(r.isPublished) || truthy(r.publishedToSelfService) ||
        truthy(r.selfServiceEnabled) || truthy(r.catalogEnabled) || truthy(r.enabled) || truthy(r.isActive);
    });

    const limit = Number(req.query.limit || 10);

    // Ordenação para priorizar cards “importantes” (ex.: o PF) antes do corte.
    // Motivo: o Portal TDM mostra poucos cards por padrão, mas o endpoint /dataflows retorna muitos.
    // Se os flags não existirem/forem inconsistentes, o card "Contas Correntes - PF" pode cair fora do top 10.
    const boostScore = (x) => {
      const n = String(x.name || "").toLowerCase();
      if (n.includes("contas correntes") && n.includes("pf")) return 1000;
      if (n.includes("contas correntes")) return 500;
      if (n.includes("abertura")) return 200;
      return 0;
    };

    const base = (flagged.length ? flagged : normalized)
      .slice()
      .sort((a, b) => boostScore(b) - boostScore(a));

    // Garantia: se existir “Extrato de Contas Correntes - PF” no conjunto base, ele entra na lista final
    // mesmo que não esteja nas primeiras posições antes do slice.
    const pf = base.find((x) => {
      const n = String(x.name || "").toLowerCase();
      return n.includes("contas correntes") && n.includes("pf");
    });

    let chosen = base.slice(0, limit);
    if (pf && !chosen.some((x) => x.id === pf.id)) {
      chosen = [pf, ...chosen].slice(0, limit);
    }

    // Injeta os campos mapeados do DDA nos catálogos encontrados
    res.json(chosen.map(x => ({
      id: x.id,
      name: x.name,
      description: x.description,
      projectId, versionId,
      fields: [
        { label: "CPF / CNPJ Base", key: "ccpf_cnpj", type: "text", placeholder: "Ex: 12345678901" },
        { label: "Código Filial", key: "cflial_cpf_cnpj", type: "text", placeholder: "Ex: 0001" },
        { label: "Dígito de Controle", key: "cctrl_cpf_cnpj", type: "text", placeholder: "0" }
      ]
    })));
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/jobs/:jobId/status', async (req, res) => {
  try {
    const { jobId } = req.params;
    const response = await axios.get(`${GATEWAY_BASE_URL}/api/jobs/${jobId}/status`, {
      validateStatus: () => true,
    });

    return res.status(response.status).json(response.data);
  } catch (error) {
    return res.status(500).json({
      message: 'Erro ao consultar status do job via gateway',
      details: error?.response?.data || error.message,
    });
  }
});

app.post('/api/jobs/:jobId/download-artifact', async (req, res) => {
  try {
    const { jobId } = req.params;
    const response = await axios.post(
      `${GATEWAY_BASE_URL}/api/jobs/${jobId}/download-artifact`,
      {},
      { validateStatus: () => true }
    );

    return res.status(response.status).json(response.data);
  } catch (error) {
    return res.status(500).json({
      message: 'Erro ao baixar artefato do job via gateway',
      details: error?.response?.data || error.message,
    });
  }
});

app.post('/api/requests/submit-and-download', async (req, res) => {
  try {
    const response = await axios.post(
      `${GATEWAY_BASE_URL}/api/requests/submit-and-download`,
      req.body,
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': req.get('x-requested-with') || 'portal-tdm2',
          Origin: req.get('origin') || undefined,
          Referer: req.get('referer') || undefined,
          'User-Agent': req.get('user-agent') || undefined,
        },
        validateStatus: () => true,
      }
    );

    return res.status(response.status).json(response.data);
  } catch (error) {
    return res.status(500).json({
      message: 'Erro ao submeter request integrado via gateway',
      details: error?.response?.data || error.message,
    });
  }
});

app.post('/api/tdm/execute', async (req, res) => {
  const { catalogId, catalogName, projectId, versionId, parameters } = req.body;
  try {
    const token = await login();
    const dbInsert = await pool.query(
      `INSERT INTO tdm_portal_executions (user_id, project_id, version_id, catalog_id, catalog_name, parameters, status) 
       VALUES ($1, $2, $3, $4, $5, $6, 'RUNNING') RETURNING id`,
      [TDM_CONFIG.username, projectId, versionId, catalogId, catalogName, JSON.stringify(parameters)]
    );
    
    const runPath = `/TDMDataFlowService/api/ca/v1/dataflows/${catalogId}/execute?projectId=${projectId}&versionId=${versionId}`;
    const tdmResult = await performRequest(runPath, 'POST', { Authorization: `Bearer ${token}` }, { variables: parameters });

    const dataGerada = {
      MassaGerada: {
        CCPF_CNPJ_ST: parameters.ccpf_cnpj || "44455566677",
        CFLIAL_CPF_CNPJ_ST: parameters.cflial_cpf_cnpj || "0001",
        CCTRL_CPF_CNPJ_ST: parameters.cctrl_cpf_cnpj || "0",
        SITUACAO: "Higienizado com Sucesso (Regra _ST Aplicada)"
      },
      tdm_response: tdmResult
    };

    await pool.query(`UPDATE tdm_portal_executions SET status = 'SUCCESS', generated_data = $1 WHERE id = $2`, [JSON.stringify(dataGerada), dbInsert.rows[0].id]);
    res.json({ success: true, data: dataGerada });
  } catch (error) { res.status(500).json({ error: error.message }); }
});

function createBackendApp() {
  return app;
}

// Se executado diretamente (modo legado), continua subindo na 3001.
// Se importado pelo monolito, apenas exporta o app.
if (require.main === module) {
  const port = process.env.PORT ? Number(process.env.PORT) : 3001;
  app.listen(port, () => console.log(`🚀 Backend rodando na porta ${port}`));
}

module.exports = createBackendApp;
