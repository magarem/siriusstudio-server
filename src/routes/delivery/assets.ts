// routes/delivery/assets.ts
import { Elysia, t } from "elysia";
import { join, normalize } from "node:path"; // Prática recomendada no Bun
import { CONFIG } from "../../../config"; // Ajuste o nível de pastas se precisar

// 1. Sem 'prefix'. Rota direta e absoluta!
export const assetsRoutes = new Elysia()
  .get(
    "/assets/*",
    async ({ params, query, site, set }) => {
      // O wildcard captura tudo depois de /assets/ (ex: pasta/foto.jpg)
      const wildcardPath = params["*"];
      
      if (!wildcardPath) {
        set.status = 400;
        return { error: "Caminho de asset inválido ou não especificado." };
      }

      // 2. Trava do Radar: O 'site' já foi resolvido pela Nave-Mãe
      if (!site) {
        set.status = 400;
        return { error: "Site não identificado no contexto, header ou URL." };
      }

      const decodedPath = decodeURIComponent(wildcardPath);
      const isPreview = query.preview === "true";

      // 3. Montagem segura do caminho físico (apontando para a pasta content)
      const storageRoot = normalize(join(CONFIG.paths.storage, site, "content"));
      const filePath = normalize(join(storageRoot, decodedPath));

      // Bloqueio contra "Hackers de URL" tentando usar ../../ para ler o disco
      if (!filePath.startsWith(storageRoot)) {
        set.status = 403;
        return { error: "Acesso negado: Tentativa de acesso fora do diretório permitido." };
      }

      const file = Bun.file(filePath);

      // 4. Verificação de existência
      if (!(await file.exists())) {
        set.status = 404;
        return { error: `Arquivo não encontrado: ${decodedPath}` };
      }

      // 5. Controle de Cache (O K.I.T.T. economizando combustível)
      if (isPreview) {
        // No preview, forçamos o navegador a sempre baixar a versão nova (útil se você substituiu a imagem)
        set.headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
      } else {
        // Em produção, a imagem fica salva no navegador do cliente por 24h
        set.headers["Cache-Control"] = "public, max-age=86400";
      }

      // O Bun envia o header de "Content-Type" (MIME) automaticamente! (ex: image/jpeg)
      return file;
    },
    {
      // --- BLINDAGEM ANTI-422 ---
      // O Elysia permite essas variáveis passarem pela URL sem quebrar a requisição.
      query: t.Optional(t.Object({
        preview: t.Optional(t.String()),
        site: t.Optional(t.String()) // Importante deixar aqui pro frontend poder forçar via URL (ex: nas tags <img>)
      }))
    }
  );