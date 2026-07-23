# portal-tdm2 — Documentação do Projeto (Portal TDM / Catálogos)\r
\r
> Documento de referência para desenvolvimento e manutenção do **portal-tdm2**.\r
> \r
> Este repositório contém um **frontend (Vite/React)** e um **monólito Node** que centraliza rotas de API (backend/gateway) e chamadas ao **Portal TDM (CA Test Data Manager)**.\r
\r
---\r
\r
## Sumário\r
\r
- [1. Visão geral](#1-visão-geral)\r
- [2. Arquitetura e componentes](#2-arquitetura-e-componentes)\r
- [3. Pré-requisitos](#3-pré-requisitos)\r
- [4. Como subir os serviços (dev)](#4-como-subir-os-serviços-dev)\r
- [5. URLs importantes](#5-urls-importantes)\r
- [6. Fluxos e funcionalidades](#6-fluxos-e-funcionalidades)\r
- [7. Configuração (.env)](#7-configuração-env)\r
- [8. Manutenção e troubleshooting](#8-manutenção-e-troubleshooting)\r
- [9. Scripts e ferramentas (tools/)](#9-scripts-e-ferramentas-tools)\r
- [10. Como adicionar um novo catálogo (card)](#10-como-adicionar-um-novo-catálogo-card)\r
\r
---\r
\r
## 1. Visão geral\r
\r
O **portal-tdm2** é um portal interno para execução de **catálogos de geração de massa** usando o CA **Test Data Manager (TDM)**.\r
\r
A UI apresenta formulários por catálogo (ex.: *Conta Corrente PF*) e, ao submeter, o portal:\r
\r
1. Obtém as **variáveis do catálogo** pelo TDOD (metadados do formulário)\r
2. Resolve **LOVs dependentes** (dropdowns dinâmicos) via TDOD\r
3. Faz validações (quando aplicável)\r
4. Envia um **request de geração** ao serviço de DataFlow/Requests do TDM\r
\r
---\r
\r
## 2. Arquitetura e componentes\r
\r
Estrutura relevante do repositório:\r
\r
- `frontend/`\r
  - App Vite/React\r
  - Consome rotas `/gw/...` e/ou `/api/...` (via proxy do Vite)\r
  - Pastas principais:\r
    - `frontend/src/` — código da UI\r
    - `frontend/src/tdod/` — integração com TDOD (variáveis/LOVs)\r
    - `frontend/gateway/` — gateway Node opcional (quando usado separadamente)\r
\r
- `monolith/`\r
  - `monolith/server.js` — **servidor Node** que expõe:\r
    - `http://localhost:3001/api/...` (APIs backend)\r
    - `http://localhost:3001/gw/...` (rotas gateway para TDM)\r
  - Responsável por agregar e encaminhar chamadas para o TDM, evitando problemas de CORS e centralizando autenticação/log.\r
\r
- `backend/`\r
  - Componentes auxiliares/legado (se aplicável no seu ambiente)\r
\r
- `tools/`\r
  - Scripts utilitários de diagnóstico/investigação de TDOD/Requests\r
\r
---\r
\r
## 3. Pré-requisitos\r
\r
- **Node.js** instalado (recomendado versão LTS)\r
- **npm**\r
- Acesso de rede ao TDM (ex.: `https://10.198.2.185:8443`)\r
- Credenciais e/ou token válidos para o TDM\r
\r
---\r
\r
## 4. Como subir os serviços (dev)\r
\r
> Em desenvolvimento usamos 2 processos:\r
> - **Monólito** (API agregadora) na porta **3001**\r
> - **Frontend** (Vite) na porta **5173**\r
\r
### 4.1 Subir o monólito (porta 3001)\r
\r
No diretório raiz do repo:\r
\r
```bat\r
set PORT=3001&& node monolith\\server.js\r
```\r
\r
Saída esperada:\r
\r
- `Monolith rodando em http://localhost:3001`\r
- `APIs backend em http://localhost:3001/api/...`\r
- `APIs gateway em http://localhost:3001/gw/...`\r
\r
### 4.2 Subir o frontend (porta 5173)\r
\r
Em outro terminal, no diretório raiz:\r
\r
```bat\r
cd frontend && npm install\r
cd frontend && npm run dev -- --host 0.0.0.0 --port 5173\r
```\r
\r
Saída esperada (exemplo):\r
\r
- `Local:   http://localhost:5173/`\r
- `Network: http://192.168.x.y:5173/`\r
\r
> Observação: o `--host 0.0.0.0` é importante para abrir pelo IP na rede.\r
\r
### 4.3 Parar/Reiniciar do zero (hard reset)\r
\r
Se precisar garantir que não há Vite/Node antigos rodando:\r
\r
```bat\r
taskkill /IM node.exe /F\r
```\r
\r
Depois suba novamente o monólito e o frontend.\r
\r
---\r
\r
## 5. URLs importantes\r
\r
### 5.1 Frontend (Portal)\r
\r
- Local (na própria máquina):\r
  - `http://localhost:5173/`\r
\r
- Pela rede (outros dispositivos / acesso via IP):\r
  - `http://SEU_IP:5173/` (ex.: `http://192.168.15.17:5173/`)\r
\r
### 5.2 Monólito (APIs)\r
\r
- Base:\r
  - `http://localhost:3001/`\r
\r
- Rotas:\r
  - `http://localhost:3001/api/...`\r
  - `http://localhost:3001/gw/...`\r
\r
> Importante: você **não abre** `3001` para “ver o portal”. A porta 3001 é para APIs.\r
\r
---\r
\r
## 6. Fluxos e funcionalidades\r
\r
### 6.1 Carregar variáveis do catálogo (TDOD)\r
\r
O frontend busca as variáveis do catálogo via TDOD:\r
\r
- `GET /gw/api/tdod/projects/{projectId}/versions/{versionId}/levels/{levelId}/variables`\r
\r
No código:\r
- `frontend/src/tdod/tdodApi.js` → `getCcpfVariables()`\r
\r
Quando o gateway/TDM não está disponível, existe fallback estático no `catch` para manter o formulário funcional.\r
\r
### 6.2 Resolver LOVs dependentes (combos dinâmicos)\r
\r
Alguns campos (ex.: **Segmento**) são listas dinâmicas via SQL/exec no TDM.\r
\r
O portal resolve via:\r
\r
- `POST /gw/api/tdod/.../variableResolveDependents?changedVariable=...&changedVariableValue=...`\r
- Body: `variablesState` (estado completo das variáveis)\r
\r
No código:\r
- `frontend/src/tdod/tdodApi.js` → `resolveCcpfDependents()` / `getCcpfDropdownOptions()`\r
\r
### 6.3 Validação múltipla\r
\r
Quando aplicável:\r
\r
- `POST /gw/api/tdod/.../variablesMultipleVerification`\r
\r
No código:\r
- `frontend/src/tdod/tdodApi.js` → `verifyCcpfMultiple()`\r
\r
### 6.4 Submissão de request (geração de massa)\r
\r
Na submissão, o portal monta um payload e envia para o TDM DataFlow/Requests (via monólito/gateway).\r
\r
Nos logs do monólito, você verá chamadas do tipo:\r
\r
- `POST https://.../TDMDataFlowService/api/ca/v1/requests`\r
\r
O payload inclui:\r
- `dataDesign.projectID / versionID`\r
- `publishJobs[]` com `levelID`, `vtfnodeID`, `publishVariables[]`, etc.\r
\r
---\r
\r
## 7. Configuração (.env)\r
\r
O acesso ao TDM é configurado via:\r
\r
- `frontend/gateway/.env`\r
\r
Exemplo (valores ilustrativos):\r
\r
```env\r
TDM_BASE_URL=https://10.198.2.185:8443\r
TDM_USERNAME=seu_usuario\r
TDM_PASSWORD=sua_senha\r
TDM_BEARER_TOKEN=seu_token_jwt\r
```\r
\r
Observações:\r
- Em ambiente corporativo pode haver certificado interno; os scripts em `tools/` e alguns componentes do gateway podem usar `rejectUnauthorized=false` apenas para dev.\r
- Evite commitar tokens/senhas em repositórios públicos.\r
\r
---\r
\r
## 8. Manutenção e troubleshooting\r
\r
### 8.1 Não aparece atualização do portal\r
\r
- Se estiver em `http://SEU_IP:5173`, faça:\r
  - **Ctrl+F5** (hard reload)\r
  - ou teste em **janela anônima**\r
\r
### 8.2 Erros de “ECONNREFUSED” nas chamadas /gw ou /api\r
\r
Causa comum: monólito não está rodando.\r
\r
- Garanta que o monólito está ativo:\r
  - `http://localhost:3001/`\r
\r
### 8.3 Dropdown dinâmico não carrega (LOV)\r
\r
Causas típicas:\r
- Payload incompleto em `variableResolveDependents`\r
- `changedVariableValue` em formato inesperado (portal usa `+-+` para espaços)\r
- Token inválido/expirado\r
- Problema no TDM resolvendo a listDefinition (mensagem “Error resolving list definition”)\r
\r
Ação recomendada:\r
- Usar scripts em `tools/` para reproduzir chamadas fora da UI e inspecionar respostas.\r
\r
### 8.4 Reiniciar tudo\r
\r
```bat\r
taskkill /IM node.exe /F\r
```\r
\r
Subir monólito e frontend novamente.\r
\r
---\r
\r
## 9. Scripts e ferramentas (tools/)\r
\r
### 9.1 `tools/tdm-tdod-probe.mjs`\r
\r
Objetivo: investigar variáveis do TDOD e tentar resolver opções/LOVs.\r
\r
Uso:\r
\r
```bat\r
node tools\\tdm-tdod-probe.mjs 2476 2477 3309\r
```\r
\r
### 9.2 `tools/tdm-segmentos-test.mjs`\r
\r
Objetivo: testar especificamente a obtenção de opções do campo de segmento (p_SegmentoContaCorretePF) via TDOD.\r
\r
Uso:\r
\r
```bat\r
node tools\\tdm-segmentos-test.mjs\r
```\r
\r
Artefatos gerados:\r
- `tmp/segmentos-tdm-raw-response.json`\r
- `tmp/segmentos-tdm.json`\r
\r
---\r
\r
## 10. Como adicionar um novo catálogo (card)\r
\r
Procedimento recomendado:\r
\r
1) Identificar o catálogo no TDM e obter:\r
   - `projectId`, `versionId`, `levelId`\r
   - `vtfnodeID` (para o request de geração)\r
\r
2) Implementar integração TDOD equivalente (padrão do `tdodApi.js`):\r
   - `getVariables()`\r
   - `resolveDependents()`\r
   - `getDropdownOptions()`\r
   - `verifyMultiple()`\r
\r
3) Implementar o formulário no frontend (ex.: um componente por catálogo)\r
\r
4) Implementar o submit para o endpoint de requests (DataFlow) via monólito\r
\r
5) Criar um script de teste em `tools/` para validar:\r
   - LOVs dependentes\r
   - payload do request\r
\r
---\r
\r
## Contato / suporte\r
\r
- Time responsável: (preencher)\r
- Jira/Board: (preencher)\r
