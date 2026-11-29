import { Router } from "express";
import { procesarMensajeEntrante } from "../../core/engine.js";
import {
  enviarMensajeVonage,
  resolverDestinoVonage,
} from "./vonage.service.js";

const router = Router();

router.post("/status", (req, res) => {
  res.status(200).json({ ok: true });
});

router.post("/inbound", async (req, res) => {
  res.status(200).json({ ok: true });

  try {
    const body = req.body || {};
    const channel = String(body.channel || "whatsapp").toLowerCase();
    if (channel !== "whatsapp") {
      return;
    }

    const messageType = String(body.message_type || "text").toLowerCase();
    const texto = messageType === "text" ? String(body.text || "").trim() : "";

    if (!texto) {
      return;
    }

    const telefono = String(body.from || "").replace(/\D/g, "");
    const numeroDestino = String(body.to || "").replace(/\D/g, "");
    if (!telefono) {
      return;
    }

    const { rubro, empresaId } = resolverDestinoVonage(numeroDestino);

    const resultado = await procesarMensajeEntrante({
      rubro,
      empresaId,
      telefono,
      mensaje: texto,
    });

    if (resultado?.reply) {
      await enviarMensajeVonage({
        to: telefono,
        from: numeroDestino || process.env.VONAGE_WHATSAPP_NUMBER,
        text: resultado.reply,
      });
    }
  } catch (err) {
    console.error("[VONAGE WEBHOOK ERROR]", err);
  }
});

export default router;
