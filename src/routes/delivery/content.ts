// routes/delivery/content.ts
import { Elysia, t } from "elysia";
import { join, normalize, extname } from "node:path"; // Preferência pelo node:path no Bun
import { parseMarkdown } from "@nuxtjs/mdc/runtime";
import { parse as parseToml } from "smol-toml";
import yaml from "js-yaml";
import { CONFIG } from "../../../config"; // Ajuste o nível de pastas conforme necessário

export const contentRoutes = new Elysia({ prefix: "/api/content" })
  // O 'site' já é ejetado direto pelo .derive() do server-delivery!
  .get("/*", async ({ params, query, site, set }) => {
    
    // 1. Trava de Segurança Centralizada
    if (!site) {
      set.status = 400;
      return { error: "Contexto do site ausente (Header x-cms-site, Cookie ou Query não encontrados)." };
    }

    // 2. Tratamento do Slug (URL)
    let slug = params["*"] || "index";
    slug = slug.replace(/\/+$/, ""); 
    if (slug === "") slug = "index";

    // 3. O Painel de Controle (As flags da URL)
    const isPreview = query.preview === "true";
    const wantsRaw = query.raw === "true"; // <-- O NOSSO NOVO INTERRUPTOR!

    // =====================================================================
    // MODO 1: PRODUÇÃO (Lê da pasta DATA compilada pelo publish.ts)
    // =====================================================================
    if (!isPreview) {
      // Usamos diretamente a variável 'site' que já é uma string limpa
      const dataDir = normalize(join(CONFIG.paths.storage, site, "data"));
      
      const possiblePaths = [
        join(dataDir, `${slug}.json`),
        join(dataDir, slug, "index.json"),
        join(dataDir, slug, "_index.json"),
      ];

      for (const p of possiblePaths) {
        if (!p.startsWith(dataDir)) continue; // Trava contra Path Traversal

        const file = Bun.file(p);
        if (await file.exists()) {
          try {
            const jsonContent = await file.json(); 

            if (jsonContent.data) {
              return {
                data: jsonContent.data,
                body: jsonContent.body,
                // Injeta o raw se solicitado E se existir no JSON compilado
                ...(wantsRaw && { raw: jsonContent.raw || "Aviso: O texto raw não foi salvo no JSON compilado pelo publish.ts." }),
                _path: slug === "index" ? "/" : `/${slug}`,
                _source: "cms-compiled",
              };
            }

            return {
              data: jsonContent,
              markdownString: null,
              ...(wantsRaw && { raw: jsonContent.raw }),
              _path: slug === "index" ? "/" : `/${slug}`,
              _source: "json-raw",
            };
          } catch (e) {
            console.error(`❌ Erro ao ler JSON em ${p}:`, e);
            continue;
          }
        }
      }

      set.status = 404;
      return { message: "Conteúdo não encontrado na pasta data." };
    }

    // =====================================================================
    // MODO 2: PREVIEW (Lê da pasta CONTENT e converte na hora para o Editor)
    // =====================================================================
    const storageDir = normalize(join(CONFIG.paths.storage, site, "content"));

    const possiblePaths = [
      join(storageDir, `${slug}.json`),
      join(storageDir, slug, "_index.json"),
      join(storageDir, slug, "_index.toml"),
      join(storageDir, slug, "_index.yml"),
      join(storageDir, slug, "_index.yaml"),
      join(storageDir, slug, "_index.md"),
      ...(slug === "index" ? [join(storageDir, "_index.toml"), join(storageDir, "_index.md")] : []),
      join(storageDir, `${slug}.md`),
      join(storageDir, slug, "index.md"),
    ];

    for (const p of possiblePaths) {
      if (!p.startsWith(storageDir)) continue;

      const file = Bun.file(p);
      
      if (await file.exists()) {
        try {
          // AQUI TEMOS O "OURO"! O texto puro que acabou de ser lido do HD.
          const rawContent = await file.text(); 
          const ext = extname(p).toLowerCase();

          let resultData: any = {};
          let resultBody = null;

          if (ext === ".json") {
            resultData = JSON.parse(rawContent);
          } else if (ext === ".toml") {
            resultData = parseToml(rawContent);
          } else if (ext === ".yml" || ext === ".yaml") {
            resultData = yaml.load(rawContent);
          } else {
            // Processa o Markdown usando o MDC (Nuxt Content)
            const parsed = await parseMarkdown(rawContent, {
              toc: { depth: 2, searchDepth: 2 },
            });

            resultData = parsed.data;
            resultBody = parsed.body;
          }

          return {
            data: resultData || {},
            body: resultBody,
            // A MÁGICA: Se pedir raw=true, anexamos o texto original intacto!
            ...(wantsRaw && { raw: rawContent }), 
            _path: slug === "index" ? "/" : `/${slug}`,
            _source: "preview",
            _extension: ext.replace(".", ""),
          };
        } catch (e) {
          console.error(`❌ Erro processando preview de ${p}:`, e);
          continue;
        }
      }
    }

    set.status = 404;
    return { message: "Página/Rascunho não encontrado no content." };
  }, {
    // BLINDAGEM ANTI-422: Liberando a nova flag no "Leão de Chácara"
    query: t.Optional(t.Object({
      preview: t.Optional(t.String()),
      raw: t.Optional(t.String()) // Libera o "raw=true" na URL
    }))
  });