import { Elysia, t } from "elysia";
import { readdir, stat } from "node:fs/promises";
import { join, normalize } from "node:path";
import matter from "gray-matter";
import yaml from "js-yaml"; // Importação direta e tipada
import { CONFIG } from "../../../config"; // Importa a constante mestre

export const superlistRoutes = new Elysia({ prefix: "/api/superlist" }) // Prefixo simplificado
  // JWT e a variável 'site' já vêm validados pelo grupo /api/admin no index.ts

  .get("/", async ({ query, site, set }) => {
    // 1. Extração de Parâmetros com Fallback Inteligente
    const targetSite = site || query.site;
    const includeIndex = query.includeIndex === 'true';
    let section = query.section || query.folder;
    
    // Limpeza da string da seção (Remove "content/" do início, se houver)
    section = String(section || '').replace(/^content\/?/, '').replace(/^\//, '');

    if (!targetSite || !section) {
      return [];
    }

    // 2. Resolução Dinâmica de Caminhos (Mac vs Hostinger)
    const siteContentRoot = normalize(join(CONFIG.paths.storage, String(targetSite), 'content'));
    const targetDir = normalize(join(siteContentRoot, section));

    // Trava de Segurança Crítica (Path Traversal)
    if (!targetDir.startsWith(siteContentRoot)) {
      set.status = 403;
      return { error: "Acesso negado: Tentativa de listar diretório não autorizado." };
    }

    try {
      // Verifica se a pasta existe antes de tentar ler
      await stat(targetDir);
    } catch {
      return []; // Se a pasta não existe, retorna lista vazia silenciosamente
    }

    try {
      // 3. Leitura do Diretório
      const rawFiles = await readdir(targetDir, { withFileTypes: true });

      // Filtra arquivos de sistema e ocultos
      const filteredFiles = rawFiles.filter(dirent => {
        const name = dirent.name;
        if (name.startsWith('.') || (name.startsWith('_') && !dirent.isDirectory())) return false;
        return true;
      });

      // 4. Ordem Personalizada (_order.yml) com Bun nativo
      let orderList: string[] = [];
      const orderFile = Bun.file(join(targetDir, '_order.yml'));
      
      if (await orderFile.exists()) {
        try {
          const content = await orderFile.text();
          const loaded = yaml.load(content);
          if (Array.isArray(loaded)) orderList = loaded;
        } catch (e) {
          console.warn("Aviso: Falha ao ler _order.yml em", targetDir);
        }
      }

      // 5. Mapeamento e Extração de Metadados (AST)
      const items = await Promise.all(filteredFiles.map(async (dirent) => {
        try {
          const itemFullPath = join(targetDir, dirent.name);
          const fileNameNoExt = dirent.name.replace(/\.[^/.]+$/, "");
          
          let title = '';
          let description = '';
          let image = null;
          let date = null;
          const isFolder = dirent.isDirectory();
          let sourcePath = `${section}/${dirent.name}`.replace(/\\/g, '/').replace(/\/+/g, '/');

          if (isFolder) {
            sourcePath = `${sourcePath}/index`;
            const indexCandidates = ['_index.md', 'index.md', '_index.json', 'index.json'];
            let foundIndexFile = null;

            for (const candidate of indexCandidates) {
              const p = join(itemFullPath, candidate);
              if (await Bun.file(p).exists()) {
                foundIndexFile = p;
                break;
              }
            }

            if (foundIndexFile) {
              if (foundIndexFile.endsWith('.md')) {
                const content = await Bun.file(foundIndexFile).text();
                const { data } = matter(content);
                title = data.title;
                description = data.description;
                image = data.image || data.images?.[0] || data.cover;
                date = data.date;
              } else {
                // Bun.file().json() é mais rápido que JSON.parse(await file.text())
                const json = await Bun.file(foundIndexFile).json();
                const meta = { ...(json.data || {}), ...json };
                title = meta.title;
                description = meta.description;
                image = meta.image || meta.images?.[0] || meta.cover;
              }
            }

            if (!title) {
              title = fileNameNoExt.charAt(0).toUpperCase() + fileNameNoExt.slice(1).replace(/-/g, ' ');
            }
          } 
          else {
            if (dirent.name.startsWith('_index')) return null;

            if (dirent.name.endsWith('.md')) {
              const content = await Bun.file(itemFullPath).text();
              const { data } = matter(content);
              title = data.title || fileNameNoExt;
              description = data.description;
              image = data.image || data.images?.[0];
            } else if (dirent.name.endsWith('.json')) {
              const json = await Bun.file(itemFullPath).json();
              const meta = { ...(json.data || {}), ...json };
              title = meta.title || fileNameNoExt;
              image = meta.image || meta.images?.[0];
            }
          }

          return {
            title,
            description,
            image,
            date,
            path: sourcePath,
            isFolder,
            _fileName: fileNameNoExt
          };
        } catch (e) {
          return null; // Ignora itens corrompidos
        }
      }));

      // 6. Filtragem e Ordenação
      const validItems = items.filter((item): item is NonNullable<typeof item> => Boolean(item));

      validItems.sort((a, b) => {
        const indexA = orderList.indexOf(a._fileName);
        const indexB = orderList.indexOf(b._fileName);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        return a.title.localeCompare(b.title);
      });

      return validItems.filter(item => includeIndex || item._fileName !== 'index');

    } catch (error) {
      console.error('❌ [SuperList] Erro Crítico:', error);
      return [];
    }
  }, {
    // --- BLINDAGEM ANTI-422 ---
    // Permite que o Nuxt envie a query sem que o Elysia barre a requisição
    query: t.Optional(t.Object({
      includeIndex: t.Optional(t.String()),
      section: t.Optional(t.String()),
      folder: t.Optional(t.String()),
      site: t.Optional(t.String())
    }))
  });