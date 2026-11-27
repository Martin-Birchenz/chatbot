export function resolverDestinoGreenApi(idInstance) {
  const rawMap = process.env.GREENAPI_RUBRO_MAP;
  if (rawMap && idInstance) {
    try {
      const parsed = JSON.parse(rawMap);
      if (parsed[String(idInstance)]) {
        return parsed[String(idInstance)];
      }
    } catch {
      // Si el JSON del env no es válido, cae al fallback
    }
  }

  return {
    rubro: process.env.GREENAPI_DEFAULT_RUBRO || "mayorista",
    empresaId: Number(process.env.GREENAPI_DEFAULT_EMPRESA_ID || 1),
  };
}

function normalizarChatIdAFormatoGreen(telefonoOChatId = "") {
  const str = String(telefonoOChatId).trim();
  if (str.includes("@")) return str;
  const digits = str.replace(/\D/g, "");
  return `${digits}@c.us`;
}

export async function enviarMensajeGreenApi({
  chatId,
  message,
  idInstance,
  apiTokenInstance,
}) {
  const instanceId = idInstance || process.env.GREENAPI_INSTANCE_ID;
  const token = apiTokenInstance || process.env.GREENAPI_API_TOKEN;
  const apiUrl = (
    process.env.GREENAPI_API_URL || "https://api.green-api.com"
  ).replace(/\/+$/, "");

  if (!instanceId || !token) {
    console.warn("[GREENAPI] Falta GREENAPI_INSTANCE_ID o GREENAPI_API_TOKEN");
    return { enviado: false, motivo: "Faltan credenciales de Green API" };
  }

  const targetChatId = normalizarChatIdAFormatoGreen(chatId);
  const url = `${apiUrl}/waInstance${instanceId}/sendMessage/${token}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chatId: targetChatId,
      message: String(message || ""),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[GREENAPI SEND ERROR]", res.status, data);
    return { enviado: false, status: res.status, error: data };
  }

  return { enviado: true, data };
}
