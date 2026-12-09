import { Router } from "express";
import { procesarMensajeEntrante } from "../../core/engine.js";
import {
  guardarMensajeWhatsApp,
  mensajeEntranteYaProcesado,
} from "../../core/mensajes.service.js";
import { requireMetaSignature } from "../../middlewares/metaSignature.middleware.js";
import {
  enviarTextoWhatsApp,
  resolverDestinoPorPhoneNumberId,
} from "./whatsapp.service.js";

const router = Router();

router.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === "subscribe" && verifyToken && token === verifyToken) {
    return res.status(200).send(challenge);
  }

  return res.status(403).send("Verificación rechazada");
});

// Evita duplicados aunque Meta mande el mismo mensaje dos veces casi a la vez.
const enProceso = new Set();

router.post("/webhook", requireMetaSignature, async (req, res) => {
  res.status(200).json({ ok: true });

  try {
    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value || {};
        const phoneNumberId = value?.metadata?.phone_number_id || null;
        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const messages = Array.isArray(value?.messages) ? value.messages : [];

        for (const msg of messages) {
          const from = msg?.from;
          if (!from) continue;

          const metaId = msg?.id || null;
          if (metaId) {
            if (enProceso.has(metaId)) continue;
            if (await mensajeEntranteYaProcesado(metaId)) continue;
            enProceso.add(metaId);
            setTimeout(() => enProceso.delete(metaId), 10 * 60 * 1000).unref();
          }

          const contactoMatch = contacts.find((c) => c?.wa_id === from);
          const clienteNombre = contactoMatch?.profile?.name || null;
          const tipo = msg.type || "text";
          const texto =
            tipo === "text"
              ? msg?.text?.body || ""
              : msg?.[tipo]?.caption || `[${tipo}]`;

          const destino = await resolverDestinoPorPhoneNumberId(phoneNumberId);
          const activePhoneId = destino.phoneNumberId || phoneNumberId;

          await guardarMensajeWhatsApp({
            rubro: destino.rubro,
            empresaId: destino.empresaId,
            phoneNumberId: activePhoneId,
            clienteTelefono: from,
            clienteNombre,
            direccion: "IN",
            contenido: texto,
            tipo,
            metaMessageId: msg?.id || null,
          });

          if (tipo !== "text") continue;
          if (destino.status === "INACTIVE" || destino.status === "PAUSED") {
            continue;
          }

          const resultado = await procesarMensajeEntrante({
            rubro: destino.rubro,
            empresaId: destino.empresaId,
            telefono: from,
            mensaje: texto,
            phoneNumberId: activePhoneId,
            adminPhone: destino.adminPhone,
          });

          if (resultado?.silenciado) {
            continue;
          }

          if (resultado?.reply) {
            const envio = await enviarTextoWhatsApp({
              to: from,
              body: resultado.reply,
              phoneNumberId: activePhoneId,
              accessToken: destino.accessToken,
            });

            if (envio?.enviado) {
              await guardarMensajeWhatsApp({
                rubro: destino.rubro,
                empresaId: destino.empresaId,
                phoneNumberId: activePhoneId,
                clienteTelefono: from,
                clienteNombre,
                direccion: "OUT",
                contenido: resultado.reply,
                tipo: "text",
                metaMessageId: envio.metaMessageId || null,
              });
            }
          }

          if (
            resultado?.derivado &&
            resultado?.notificacionAdmin &&
            destino.adminPhone
          ) {
            await enviarTextoWhatsApp({
              to: destino.adminPhone,
              body: resultado.notificacionAdmin,
              phoneNumberId: activePhoneId,
              accessToken: destino.accessToken,
            });
          }
        }
      }
    }
  } catch (err) {
    console.error("[WHATSAPP WEBHOOK ERROR]", err);
  }
});

export default router;
