import { resolverCredencialesTenant } from "./mensajes.service.js";

const GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || "v21.0";

export async function listarTemplatesWhatsApp({ rubro, empresaId }) {
  const creds = await resolverCredencialesTenant({ rubro, empresaId });

  if (!creds.wabaId || !creds.accessToken) {
    throw new Error(
      "El tenant seleccionado no tiene wabaId o accessToken configurado",
    );
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(
    creds.wabaId,
  )}/message_templates?limit=100`;

  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${creds.accessToken}`,
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data?.error?.message || "Error al consultar templates en Meta Graph API",
    );
    err.statusCode = res.status;
    err.metaError = data;
    throw err;
  }

  const items = Array.isArray(data?.data) ? data.data : [];
  return items.map((tpl) => {
    const bodyComp = Array.isArray(tpl.components)
      ? tpl.components.find((c) => c.type === "BODY")
      : null;

    return {
      id: tpl.id,
      name: tpl.name,
      category: tpl.category,
      language: tpl.language,
      status: tpl.status,
      qualityScore: tpl.quality_score || null,
      bodyText: bodyComp?.text || "",
    };
  });
}

export async function crearTemplateWhatsApp({
  rubro,
  empresaId,
  name,
  category = "UTILITY",
  language = "es_AR",
  bodyText,
}) {
  const creds = await resolverCredencialesTenant({ rubro, empresaId });

  if (!creds.wabaId || !creds.accessToken) {
    throw new Error(
      "El tenant seleccionado no tiene wabaId o accessToken configurado",
    );
  }

  const cleanName = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");

  const cleanCategory = String(category || "UTILITY").toUpperCase();
  const cleanLanguage = String(language || "es_AR").trim();
  const cleanBody = String(bodyText || "").trim();

  if (!cleanName) {
    throw new Error("Debe enviar un name válido para el template");
  }
  if (!["UTILITY", "MARKETING", "AUTHENTICATION"].includes(cleanCategory)) {
    throw new Error("category debe ser UTILITY, MARKETING o AUTHENTICATION");
  }
  if (!cleanBody) {
    throw new Error("Debe enviar bodyText para el template");
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(
    creds.wabaId,
  )}/message_templates`;

  const payload = {
    name: cleanName,
    category: cleanCategory,
    language: cleanLanguage,
    components: [
      {
        type: "BODY",
        text: cleanBody,
      },
    ],
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data?.error?.message || "Error al crear template en Meta Graph API",
    );
    err.statusCode = res.status;
    err.metaError = data;
    throw err;
  }

  return {
    id: data.id || null,
    name: cleanName,
    category: cleanCategory,
    language: cleanLanguage,
    status: data.status || "PENDING",
    bodyText: cleanBody,
    raw: data,
  };
}
