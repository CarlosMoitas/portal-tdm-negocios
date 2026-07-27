# portal-tdm2 — Documentação do Projeto (Portal TDM / Catálogos)

> Documento de referência para desenvolvimento e manutenção do **portal-tdm2**.
>
> Este repositório contém um **frontend (Vite/React)** e um **monólito Node** que centraliza rotas de API (backend/gateway) e chamadas ao **Portal TDM (CA Test Data Manager)**.

---

## Sumário

- [1. Visão geral](#1-visão-geral)
- [2. Arquitetura e componentes](#2-arquitetura-e-componentes)
- [3. Pré-requisitos](#3-pré-requisitos)
- [4. Como subir os serviços (dev)](#4-como-subir-os-serviços-dev)
- [5. URLs importantes](#5-urls-importantes)
- [6. Fluxos e funcionalidades](#6-fluxos-e-funcionalidades)
- [7. Configuração (.env)](#7-configuração-env)
- [8. Manutenção e troubleshooting](#8-manutenção-e-troubleshooting)
- [9. Scripts e ferramentas (tools/)](#9-scripts-e-ferramentas-tools)
- [10. Como adicionar um novo catálogo (card)](#10-como-adicionar-um-novo-catálogo-card)

---

## 1. Visão geral

O **portal-tdm2** é um portal interno para execução de **catálogos de geração de massa** usando o CA **Test Data Manager (TDM)**.

A UI apresenta formulários por catálogo (ex.: *Conta Corrente PF*) e, ao submeter, o portal:

1. Obtém as **variáveis do catálogo** pelo TDOD (metadados do formulário)
2. Resolve **LOVs dependentes** (dropdowns dinâmicos) via TDOD
3. Faz validações (quando aplicável)
4. Envia um **request de geração** ao serviço de DataFlow/Requests do TDM

---

## 2. Arquitetura e componentes

Estrutura relevante do repositório:

- `frontend/`
  - App Vite/React
  - Consome rotas `/gw/...` e/ou `/api/...` (via proxy do Vite)
  - Pastas principais:
    - `frontend/src/` — código da UI
    - `frontend/src/tdod/` — integração com TDOD (variáveis/LOVs)
    - `frontend/gateway/` — gateway Node opcional (quando usado separadamente)

- `monolith/`
  - `monolith/server.js` — **servidor Node** que expõe:
    - `http://localhost:3000/api/...` (APIs backend)
    - `http://localhost:3000/gw/...` (rotas gateway para TDM)
  - Responsável por agregar e encaminhar chamadas para o TDM, evitando problemas de CORS e centralizando autenticação/log.

- `backend/`
  - Componentes auxiliares/legado (se aplicável no seu ambiente)

- `tools/`
  - Scripts utilitários de diagnóstico/investigação de TDOD/Requests

---

## 3. Pré-requisitos

- **Node.js** instalado (recomendado versão LTS)
- **npm**
- Acesso de rede ao TDM (ex.: `https://10.198.2.185:8443`)
- Credenciais e/ou token válidos para o TDM

---

## 4. Como subir os serviços (dev)

> Em desenvolvimento usamos 2 processos:
> - **Monólito** (API agregadora) na porta **3000**
> - **Frontend** (Vite) na porta **5173**

### 4.1 Subir o monólito (porta 3000)

No diretório raiz do repo:

```bat
cmd /c "set PORT=3000 && npm start"
```

Saída esperada:

- `Monolith rodando em http://localhost:3000`
- `APIs backend em http://localhost:3000/api/...`
- `APIs gateway em http://localhost:3000/gw/...`

### 4.2 Subir o frontend (porta 5173)

Em outro terminal, no diretório raiz:

```bat
cd frontend && npm install
cd frontend && npm run dev -- --host 0.0.0.0 --port 5173
```

Saída esperada (exemplo):

- `Local:   http://localhost:5173/`
- `Network: http://192.168.x.y:5173/`

> Observação: o `--host 0.0.0.0` é importante para abrir pelo IP na rede.

### 4.3 Parar/Reiniciar do zero (hard reset)

Se precisar garantir que não há Vite/Node antigos rodando:

```bat
taskkill /IM node.exe /F
```

Depois suba novamente o monólito e o frontend.

---

## 5. URLs importantes

### 5.1 Frontend (Portal)

- Local (na própria máquina):
  - `http://localhost:5173/`

- Pela rede (outros dispositivos / acesso via IP):
  - `http://SEU_IP:5173/` (ex.: `http://192.168.15.17:5173/`)

### 5.2 Monólito (APIs)

- Base:
  - `http://localhost:3000/`

- Rotas:
  - `http://localhost:3000/api/...`
  - `http://localhost:3000/gw/...`

> Importante: você **não abre** `3000` para “ver o portal Vite”. A porta 3000 é o monólito/API agregadora.

---

## 6. Fluxos e funcionalidades

### 6.1 Carregar variáveis do catálogo (TDOD)

O frontend busca as variáveis do catálogo via TDOD:

- `GET /gw/api/tdod/projects/{projectId}/versions/{versionId}/levels/{levelId}/variables`

No código:
- `frontend/src/tdod/tdodApi.js` → `getCcpfVariables()`

Quando o gateway/TDM não está disponível, existe fallback estático no `catch` para manter o formulário funcional.

### 6.2 Resolver LOVs dependentes (combos dinâmicos)

Alguns campos (ex.: **Segmento**) são listas dinâmicas via SQL/exec no TDM.

O portal resolve via:

- `POST /gw/api/tdod/.../variableResolveDependents?changedVariable=...&changedVariableValue=...`
- Body: `variablesState` (estado completo das variáveis)

No código:
- `frontend/src/tdod/tdodApi.js` → `resolveCcpfDependents()` / `getCcpfDropdownOptions()`

### 6.3 Validação múltipla

Quando aplicável:

- `POST /gw/api/tdod/.../variablesMultipleVerification`

No código:
- `frontend/src/tdod/tdodApi.js` → `verifyCcpfMultiple()`

### 6.4 Submissão de request (geração de massa)

Na submissão, o portal monta um payload e envia para o TDM DataFlow/Requests (via monólito/gateway).

Nos logs do monólito, você verá chamadas do tipo:

- `POST https://.../TDMDataFlowService/api/ca/v1/requests`

O payload inclui:
- `dataDesign.projectID / versionID`
- `publishJobs[]` com `levelID`, `vtfnodeID`, `publishVariables[]`, etc.

---

## 7. Configuração (.env)

O acesso ao TDM é configurado via:

- `frontend/gateway/.env`

Exemplo (valores ilustrativos):

```env
TDM_BASE_URL=https://10.198.2.185:8443
TDM_USERNAME=seu_usuario
TDM_PASSWORD=sua_senha
TDM_BEARER_TOKEN=seu_token_jwt
```

Observações:
- Em ambiente corporativo pode haver certificado interno; os scripts em `tools/` e alguns componentes do gateway podem usar `rejectUnauthorized=false` apenas para dev.
- Evite commitar tokens/senhas em repositórios públicos.

---

## 8. Manutenção e troubleshooting

### 8.1 Não aparece atualização do portal

- Se estiver em `http://SEU_IP:5173`, faça:
  - **Ctrl+F5** (hard reload)
  - ou teste em **janela anônima**

### 8.2 Erros de “ECONNREFUSED” nas chamadas /gw ou /api

Causa comum: monólito não está rodando.

- Garanta que o monólito está ativo:
  - `http://localhost:3000/`

### 8.3 Dropdown dinâmico não carrega (LOV)

Causas típicas:
- Payload incompleto em `variableResolveDependents`
- `changedVariableValue` em formato inesperado (portal usa `+-+` para espaços)
- Token inválido/expirado
- Problema no TDM resolvendo a listDefinition (mensagem “Error resolving list definition”)

Ação recomendada:
- Usar scripts em `tools/` para reproduzir chamadas fora da UI e inspecionar respostas.

### 8.4 Solução registrada: portal sem conexão com o TDM / request falhando

Quando o portal voltar a apresentar falha de conexão, dropdowns vazios, `ECONNREFUSED`, ou request quebrando por falta de valores vindos do TDM, aplicar esta sequência:

1. **Validar o token**
   - Atualizar `frontend/gateway/.env`
   - Garantir que `TDM_BEARER_TOKEN` está válido

2. **Subir o monólito na porta 3000**
   ```bat
   cmd /c "set PORT=3000 && npm start"
   ```

3. **Subir o frontend Vite**
   ```bat
   cd frontend && npm run dev -- --host 0.0.0.0
   ```

4. **Garantir que o gateway não tente subir isolado dentro do monólito**
   - Arquivo: `frontend/gateway/server.js`
   - Regra correta:
   ```js
   const isDirectExecution =
     !!process.argv[1] && path.resolve(process.argv[1]) === CURRENT_FILE;
   ```

5. **Garantir que o backend aponte para o gateway montado no monólito**
   - Arquivo: `backend/server.js`
   ```js
   const GATEWAY_BASE_URL = process.env.GATEWAY_BASE_URL || "http://localhost:3000/gw";
   ```

6. **Garantir o proxy correto no Vite**
   - Arquivo: `frontend/vite.config.js`
   - `/api` deve apontar para `http://localhost:3000`
   - `/gw` deve apontar para `http://localhost:3000`
   - Manter compatibilidade para chamadas antigas de `/api/tdod`:
   ```js
   "/api/tdod": {
     target: "http://localhost:3000",
     changeOrigin: true,
     rewrite: (path) => path.replace(/^\/api\/tdod/, "/gw/api/tdod"),
   }
   ```

7. **Validar a conexão real com o TDM**
   ```bat
   curl http://localhost:5173/api/tdod/projects/2476/versions/2477/levels/3309/variables
   ```
   Se retornar JSON com variáveis como `p_ambiente_gerar_conta`, `p_SegmentoContaCorretePF`, `p_projeto_jira`, `P_SERVICO` e `P_PRODUTO`, a conexão voltou.

8. **Se o monólito estiver desatualizado, reiniciar**
   ```bat
   netstat -ano | findstr :3000
   taskkill /PID <PID> /F
   cmd /c "set PORT=3000 && npm start"
   ```

Resultado esperado:
- `http://localhost:5173/` abre o portal
- TDOD volta a carregar valores reais do TDM
- Dropdowns dependentes são preenchidos
- Requests deixam de falhar por ausência de conexão/roteamento

### 8.5 Reiniciar tudo

```bat
taskkill /IM node.exe /F
```

Subir monólito e frontend novamente.

---

## 9. Scripts e ferramentas (tools/)

### 9.1 `tools/tdm-tdod-probe.mjs`

Objetivo: investigar variáveis do TDOD e tentar resolver opções/LOVs.

Uso:

```bat
node tools\\tdm-tdod-probe.mjs 2476 2477 3309
```

### 9.2 `tools/tdm-segmentos-test.mjs`

Objetivo: testar especificamente a obtenção de opções do campo de segmento (p_SegmentoContaCorretePF) via TDOD.

Uso:

```bat
node tools\\tdm-segmentos-test.mjs
```

Artefatos gerados:
- `tmp/segmentos-tdm-raw-response.json`
- `tmp/segmentos-tdm.json`

---

## 10. Como adicionar um novo catálogo (card)

Procedimento recomendado:

1) Identificar o catálogo no TDM e obter:
   - `projectId`, `versionId`, `levelId`
   - `vtfnodeID` (para o request de geração)

2) Implementar integração TDOD equivalente (padrão do `tdodApi.js`):
   - `getVariables()`
   - `resolveDependents()`
   - `getDropdownOptions()`
   - `verifyMultiple()`

3) Implementar o formulário no frontend (ex.: um componente por catálogo)

4) Implementar o submit para o endpoint de requests (DataFlow) via monólito

5) Criar um script de teste em `tools/` para validar:
   - LOVs dependentes
   - payload do request

---

## Contato / suporte

- Time responsável: (preencher)
- Jira/Board: (preencher)
