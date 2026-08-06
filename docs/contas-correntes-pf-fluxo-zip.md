# Contas Correntes - PF — execução, download do ZIP e captura da nova conta

## 1. Objetivo e escopo

Este documento descreve o fluxo atual do card **Contas Correntes - PF** no Portal TDM Negócios, desde o preenchimento do formulário até a obtenção da agência e da nova conta criada a partir do artefato `.zip` retornado pelo Broadcom CA TDM.

O escopo termina quando o portal captura os dados presentes no arquivo interno:

```text
Action_38_1_Workflow.log
```

As etapas posteriores de **Habilitar Conta MA** e **Débito Automático** não fazem parte deste documento.

---

## 2. Resultado esperado

Ao concluir corretamente o fluxo, o gateway deve retornar informações equivalentes a:

```json
{
  "success": true,
  "requestedJobId": 2411909,
  "childJobId": 2411910,
  "effectiveJobId": 2411910,
  "parentStatus": "Completed",
  "childStatus": "Completed",
  "savedZipFile": "job/job-2411909.zip",
  "effectiveSavedZipFile": "job/job-2411910.zip",
  "extractedContaInfo": {
    "found": true,
    "targetFile": "Action_38_1_Workflow.log",
    "agencia": "3995",
    "conta": "532499"
  }
}
```

O número de job e os valores de agência/conta variam a cada execução.

---

## 3. Componentes envolvidos

| Componente | Responsabilidade |
| --- | --- |
| `frontend/src/App.jsx` | Inicia o fluxo ao submeter o formulário e exibe status/resultados. |
| `frontend/src/ContaCorrentePFForm.jsx` | Formulário do card Contas Correntes - PF. |
| `frontend/src/builders/ccpfPayloadBuilders.js` | Monta o payload específico de abertura de conta. |
| `frontend/src/services/gatewayApi.js` | Chama o gateway através da rota `/gw`. |
| `frontend/vite.config.js` | Encaminha `/gw` para o monólito na porta `3001` durante o desenvolvimento. |
| `monolith/server.js` | Monta backend e gateway em uma única aplicação Node. |
| `frontend/gateway/server.js` | Autentica no TDM, submete o request, acompanha jobs, baixa e processa o ZIP. |
| Broadcom CA TDM | Cria a conta e disponibiliza o job/artefato. |

---

## 4. Pré-requisitos

### 4.1 Serviços locais

Em desenvolvimento, devem estar ativos:

| Serviço | URL/porta |
| --- | --- |
| Monólito + Gateway | `http://localhost:3001` |
| Frontend Vite | `http://localhost:5173` |
| TDM corporativo | configurado em `TDM_BASE_URL` |

Acesse o portal pelo frontend:

```text
http://localhost:5173
```

### 4.2 Configuração do gateway

Arquivo:

```text
frontend/gateway/.env
```

Variáveis mínimas:

```env
TDM_BASE_URL=https://servidor-tdm:porta
TDM_USERNAME=usuario_de_servico
TDM_PASSWORD=senha_do_usuario_de_servico

# Opcional. Vazio usa Auto-Login com usuário e senha.
TDM_BEARER_TOKEN=
```

#### Autenticação automática

Com `TDM_BEARER_TOKEN` vazio, o gateway:

1. executa login no TDM;
2. recebe um Bearer Token;
3. mantém o token em memória;
4. o reutiliza nas chamadas seguintes;
5. tenta relogar uma vez ao receber `401` ou `403`.

O token manual continua disponível como alternativa operacional: basta preencher `TDM_BEARER_TOKEN` e reiniciar o monólito.

### 4.3 Conectividade

A máquina que executa o portal deve conseguir acessar o host configurado em `TDM_BASE_URL`.

Se ocorrer:

```text
connect ETIMEDOUT <host-do-tdm>
```

a execução não chegará ao TDM. Trata-se de indisponibilidade ou bloqueio de rede, antes da criação de qualquer job.

---

## 5. Como executar pelo portal

1. Abra `http://localhost:5173`.
2. Confirme que o indicador do topo apresenta **Conectado ao gateway/TDM**.
3. No seletor **Projeto**, escolha **Abertura de Contas**.
4. Clique em **Buscar Catálogos**.
5. Abra o card **Contas Correntes - PF**.
6. Preencha os campos obrigatórios, especialmente:
   - ambiente;
   - segmento;
   - agência;
   - CPF;
   - quantidade de contas;
   - projeto JIRA;
   - tipo de dispositivo.
7. Escolha **Now** para execução imediata ou **Schedule** quando aplicável.
8. Clique no botão de envio do formulário.

O portal exibirá o andamento no painel **Status do Job**.

---

## 6. Dados e payload da abertura de conta

O builder usado é:

```text
frontend/src/builders/ccpfPayloadBuilders.js
```

Função:

```js
buildContaCorrentePfPayload(formData)
```

