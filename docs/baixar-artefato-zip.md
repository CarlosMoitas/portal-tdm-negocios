# Baixar artefato `.zip` do job no portal TDM Negócios

## Objetivo

Este documento resume como o sistema baixa o arquivo `.zip` gerado pelo TDM após a execução de um job.

## Visão geral do fluxo

O frontend **não baixa o `.zip` diretamente do TDM**.

O fluxo correto é:

1. O **frontend** envia a solicitação para o **gateway**
2. O **gateway** envia o request para o **TDM**
3. O **gateway** acompanha o status do job
4. Quando o job correto termina, o **gateway chama a API do TDM para baixar o artefato**
5. O **gateway salva o arquivo `.zip` localmente**
6. O sistema pode então ler o conteúdo do `.zip` para extrair informações do log interno

## Sequência resumida

```text
Frontend -> Gateway -> TDM
                   <- status do job
Gateway -> TDM (downloadArtifact)
TDM -> Gateway (.zip)
Gateway -> salva em disco
Gateway -> extrai informações do log
Frontend <- recebe resultado final
```

## Endpoint usado no frontend

No fluxo de **Contas Correntes - PF**, o frontend envia a requisição para o gateway usando um endpoint como:

```http
POST /gw/api/requests/submit-and-download
```

Esse endpoint concentra o fluxo de:
- envio do request ao TDM
- espera da conclusão do job
- download do artefato `.zip`
- extração das informações necessárias

## Chamada do gateway para o TDM

Depois de identificar o job correto para download, o gateway chama a API do TDM semelhante a:

```http
POST /TDMJobService/api/ca/v1/jobs/<jobId>/actions/downloadArtifact
```

Nos logs do ambiente, isso apareceu como:

```text
POST https://10.198.2.185:8443/TDMJobService/api/ca/v1/jobs/<jobId>/actions/downloadArtifact
```

## Onde o `.zip` é salvo

Os arquivos `.zip` ficam salvos localmente dentro do projeto, normalmente em uma destas pastas:

```text
job\
frontend\gateway\job\
```

Exemplos:
- `job\job-2390613.zip`
- `frontend\gateway\job\job-2351306.zip`

## O que acontece depois do download

Após salvar o `.zip`, o gateway pode:

1. abrir o arquivo compactado
2. localizar logs internos, por exemplo:
   - `Action_38_1_Workflow.log`
3. extrair informações úteis, como:
   - agência gerada
   - conta gerada
   - mensagens de retorno do TDM

Esses dados são usados pelo portal para:
- mostrar o resultado da execução
- encadear novas etapas do processo
- gerar mensagens mais amigáveis para o usuário

## Regra importante

O download do artefato é responsabilidade do **gateway**.

Resumo:
- o **frontend solicita**
- o **gateway integra**
- o **TDM entrega o artefato**
- o **gateway salva e processa o `.zip`**

## Observação operacional

Se houver instabilidade no TDM, o fluxo pode falhar em etapas como:
- autenticação
- consulta de status do job
- download do artefato
- leitura do conteúdo do `.zip`

Por isso, logs do gateway são fundamentais para diagnosticar falhas nesse processo.
