import { Router } from "express";
import { procesarMensajeEntrante } from "../../core/engine.js";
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

router.post("/webhook", async (req, res) => {
  res.status(200).json({ ok: true });

  try {
    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value || {};
        const phoneNumberId = value?.metadata?.phone_number_id || null;
        const messages = Array.isArray(value?.messages) ? value.messages : [];

        for (const msg of messages) {
          const from = msg?.from;
          if (!from || msg.type !== "text") continue;

          const texto = msg?.text?.body || "";
          const destino = await resolverDestinoPorPhoneNumberId(phoneNumberId);

          if (destino.status === "INACTIVE" || destino.status === "PAUSED") {
            continue;
          }

          const resultado = await procesarMensajeEntrante({
            rubro: destino.rubro,
            empresaId: destino.empresaId,
            telefono: from,
            mensaje: texto,
            phoneNumberId: destino.phoneNumberId || phoneNumberId,
            adminPhone: destino.adminPhone,
          });

          if (resultado?.silenciado) {
            continue;
          }

          if (resultado?.reply) {
            await enviarTextoWhatsApp({
              to: from,
              body: resultado.reply,
              phoneNumberId: destino.phoneNumberId || phoneNumberId,
              accessToken: destino.accessToken,
            });
          }

          if (
            resultado?.derivado &&
            resultado?.notificacionAdmin &&
            destino.adminPhone
          ) {
            await enviarTextoWhatsApp({
              to: destino.adminPhone,
              body: resultado.notificacionAdmin,
              phoneNumberId: destino.phoneNumberId || phoneNumberId,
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