O payload é enviado para:

```http
POST /gw/api/requests/submit-and-download
Content-Type: application/json
```

O gateway encaminha a solicitação ao endpoint TDM:

```http
POST /TDMDataFlowService/api/ca/v1/requests
```

### 6.1 Estrutura importante do payload

A estrutura principal é:

```json
{
  "jobPubParams": {
    "publishJobs": [
      {
        "levelID": 3309,
        "vtfnodeID": "11020",
        "publishVariables": []
      }
    ],
    "globalSourceConnection": "DB204P",
    "globalTargetConnection": "DB204P",
    "jobTitle": "Contas Correntes - PF Data Request"
  },
  "dataDesign": {
    "projectID": 2476,
    "versionID": 2477
  },
  "advancedToggleFlag": true
}
```

Os valores de `configurationId`, conexão e identificação do node podem variar conforme ambiente e tipo de conta selecionados pelo formulário. O frontend deve utilizar o builder, e não montar manualmente um payload paralelo.

---

## 7. Acompanhamento do job

O endpoint de submissão e download executa o acompanhamento no gateway.

### 7.1 Job pai e job filho

O TDM pode retornar:

- um **job pai**: request submetido;
- um **job filho** do tipo `PUBLISH`: execução efetiva que produz o artefato.

O gateway consulta o job por:

```http
GET /TDMJobService/api/ca/v1/jobs/<jobId>
```

A consulta externa equivalente no portal é:

```http
GET /gw/api/jobs/<jobId>/status
```

O fluxo considera concluído quando:

1. o job pai está com `status = Completed`; e
2. se existir job filho aplicável, ele também está `Completed`.

O gateway seleciona preferencialmente um job filho que:

1. seja do tipo `PUBLISH`;
2. esteja `Completed`;
3. possua `artifactLocation`.

Se não houver esse caso ideal, aplica fallbacks para um filho concluído ou para o job pai.

### 7.2 Falhas e timeout

A execução falha quando o job pai ou filho terminar com:

```text
Failed
Cancelled
Canceled
```

O gateway interrompe o fluxo também se exceder o limite de tentativas de polling.

Não prossiga para processamento do ZIP se o job não estiver confirmado como `Completed`.

---

## 8. Download do artefato ZIP

Depois de identificar o job efetivo, o gateway solicita o download ao TDM:

```http
POST /TDMJobService/api/ca/v1/jobs/<effectiveJobId>/actions/downloadArtifact
```

O gateway não entrega o conteúdo binário diretamente para o browser. Ele salva o arquivo localmente.

### 8.1 Local de gravação

Diretório do projeto:

```text
job/
```

Arquivos gravados:

```text
job/job-<jobPai>.zip
job/job-<jobEfetivo>.zip
```

Exemplo:

```text
job/job-2411909.zip
job/job-2411910.zip
```

Quando pai e efetivo são iguais, há somente um arquivo lógico. Quando são diferentes, o mesmo artefato é salvo com ambos os nomes para facilitar rastreio.

### 8.2 Registro de status

O gateway também salva o estado do job pai em:

```text
logs/job-<jobPai>.status.json
```

Esse arquivo ajuda no diagnóstico de jobs que falham, demoram ou não possuem artefato.

---

## 9. Leitura do ZIP e captura da agência/conta

Após salvar o ZIP, o gateway executa a extração por meio da função:

```js
extractContaInfoFromArtifactZip(jobZipPath)
```

A função está em:

```text
frontend/gateway/server.js
```

### 9.1 Arquivo procurado

O gateway procura, em qualquer diretório interno do ZIP, por um arquivo cujo nome termine com:

```text
Action_38_1_Workflow.log
```

Se o arquivo não existir, a resposta contém:

```json
{
  "found": false,
  "reason": "Arquivo Action_38_1_Workflow.log não encontrado dentro do ZIP."
}
```

### 9.2 Linha procurada

Dentro do log, o gateway procura uma linha que contenha simultaneamente:

```text
response.Content:
Agencia
Nova Conta
```

Exemplo de linha válida:

```text
2026-07-29 18:27:52 - response.Content: {"Retorno":"0","Agencia":"3995","Codigo Mensagem":"CTAS0036","Nova Conta":"532499","Mensagem":"OPERACAO REALIZADA COM SUCESSO","Erro":"0"}
```

### 9.3 Expressões usadas para extrair os dados

A captura é baseada nos valores JSON presentes na linha do log:

```text
"Agencia":"<somente-digitos>"
"Nova Conta":"<somente-digitos>"
```

O resultado é retornado como:

```json
{
  "found": true,
  "targetFile": "Action_38_1_Workflow.log",
  "line": "linha original do log",
  "agencia": "3995",
  "conta": "532499",
  "zipPath": "job/job-2411909.zip"
}
```

### 9.4 Regra de sucesso

Para que a extração seja considerada bem-sucedida:

