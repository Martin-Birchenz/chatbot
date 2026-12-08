import { Router } from "express";
import {
  vincularClienteWhatsApp,
  actualizarEstadoTenant,
  listarTenantsWhatsApp,
  eliminarTenantWhatsApp,
} from "../core/tenants.store.js";
import { resolverDerivacion } from "../core/handoff.service.js";
import { requireAdminKey } from "../middlewares/adminAuth.middleware.js";

const router = Router();

function requireHubAdminKey(req, res, next) {
  const expectedKey = process.env.HUB_ADMIN_KEY;
  if (!expectedKey) {
    return res.status(500).json({
      ok: false,
      error: "HUB_ADMIN_KEY no está configurada en el servidor",
    });
  }

  const providedKey = req.headers["x-admin-key"];
  if (!providedKey || providedKey !== expectedKey) {
    return res.status(401).json({
      ok: false,
      error: "No autorizado para gestionar tenants",
    });
  }

  return next();
}

function mapEstadoNormalizado(rawEstado) {
  const normalized = String(rawEstado || "ACTIVE")
    .trim()
    .toUpperCase();
  if (normalized === "ACTIVE" || normalized === "ACTIVO") return "activo";
  if (normalized === "PAUSED" || normalized === "PAUSADO") return "pausado";
  if (normalized === "INACTIVE" || normalized === "INACTIVO") return "inactivo";
  return "inactivo";
}

function formatTenantListItem(row) {
  if (!row) return null;
  const { access_token, accessToken, ...safeRow } = row;
  const hasToken =
    typeof row.hasToken === "boolean"
      ? row.hasToken
      : Boolean(row.has_token) || Boolean(access_token || accessToken);

  return {
    ...safeRow,
    empresaId: Number(row.empresaId ?? row.empresa_id ?? 0) || null,
    nombreMostrar:
      row.nombreMostrar ?? row.nombre_mostrar ?? row.nombre_cliente ?? "",
    phoneNumberId: row.phoneNumberId ?? row.phone_number_id ?? null,
    wabaId: row.wabaId ?? row.waba_id ?? null,
    displayPhone: row.displayPhone ?? row.display_phone ?? null,
    adminPhone: row.adminPhone ?? row.admin_phone ?? null,
    estado: mapEstadoNormalizado(row.estado ?? row.status),
    hasToken,
  };
}

router.use(requireAdminKey);

router.get("/", async (req, res) => {
  try {
    const rawTenants = await listarTenantsWhatsApp();
    const tenants = (rawTenants || []).map(formatTenantListItem);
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

router.delete("/", async (req, res) => {
  try {
    const { rubro, empresaId, empresa_id } = {
      ...req.query,
      ...req.body,
    };

    const result = await eliminarTenantWhatsApp({
      rubro,
      empresaId: empresaId ?? empresa_id,
    });

    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err.message,
    });
  }
});

export default router;
