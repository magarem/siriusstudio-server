// routes/delivery/list.ts
import { Elysia, t } from "elysia";
import { readdir, stat } from "node:fs/promises";
import { join, extname } from "node:path";
import { CONFIG } from "../../../config";

export const listRoutes = new Elysia()
  .get(
    "/api/list",
    async ({ query, site, set }) => {
      const { dir = "", deep = "one", node } = query;

      if (!site) {
        set.status = 400;
        return {
          error: "Contexto 'site' não identificado (Query, Header ou Cookie ausentes).",
        };
      }

      const baseDir = join(CONFIG.paths.storage, site, "content", dir);

      try {
        const getTree = async (
          currentPath: string,
          isRecursive: boolean,
        ): Promise<any[]> => {
          const entries = await readdir(currentPath, { withFileTypes: true });

          const tree = await Promise.all(
            entries.map(async (entry) => {
              const fullPath = join(currentPath, entry.name);
              const relativePath = fullPath
                .replace(join(CONFIG.paths.storage, site, "content"), "")
                .replace(/\\/g, "/");

              if (entry.isDirectory()) {
                return {
                  key: relativePath,
                  name: entry.name,
                  type: "directory",
                  path: relativePath,
                  children: isRecursive ? await getTree(fullPath, true) : [],
                };
              }

              return {
                key: relativePath,
                name: entry.name,
                type: "file",
                extension: extname(entry.name).replace(".", ""),
                path: relativePath,
                size: (await stat(fullPath)).size,
              };
            }),
          );

          return tree;
        };

        const resultTree = await getTree(baseDir, deep === "all");

        const fullResponse = {
          site: site,
          dir: dir,
          tree: resultTree,
        };

        // =========================================================
        // 5. O SELETOR DE NÍVEL DEEP-DIVE (Deep Pointer)
        // Agora entende: "site", "tree", "tree[0]", "tree[0].name"
        // =========================================================
        if (node) {
          // A MÁGICA DA REGEX: 
          // 1. Pega a propriedade (ex: tree)
          // 2. Pega o índice numérico se tiver colchetes (ex: 0)
          // 3. Pega a sub-propriedade se tiver um ponto (ex: name)
          const match = node.match(/^([a-zA-Z]+)(?:\[(\d+)\])?(?:\.([a-zA-Z]+))?$/);
          
          if (match) {
            const propName = match[1];     // Ex: "tree"
            const indexStr = match[2];     // Ex: "0"
            const subPropName = match[3];  // Ex: "name", "size"

            // Passo 1: A propriedade pai existe?
            if (propName in fullResponse) {
              let value: any = fullResponse[propName as keyof typeof fullResponse];

              // Passo 2: O usuário pediu um índice de Array? (ex: tree[0])
              if (indexStr !== undefined) {
                if (Array.isArray(value)) {
                  const index = parseInt(indexStr, 10);
                  if (index >= 0 && index < value.length) {
                    value = value[index]; // Entramos no Array
                  } else {
                    set.status = 404;
                    return { error: `Índice [${index}] fora dos limites para '${propName}'.` };
                  }
                } else {
                  set.status = 400;
                  return { error: `A propriedade '${propName}' não é uma lista (Array).` };
                }
              }

              // Passo 3: O usuário pediu um atributo específico do objeto? (ex: .name)
              if (subPropName !== undefined) {
                // Verificamos se "value" é um objeto e se a chave existe dentro dele
                if (typeof value === 'object' && value !== null && subPropName in value) {
                  value = value[subPropName]; // Entramos na propriedade final
                } else {
                  set.status = 404;
                  return { error: `Propriedade '${subPropName}' não encontrada no objeto.` };
                }
              }

              // Retorna a "joia" que conseguimos minerar (seja o array, o objeto ou a string final)
              return value; 
            }
          }
          
          set.status = 400;
          return { error: `Sintaxe de extração inválida: ${node}` };
        }

        // Comportamento Padrão
        return fullResponse;

      } catch (error) {
        set.status = 404;
        return { error: `Diretório não encontrado: ${dir}` };
      }
    },
    {
      query: t.Object({
        site: t.Optional(t.String()),
        dir: t.Optional(t.String()),
        node: t.Optional(t.String()), // Continua livre para passar nossa string complexa
        deep: t.Optional(t.Union([t.Literal("one"), t.Literal("all")])),
      }),
    },
  );