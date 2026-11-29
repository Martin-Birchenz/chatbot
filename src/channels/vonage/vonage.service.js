import { Vonage } from "@vonage/server-sdk";
import { WhatsAppText } from "@vonage/messages";

const RUBROS_VALIDOS = new Set([
  "agro",
  "gestorcar",
  "mayorista",
  "ecommerce_mt",
  "nudo",
  "general",
]);

function normalizarTelefono(valor = "") {
  return String(valor || "").replace(/\D/g, "");
}

export function resolverDestinoVonage(toNumber) {
  const destinoLimpio = normalizarTelefono(toNumber);

  // Mapa opcional por número de destino (ej: {"5491176850348":{"rubro":"gestorcar","empresaId":1}})
  const rawMap = process.env.VONAGE_NUMBER_MAP;
  if (rawMap && destinoLimpio) {
    try {
      const parsed = JSON.parse(rawMap);
      const match =
        parsed[destinoLimpio] || parsed[String(toNumber || "").trim()];
      if (match && RUBROS_VALIDOS.has(match.rubro)) {
        return {
          rubro: match.rubro,
          empresaId: Number(match.empresaId || 1),
        };
      }
    } catch {
      // Si el JSON del env no es válido, cae al fallback
    }
  }

  const defaultRubro = process.env.VONAGE_DEFAULT_RUBRO || "general";
  return {
    rubro: RUBROS_VALIDOS.has(defaultRubro) ? defaultRubro : "general",
    empresaId: Number(process.env.VONAGE_DEFAULT_EMPRESA_ID || 1),
  };
}

function crearClienteVonage() {
  const applicationId = process.env.VONAGE_APPLICATION_ID;

  const privateKey = process.env.VONAGE_PRIVATE_KEY
    ? process.env.VONAGE_PRIVATE_KEY.replace(/\\n/g, "\n")
    : process.env.VONAGE_PRIVATE_KEY_PATH;

  if (!applicationId || !privateKey) {
    return null;
  }

  return new Vonage(
    { applicationId, privateKey },
    {
      apiHost: "https://messages-sandbox.nexmo.com",
    },
  );
}

export async function enviarMensajeVonage({ to, from, text }) {
  const client = crearClienteVonage();
  const sender = normalizarTelefono(from || process.env.VONAGE_WHATSAPP_NUMBER);
  const recipient = normalizarTelefono(to);

  if (!client || !sender || !recipient) {
    console.warn(
      "[VONAGE] Faltan credenciales o números (from/to) para enviar",
    );
    return { enviado: false, motivo: "Falta configuración de Vonage" };
  }

  const { messageUUID } = await client.messages.send(
    new WhatsAppText({
      from: sender,
      to: recipient,
      text: String(text || ""),
    }),
  );

  return { enviado: true, messageUUID };
}
