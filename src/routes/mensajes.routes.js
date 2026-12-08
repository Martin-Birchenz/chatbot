import { Router } from "express";
import { requireAdminKey } from "../middlewares/adminAuth.middleware.js";
import {
  guardarMensajeWhatsApp,
  listarConversaciones,
  obtenerHistorialChat,
  resolverCredencialesTenant,
} from "../core/mensajes.service.js";
import { enviarTextoWhatsApp } from "../channels/whatsapp/whatsapp.service.js";
import { derivarAHumano } from "../core/handoff.service.js";

const router = Router();

router.use(requireAdminKey);

router.get("/conversaciones", async (req, res) => {
  try {
    const rubro = req.query.rubro;
    const empresaId = Number(req.query.empresaId ?? req.query.empresa_id);

    if (!rubro || !Number.isInteger(empresaId) || empresaId <= 0) {
      return res.status(400).json({
        ok: false,
        error: "Parámetros requeridos: rubro y empresaId",
      });
    }

    const conversaciones = await listarConversaciones({
      rubro,
      empresaId,
      limit: req.query.limit,
    });

    return res.json({ ok: true, conversaciones });
  } catch (err) {
    console.error("[MENSAJES CONVERSACIONES ERROR]", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get("/chat", async (req, res) => {
  try {
    const rubro = req.query.rubro;
    const empresaId = Number(req.query.empresaId ?? req.query.empresa_id);
    const telefono = req.query.telefono;

    if (!rubro || !Number.isInteger(empresaId) || empresaId <= 0 || !telefono) {
      return res.status(400).json({
        ok: false,
        error: "Parámetros requeridos: rubro, empresaId y telefono",
      });
    }

    const mensajes = await obtenerHistorialChat({
      rubro,
      empresaId,
      telefono,
      limit: req.query.limit,
    });

    return res.json({ ok: true, mensajes });
  } catch (err) {
    console.error("[MENSAJES CHAT ERROR]", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post("/enviar", async (req, res) => {
  try {
    const {
      rubro,
      empresaId,
      empresa_id,
      telefono,
      texto,
      pausarBot = false,
      minutosPausa = 120,
      motivoPausa = "Atención manual desde Inbox administrador",
    } = req.body || {};

    const empId = Number(empresaId ?? empresa_id);
    if (
      !rubro ||
      !Number.isInteger(empId) ||
      empId <= 0 ||
      !telefono ||
      !texto
    ) {
      return res.status(400).json({
        ok: false,
        error: "Campos requeridos: rubro, empresaId, telefono y texto",
      });
    }

    const creds = await resolverCredencialesTenant({
      rubro,
      empresaId: empId,
    });

    const envio = await enviarTextoWhatsApp({
      to: telefono,
      body: String(texto),
      phoneNumberId: creds.phoneNumberId,
      accessToken: creds.accessToken,
    });

    if (!envio?.enviado) {
      return res.status(502).json({
        ok: false,
        error: "No se pudo enviar el mensaje por WhatsApp Cloud API",
        detalle: envio,
      });
    }

    const guardado = await guardarMensajeWhatsApp({
      rubro: creds.rubro,
      empresaId: creds.empresaId,
      phoneNumberId: creds.phoneNumberId,
      clienteTelefono: telefono,
      direccion: "OUT",
      contenido: String(texto),
      tipo: "text",
      metaMessageId: envio.metaMessageId || null,
    });

    let handoff = null;
    if (Boolean(pausarBot)) {
      handoff = await derivarAHumano({
        rubro: creds.rubro,
        empresaId: creds.empresaId,
        phoneNumberId: creds.phoneNumberId,
        telefono,
        adminPhone: creds.adminPhone,
        motivo: motivoPausa,
        minutosPausa,
      });
    }

    return res.status(201).json({
      ok: true,
      mensaje: guardado,
      metaMessageId: envio.metaMessageId || null,
      botPausado: Boolean(pausarBot),
      handoff,
    });
  } catch (err) {
    console.error("[MENSAJES ENVIAR ERROR]", err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
