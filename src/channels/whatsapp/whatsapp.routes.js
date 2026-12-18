import { Router } from "express";
import { procesarMensajeEntrante } from "../../core/engine.js";
import {
  guardarMensajeWhatsApp,
  mensajeEntranteYaProcesado,
} from "../../core/mensajes.service.js";
import { obtenerDerivacionActiva } from "../../core/handoff.service.js";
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

const MENSAJE_ERROR =
  "Tuve un problema para procesar tu mensaje. Probá de nuevo en un momento 🙏";
const MENSAJE_SOLO_TEXTO =
  "Por ahora solo entiendo mensajes de texto 🙏 Escribime lo que necesitás y te ayudo.";
// Tipos con los que el cliente espera una respuesta pero que el bot no sabe leer.
const TIPOS_SIN_SOPORTE = new Set([
  "audio",
  "voice",
  "image",
  "video",
  "document",
  "sticker",
]);
// Para no contestar lo mismo 5 veces si manda 5 fotos seguidas.
const avisoSoloTexto = new Map();
const ESPERA_AVISO_MS = 10 * 60 * 1000;

function yaAvisadoSoloTexto(clave) {
  const ahora = Date.now();
  const antes = avisoSoloTexto.get(clave);
  if (antes && ahora - antes < ESPERA_AVISO_MS) return true;
  avisoSoloTexto.set(clave, ahora);
  if (avisoSoloTexto.size > 5000) {
    for (const [k, t] of avisoSoloTexto) {
      if (ahora - t >= ESPERA_AVISO_MS) avisoSoloTexto.delete(k);
    }
  }
  return false;
}

async function responder({ destino, activePhoneId, from, clienteNombre, texto }) {
  const envio = await enviarTextoWhatsApp({
    to: from,
    body: texto,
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
      contenido: texto,
      tipo: "text",
      metaMessageId: envio.metaMessageId || null,
    });
  }
  return envio;
}

// Procesa UN mensaje. Si algo falla, lo maneja el que llama sin afectar a los demás.
async function manejarMensaje({ msg, contacts, phoneNumberId, estado }) {
  const from = msg?.from;
  if (!from) return;

  const metaId = msg?.id || null;
  if (metaId) {
    if (enProceso.has(metaId)) return;
    if (await mensajeEntranteYaProcesado(metaId)) return;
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
  // Si más adelante algo falla, el que llama sabe a quién avisarle.
  estado.destino = destino;
  estado.activePhoneId = activePhoneId;
  estado.from = from;
  estado.clienteNombre = clienteNombre;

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

  if (destino.status === "INACTIVE" || destino.status === "PAUSED") return;

  if (tipo !== "text") {
    if (!TIPOS_SIN_SOPORTE.has(tipo)) return;
    // Si lo está atendiendo una persona, el bot no se mete.
    const derivacion = await obtenerDerivacionActiva({
      rubro: destino.rubro,
      empresaId: destino.empresaId,
      telefono: from,
    });
    if (derivacion) return;
    const clave = `${destino.rubro}:${destino.empresaId}:${from}`;
    if (yaAvisadoSoloTexto(clave)) return;
    await responder({ destino, activePhoneId, from, clienteNombre, texto: MENSAJE_SOLO_TEXTO });
    return;
  }

  const resultado = await procesarMensajeEntrante({
    rubro: destino.rubro,
    empresaId: destino.empresaId,
    telefono: from,
    mensaje: texto,
    phoneNumberId: activePhoneId,
    adminPhone: destino.adminPhone,
  });

  if (resultado?.silenciado) return;

  if (resultado?.reply) {
    await responder({ destino, activePhoneId, from, clienteNombre, texto: resultado.reply });
  }

  if (resultado?.derivado && resultado?.notificacionAdmin && destino.adminPhone) {
    await enviarTextoWhatsApp({
      to: destino.adminPhone,
      body: resultado.notificacionAdmin,
      phoneNumberId: activePhoneId,
      accessToken: destino.accessToken,
    });
  }
}

router.post("/webhook", requireMetaSignature, async (req, res) => {
  res.status(200).json({ ok: true });

  const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value || {};
      const phoneNumberId = value?.metadata?.phone_number_id || null;
      const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
      const messages = Array.isArray(value?.messages) ? value.messages : [];

      for (const msg of messages) {
        const estado = {};
        try {
          await manejarMensaje({ msg, contacts, phoneNumberId, estado });
        } catch (err) {
          // Un mensaje que falla no frena a los demás; el cliente recibe un aviso.
          console.error("[WHATSAPP WEBHOOK ERROR]", msg?.id, err);
          if (estado.destino && estado.from) {
            try {
              await responder({
                destino: estado.destino,
                activePhoneId: estado.activePhoneId,
                from: estado.from,
                clienteNombre: estado.clienteNombre,
                texto: MENSAJE_ERROR,
              });
            } catch (e2) {
              console.error("[WHATSAPP] No se pudo avisar del error", e2?.message);
            }
          }
        }
      }
    }
  }
});

export default router;
