import { Router } from "express";
import { z } from "zod";
import { procesarMensajeEntrante } from "../../core/engine.js";
import { requireAdminKey } from "../../middlewares/adminAuth.middleware.js";

const router = Router();

// El simulador ejecuta el bot real (IA + datos de clientes): solo para administradores.
router.use(requireAdminKey);

const simSchema = z.object({
  rubro: z.string().default("mayorista"),
  empresa_id: z.coerce.number().int().positive(),
  telefono: z.string().min(6),
  mensaje: z.string().default("Hola"),
});

router.post("/message", async (req, res) => {
  const parsed = simSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: parsed.error.issues.map((i) => i.message).join(", "),
    });
  }

  try {
    const { rubro, empresa_id, telefono, mensaje } = parsed.data;
    const result = await procesarMensajeEntrante({
      rubro,
      empresaId: empresa_id,
      telefono,
      mensaje,
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error("Error en simulador:", error);
    return res.status(500).json({ ok: false, error: error.message });
  }
});

export default router;
