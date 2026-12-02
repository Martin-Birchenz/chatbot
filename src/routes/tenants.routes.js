import { Router } from "express";
import {
  vincularClienteWhatsApp,
  actualizarEstadoTenant,
  listarTenantsWhatsApp,
} from "../core/tenants.store.js";
import { resolverDerivacion } from "../core/handoff.service.js";

const router = Router();

router.get("/", async (req, res) => {
  try {
    const tenants = await listarTenantsWhatsApp();
    return res.json({ ok: true, tenants });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Alta / vinculación de cliente (preparado para Embedded Signup / onboarding)
router.post("/vincular", async (req, res) => {
  try {
    const tenant = await vincularClienteWhatsApp(req.body || {});
    return res.status(201).json({ ok: true, tenant });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// Pausar, activar o desactivar un cliente/número
router.patch("/estado", async (req, res) => {
  try {
    const tenant = await actualizarEstadoTenant(req.body || {});
    return res.json({ ok: true, tenant });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// Reanudar el bot para un chat que estaba derivado a humano
router.post("/handoff/resolver", async (req, res) => {
  try {
    const { rubro, empresaId, empresa_id, telefono } = req.body || {};
    const result = await resolverDerivacion({
      rubro,
      empresaId: empresaId ?? empresa_id,
      telefono,
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

export default router;
