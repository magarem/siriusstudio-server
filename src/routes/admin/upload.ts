import { Elysia, t } from "elysia";
import { join, normalize, extname, basename } from "node:path";
import { mkdir } from "node:fs/promises";
import { CONFIG } from "../../../config"; // A fonte da verdade

export const uploadRoutes = new Elysia({ prefix: "/upload" })
  .post("/", async ({ body, query, site, set }) => {
    const targetFolder = (query.folder as string) || "images";
    const siteStr = String(site);

    if (!siteStr) {
      set.status = 400;
      return { error: "Site não identificado." };
    }

    // --- CAPTURA FLEXÍVEL (O SEGREDO HIGH TOP) ---
    // Em vez de esperar body.file, varremos o body procurando qualquer File
    let uploadedFile: File | null = null;
    
    for (const key in body as any) {
      const item = (body as any)[key];
      if (item instanceof File) {
        uploadedFile = item;
        break;
      } else if (Array.isArray(item) && item[0] instanceof File) {
        uploadedFile = item[0];
        break;
      }
    }

    if (!uploadedFile) {
      set.status = 400;
      return { error: "Nenhum arquivo encontrado no FormData." };
    }

    // --- LÓGICA DE SALVAMENTO ---
    const storageRoot = normalize(join(CONFIG.paths.storage, siteStr));
    const uploadDir = normalize(join(storageRoot, targetFolder));

    // Trava de segurança contra Path Traversal
    if (!uploadDir.startsWith(storageRoot)) {
      set.status = 403;
      return { error: "Acesso negado." };
    }

    // Sanitização do nome do arquivo
    const ext = extname(uploadedFile.name).toLowerCase();
    const nameBody = basename(uploadedFile.name, ext)
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9\-_]/g, "-")
      .toLowerCase();
    
    // Garante que não fiquem traços duplicados no meio ou no final
    const cleanNameBody = nameBody.replace(/\-\-+/g, "-").replace(/-+$/, "");
    
    const safeFilename = `${cleanNameBody}${ext}`;
    const filePath = normalize(join(uploadDir, safeFilename));

    try {
      // Garante que a pasta de destino exista antes de gravar
      await mkdir(uploadDir, { recursive: true });
      
      // Gravação na velocidade do Bun
      await Bun.write(filePath, uploadedFile);

      return {
        success: true,
        path: targetFolder.startsWith("content") ? safeFilename : `/${targetFolder}/${safeFilename}`, 
        filename: safeFilename,
        folder: targetFolder,
        message: "Upload concluído com sucesso!"
      };
    } catch (err: any) {
      console.error("❌ Erro no upload:", err);
      set.status = 500;
      return { error: "Erro interno ao gravar arquivo no disco." };
    }
  }, {
    // Usamos t.Any() para não travar no nome da propriedade enviada pelo frontend
    body: t.Any(), 
    query: t.Object({
      folder: t.Optional(t.String()),
      site: t.Optional(t.String())
    })
  });