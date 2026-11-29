export function resolverDestinoTwilio(toNumber = "") {
  const rawMap = process.env.TWILIO_RUBRO_MAP;
  if (rawMap && toNumber) {
    try {
      const parsed = JSON.parse(rawMap);
      const limpio = String(toNumber)
        .replace(/^whatsapp:/i, "")
        .trim();
      if (parsed[limpio] || parsed[toNumber]) {
        return parsed[limpio] || parsed[toNumber];
      }
    } catch {
      // Si el JSON del env no es válido, cae al fallback
    }
  }

  return {
    rubro: process.env.TWILIO_DEFAULT_RUBRO || "general",
    empresaId: Number(process.env.TWILIO_DEFAULT_EMPRESA_ID || 1),
  };
}

function normalizarNumeroTwilio(valor = "") {
  return String(valor)
    .replace(/^whatsapp:/i, "")
    .replace(/[^\d+]/g, "")
    .trim();
}

export async function enviarMensajeTwilio({ to, body, contentSid }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_WHATSAPP_FROM;
  const resolvedContentSid = contentSid;

  if (!accountSid || !authToken || !fromNumber) {
    console.warn(
      "[TWILIO] Falta TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN o TWILIO_WHATSAPP_FROM",
    );
    return { enviado: false, motivo: "Faltan credenciales de Twilio" };
  }

  const toLimpio = normalizarNumeroTwilio(to);
  const fromLimpio = normalizarNumeroTwilio(fromNumber);

  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const authHeader =
    "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64");

  const payload = {
    From: `whatsapp:${fromLimpio.replace(/^whatsapp:/i, "")}`,
    To: `whatsapp:${toLimpio.replace(/^whatsapp:/i, "")}`,
  };

  if (resolvedContentSid) {
    payload.ContentSid = resolvedContentSid;
  } else {
    payload.Body = String(body || "").trim();
  }

  if (!payload.ContentSid && !payload.Body) {
    return {
      enviado: false,
      motivo: "El mensaje está vacío",
    };
  }

  const params = new URLSearchParams(payload);

  console.log("[TWILIO OUTGOING]", {
    from: payload.From,
    to: payload.To,
    mode: payload.ContentSid ? "template" : "text",
    hasBody: Boolean(payload.Body),
    hasContentSid: Boolean(payload.ContentSid),
  });

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[TWILIO SEND ERROR]", res.status, data);
    return { enviado: false, status: res.status, error: data };
  }

  return { enviado: true, data };
}
