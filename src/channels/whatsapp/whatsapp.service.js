const GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || "v21.0";

export function resolverDestinoPorPhoneNumberId(phoneNumberId) {
  const rawMap = process.env.WHATSAPP_RUBRO_MAP;
  if (rawMap && phoneNumberId) {
    try {
      const parsed = JSON.parse(rawMap);
      if (parsed[String(phoneNumberId)]) {
        return parsed[String(phoneNumberId)];
      }
    } catch {
      // Si el JSON del env está mal formado, cae al fallback
    }
  }

  return {
    rubro: process.env.WHATSAPP_DEFAULT_RUBRO || "mayorista",
    empresaId: Number(process.env.WHATSAPP_DEFAULT_EMPRESA_ID || 1),
  };
}

export async function enviarTextoWhatsApp({ to, body, phoneNumberId }) {
  const token = process.env.WHATSAPP_TOKEN;
  const senderId = phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !senderId) {
    console.warn("[WHATSAPP] Falta WHATSAPP_TOKEN o WHATSAPP_PHONE_NUMBER_ID");
    return {
      enviado: false,
      motivo: "Faltan credenciales de WhatsApp en entorno",
    };
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${senderId}/messages`;

  console.log(
    "[DEBUG WHATSAPP] Enviando desde senderId:",
    senderId,
    "| Destino:",
    to,
    "| Display:",
    phoneNumberId,
  );

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: String(to),
      type: "text",
      text: {
        preview_url: false,
        body: String(body || ""),
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[WHATSAPP SEND ERROR]", res.status, data);
    return { enviado: false, status: res.status, error: data };
  }

  return { enviado: true, data };
}
