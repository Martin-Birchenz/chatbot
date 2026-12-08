import { resolverTenantPorPhoneNumberId } from "../../core/tenants.store.js";

const GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || "v21.0";

export async function resolverDestinoPorPhoneNumberId(phoneNumberId) {
  const tenant = await resolverTenantPorPhoneNumberId(phoneNumberId);
  return {
    rubro: tenant.rubro,
    empresaId: tenant.empresaId,
    phoneNumberId: tenant.phoneNumberId || phoneNumberId || null,
    wabaId: tenant.wabaId || null,
    accessToken: tenant.accessToken || process.env.WHATSAPP_TOKEN || null,
    adminPhone: tenant.adminPhone || null,
    status: tenant.status || "ACTIVE",
    nombreCliente: tenant.nombreCliente || null,
    source: tenant.source,
  };
}

export async function enviarTextoWhatsApp({
  to,
  body,
  phoneNumberId,
  accessToken = null,
}) {
  const senderId = phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
  let token = accessToken || process.env.WHATSAPP_TOKEN;

  if (!token && senderId) {
    const tenant = await resolverTenantPorPhoneNumberId(senderId);
    token = tenant.accessToken || process.env.WHATSAPP_TOKEN;
  }

  if (!token || !senderId) {
    console.warn("[WHATSAPP] Falta accessToken o phoneNumberId");
    return {
      enviado: false,
      motivo: "Faltan credenciales de WhatsApp para el tenant/entorno",
    };
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${senderId}/messages`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: String(to).replace(/\D/g, ""),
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

  const metaMessageId = Array.isArray(data?.messages)
    ? data.messages[0]?.id || null
    : null;

  return { enviado: true, metaMessageId, data };
}
