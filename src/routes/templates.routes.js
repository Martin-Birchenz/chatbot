import { Router } from "express";
import { requireAdminKey } from "../middlewares/adminAuth.middleware.js";
import {
  listarTemplatesWhatsApp,
  crearTemplateWhatsApp,
} from "../core/templates.service.js";

const router = Router();

router.use(requireAdminKey);

router.get("/", async (req, res) => {
  try {
    const rubro = req.query.rubro;
    const empresaId = Number(req.query.empresaId ?? req.query.empresa_id);

    if (!rubro || !Number.isInteger(empresaId) || empresaId <= 0) {
      return res.status(400).json({
        ok: false,
        error: "Parámetros requeridos: rubro y empresaId",
      });
    }

    const templates = await listarTemplatesWhatsApp({ rubro, empresaId });
    return res.json({ ok: true, templates });
  } catch (err) {
    const status =
      err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    console.error("[TEMPLATES GET ERROR]", err);
    return res.status(status).json({
      ok: false,
      error: err.message,
      metaError: err.metaError || undefined,
    });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      rubro,
      empresaId,
      empresa_id,
      name,
      category,
      language,
      bodyText,
      body_text,
    } = req.body || {};

    const empId = Number(empresaId ?? empresa_id);
    if (!rubro || !Number.isInteger(empId) || empId <= 0) {
      return res.status(400).json({
        ok: false,
        error: "Campos requeridos: rubro y empresaId",
      });
    }

    const created = await crearTemplateWhatsApp({
      rubro,
      empresaId: empId,
      name,
      category,
      language,
      bodyText: bodyText ?? body_text,
    });

    return res.status(201).json({ ok: true, template: created });
  } catch (err) {
    const status =
      err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    console.error("[TEMPLATES POST ERROR]", err);
    return res.status(status).json({
      ok: false,
      error: err.message,
      metaError: err.metaError || undefined,
    });
  }
});

export default router;
