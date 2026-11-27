import { Router } from "express";
import { procesarMensajeEntrante } from "../../core/engine.js";
import {
  enviarMensajeGreenApi,
  resolverDestinoGreenApi,
} from "./greenapi.service.js";

const router = Router();

router.post("/webhook", async (req, res) => {
  // Respondemos 200 rápido para que Green API no reintente
  res.status(200).json({ ok: true });

  try {
    const body = req.body || {};
    const typeWebhook = body.typeWebhook;

    const tiposEntrantes = new Set([
      "incomingMessageReceived",
      "incomingMessage",
    ]);
    if (!tiposEntrantes.has(typeWebhook)) {
      return;
    }

    const senderData = body.senderData || {};
    const messageData = body.messageData || {};
    const chatId = senderData.chatId || "";

    // Ignoramos grupos y estados
    if (!chatId.endsWith("@c.us")) {
      return;
    }

    const typeMessage = messageData.typeMessage;
    let texto = "";

    if (typeMessage === "textMessage") {
      texto = messageData.textMessageData?.textMessage || "";
    } else if (typeMessage === "extendedTextMessage") {
      texto = messageData.extendedTextMessageData?.text || "";
    } else {
      return;
    }

    texto = String(texto).trim();
    if (!texto) return;

    const telefono = (senderData.sender || chatId).replace(/@c\.us$/i, "");
    const idInstance = body.instanceData?.idInstance || null;
    const { rubro, empresaId } = resolverDestinoGreenApi(idInstance);

    const resultado = await procesarMensajeEntrante({
      rubro,
      empresaId,
      telefono,
      mensaje: texto,
    });

    if (resultado?.reply) {
      await enviarMensajeGreenApi({
        chatId,
        message: resultado.reply,
        idInstance,
      });
    }
  } catch (err) {
    console.error("[GREENAPI WEBHOOK ERROR]", err);
  }
});

export default router;