```text
found = true
agencia != vazio
conta != vazio
```

A conta retornada em `extractedContaInfo.conta` é a referência confiável criada pelo TDM e deve ser usada pelas etapas posteriores do processo, quando aplicável.

---

## 10. Resposta do endpoint principal

O endpoint:

```http
POST /gw/api/requests/submit-and-download
```

retorna, entre outras, as propriedades abaixo:

| Propriedade | Descrição |
| --- | --- |
| `success` | Indica sucesso geral da submissão/download. |
| `requestedJobId` | ID do job pai retornado após a submissão. |
| `childJobId` | ID do job filho selecionado, quando houver. |
| `effectiveJobId` | Job efetivamente usado no download. |
| `parentStatus` | Estado final do job pai. |
| `childStatus` | Estado do job filho selecionado. |
| `savedZipFile` | Caminho do ZIP salvo com o ID do job pai. |
| `effectiveSavedZipFile` | Caminho do ZIP salvo com o job efetivo. |
| `sizeBytes` | Tamanho do artefato em bytes. |
| `artifactLocation` | Localização do artefato informada pelo TDM, quando disponível. |
| `extractedContaInfo` | Agência/conta obtidas do `Action_38_1_Workflow.log`. |

---

## 11. Diagnóstico e troubleshooting

### 11.1 Sem conexão com gateway

Sintomas no frontend:

```text
Sem conexão com gateway/TDM
```

Verifique se o monólito está ativo na porta `3001`:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3001
```

### 11.2 Timeout ao chamar TDM

Log típico:

```text
connect ETIMEDOUT 10.198.2.185:8443
```

Ações:

1. confirmar VPN/rede corporativa;
2. validar rota/firewall para o host TDM;
3. confirmar se o serviço TDM está disponível;
4. testar novamente sem reenviar uma execução enquanto a conectividade estiver indisponível.

### 11.3 Token ou sessão inválida

O gateway trata `401` e `403` tentando novo login uma vez.

Verifique:

- `TDM_USERNAME` e `TDM_PASSWORD`;
- conectividade com o endpoint de login;
- se um `TDM_BEARER_TOKEN` manual foi preenchido incorretamente;
- logs em `logs/portal-3001.err.txt`.

Para retornar ao Auto-Login:

```env
TDM_BEARER_TOKEN=
```

Reinicie o monólito depois de alterar o `.env`.

### 11.4 ZIP não foi baixado

Possíveis causas:

- job pai ou filho não chegou a `Completed`;
- o job filho selecionado não possui artefato;
- erro na chamada `downloadArtifact`;
- indisponibilidade do TDM durante o download.

Verifique:

```text
logs/job-<jobPai>.status.json
logs/portal-3001.out.txt
logs/portal-3001.err.txt
```

### 11.5 Log não encontrado ou conta não extraída

Verifique o ZIP salvo em `job/`.

Possíveis causas:

- o artefato não contém `Action_38_1_Workflow.log`;
- o nome/caminho interno do arquivo foi alterado no TDM;
- o log não possui uma linha com `response.Content:`, `Agencia` e `Nova Conta`;
- o retorno do serviço de contas mudou o formato JSON.

A resposta do gateway informa `reason`, `targetFile`, `zipPath` e, quando aplicável, a linha encontrada para auxiliar a análise.

---

## 12. Referências no código

| Finalidade | Arquivo |
| --- | --- |
| Componente do formulário | `frontend/src/ContaCorrentePFForm.jsx` |
| Orquestração do fluxo no frontend | `frontend/src/App.jsx` |
| Builder do payload | `frontend/src/builders/ccpfPayloadBuilders.js` |
| Cliente HTTP do gateway | `frontend/src/services/gatewayApi.js` |
| Proxy Vite | `frontend/vite.config.js` |
| Montagem do monólito | `monolith/server.js` |
| Submissão, polling, download e parsing do ZIP | `frontend/gateway/server.js` |
| ZIPs baixados | `job/` |
| Logs de status | `logs/` |

---

## 13. Resumo do fluxo

```text
Usuário
  │
  │ Preenche e submete o card Contas Correntes - PF
  ▼
Frontend React
  │ POST /gw/api/requests/submit-and-download
  ▼
Gateway no monólito
  │ Auto-Login / Bearer Token
  │ POST /TDMDataFlowService/api/ca/v1/requests
  ▼
Broadcom CA TDM
  │ cria job pai e, normalmente, job filho PUBLISH
  ▼
Gateway
  │ consulta status até Completed
  │ POST .../jobs/<jobEfetivo>/actions/downloadArtifact
  │ salva ZIP em job/
  │ procura Action_38_1_Workflow.log
  │ extrai Agencia e Nova Conta
  ▼
Frontend
  │ apresenta status, caminho do ZIP e dados extraídos
  ▼
Fim do escopo deste documento
```
