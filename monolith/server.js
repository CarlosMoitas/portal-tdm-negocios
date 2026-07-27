require('dotenv').config({
  path: require('path').join(__dirname, '..', 'backend', '.env'),
}); // reutiliza backend/.env (inclui creds do TDM + DB)
require('dotenv').config({
  path: require('path').join(__dirname, '..', 'frontend', 'gateway', '.env'),
  override: false,
}); // carrega também as variáveis do gateway (ex.: TDM_BASE_URL)

const path = require('path');
const fs = require('fs');
const express = require('express');

async function main() {
  const app = express();

  // ----- backend (CJS) -----
  const createBackendApp = require(path.join(__dirname, '..', 'backend', 'server.js'));
  const backendApp = createBackendApp();

  // ----- gateway (ESM) -----
  const { pathToFileURL } = require('url');
  const gatewayEntry = path.join(__dirname, '..', 'frontend', 'gateway', 'server.js');
  const gatewayModule = await import(pathToFileURL(gatewayEntry).href);
  const gatewayApp = gatewayModule.createGatewayApp();

  // Montar APIs na MESMA porta:
  // - manter paths iguais aos usados hoje pelo frontend:
  //   backend: /api/tdm/* e /api/debug/*
  //   gateway: /api/debug/* e /api/tdm/broadcom/*
  // Para evitar conflito de rotas, montamos:
  //   /api  -> backend
  //   /gw   -> gateway
  // Também expomos aliases legados do gateway em /api/* para compatibilidade
  // com chamadas antigas do frontend durante o desenvolvimento.
  // backendApp já registra rotas que começam com /api/...
  // então no monolito precisamos montar na raiz, senão vira /api/api/...
  app.use("/api/tdod", gatewayApp);
  app.use("/api/jobs", gatewayApp);
  app.use("/api/requests", gatewayApp);
  app.use("/gw", gatewayApp);
  app.use(backendApp);

  // Servir frontend buildado:
  const distDir = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(distDir));

  // IMPORTANTE: não deixar o fallback do SPA interceptar chamadas de API.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/gw')) return next();

    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) return res.sendFile(indexHtml);
    res.status(500).send('Frontend não buildado. Rode: npm run build:frontend');
  });

  const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
  app.listen(PORT, () => {
    console.log(`Monolith rodando em http://localhost:${PORT}`);
    console.log(`APIs backend em http://localhost:${PORT}/api/...`);
    console.log(`APIs gateway em http://localhost:${PORT}/gw/...`);
  });
}

main().catch((err) => {
  console.error('Falha ao subir monolith:', err);
  process.exitCode = 1;
});
