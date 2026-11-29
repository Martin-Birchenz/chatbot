import { Router } from "express";
import { procesarMensajeEntrante } from "../../core/engine.js";
import {
  enviarMensajeTwilio,
  resolverDestinoTwilio,
} from "./twilio.service.js";

const router = Router();

router.post("/webhook", async (req, res) => {
  res.status(200).send("OK");

  try {
    const body = req.body || {};
    const texto = String(body.Body || "").trim();
    if (!texto) return;

    const fromRaw = body.From || "";
    const toRaw = body.To || "";
    const telefono = String(fromRaw)
      .replace(/^whatsapp:/i, "")
      .replace(/\D/g, "");

    if (!telefono) return;

    const { rubro, empresaId } = resolverDestinoTwilio(toRaw);

    const resultado = await procesarMensajeEntrante({
      rubro,
      empresaId,
      telefono,
      mensaje: texto,
    });

    if (resultado?.reply) {
      await enviarMensajeTwilio({
        to: fromRaw,
        body: resultado.reply,
      });
    }
  } catch (err) {
    console.error("[TWILIO WEBHOOK ERROR]", err);
  }
});

export default router;
