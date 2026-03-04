// server-delivery.ts
import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { CONFIG } from "../config"; // Ajustado para a mesma pasta

// Rotas exclusivas de Leitura (Delivery)
import { contentRoutes } from "./routes/delivery/content";
import { superlistRoutes } from "./routes/delivery/superlist";
import { assetsRoutes } from "./routes/delivery/assets";
import { listRoutes } from "./routes/delivery/list"; // <-- Adicionamos a rota de listagem aqui!

export const app = new Elysia()
  // 1. CORS Totalmente Aberto (Read-Only)
  .use(cors({
    origin: true, 
    allowedHeaders: ["Content-Type", "x-cms-site"],
    methods: ["GET", "OPTIONS"], 
  }))

  // 2. O Radar Central: Extrai o contexto do site uma única vez
  .derive(({ request, query, cookie }) => {
    // Busca na Query, depois no Header, depois no Cookie
    const site = 
      (query as any).site || 
      request.headers.get("x-cms-site") || 
      cookie?.cms_site_context?.value;

    return {
      site: site as string | undefined
    };
  })

 // 3. Montagem das Rotas (A ORDEM IMPORTA MUITO AQUI!)
  .use(listRoutes)       // 1º - Rota exata: /api/list
  .use(superlistRoutes)  // 2º - Rota exata: /api/superlist
  .use(assetsRoutes)     // 3º - Assets (pode ter catch-all de arquivo)
  .use(contentRoutes)    // 4º - O "Buraco Negro": /api/content/* (Sempre por último!)

  // 4. Inicialização do Servidor
  .listen({
    port: CONFIG.port.delivery,
    hostname: "0.0.0.0"
  }, (server) => {
    // TABELA ALINHADA (O orgulho do CP-500)
    const largura = 80;
    const linha = (label: string, valor: any) => 
      `║ ${label.padEnd(10)} ${String(valor).padEnd(largura - 15)} ║`;

    console.log(`
╔${"═".repeat(largura - 2)}╗
║ ${"SIRIUS ECO-SYSTEM : DELIVERY SERVICE ACTIVE".padEnd(largura - 4)} ║
╠${"═".repeat(largura - 2)}╣
${linha("STATUS:", "🟢 RUNNING")}
${linha("PORT:", server.port)}
${linha("URL:", `http://${server.hostname}:${server.port}`)}
╠${"═".repeat(largura - 2)}╣
${linha("ROOT:", CONFIG.paths.root)}
${linha("STORAGE:", CONFIG.paths.storage)}
╚${"═".repeat(largura - 2)}╝
    `);
  }); // <-- AQUI ACABA O APP

// =========================================================
// ⬇️ O RAIO-X FICA AQUI FORA, DEPOIS QUE TUDO CARREGOU ⬇️
// =========================================================
console.log("\n📍 MAPA DE MEMÓRIA DAS ROTAS REGISTRADAS:");
app.routes.forEach(rota => {
   console.log(`   [${rota.method}] ${rota.path}`);
});
console.log("=========================================================\n");