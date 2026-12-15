// Adaptador de GestorMayorista: habla con la API del sistema, no con su base de datos.
//
// Así cada pedido de WhatsApp pasa por las mismas reglas que uno tomado en la app:
// lista de precios del comercio, límite de crédito, débito en cuenta corriente,
// numeración P-000001, stock y auditoría.
//
// Variables de entorno:
//   MAYORISTA_API_URL  URL de la API, terminada en /api/v1 (ej. https://api.gestormayorista.com.ar/api/v1)
//   BOT_API_KEY        la misma clave que tiene configurada el backend de GestorMayorista

const TIMEOUT_MS = 15000;

// Para poder probar sin red
let transporte = (url, opciones) => fetch(url, opciones);
export function usarTransporte(fn) {
  transporte = fn || ((url, opciones) => fetch(url, opciones));
}

function config() {
  const base = String(process.env.MAYORISTA_API_URL || "").replace(/\/+$/, "");
  const clave = process.env.BOT_API_KEY;
  if (!base || !clave) {
    const err = new Error("Falta configurar MAYORISTA_API_URL o BOT_API_KEY en el motor de chatbots.");
    err.configuracion = true;
    throw err;
  }
  return { base, clave };
}

async function llamar(distribuidoraId, ruta, { method = "GET", body } = {}) {
  const { base, clave } = config();
  const res = await transporte(`${base}/bot/${Number(distribuidoraId)}${ruta}`, {
    method,
    headers: {
      Authorization: `Bearer ${clave}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok || !json?.success) {
    const err = new Error(json?.message || `La API de GestorMayorista respondió ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json.data;
}

export async function obtenerContextoMayorista(distribuidoraId, telefono) {
  try {
    return await llamar(distribuidoraId, `/contexto?telefono=${encodeURIComponent(telefono)}`);
  } catch (err) {
    if (err.status === 404) return { valida: false, motivo: "Distribuidora inexistente o inactiva" };
    console.error("[mayorista] contexto:", err.message);
    return {
      valida: false,
      motivo: "Ahora no puedo consultar el sistema de la distribuidora. Probá de nuevo en unos minutos.",
    };
  }
}

/** Catálogo activo con el precio de la lista. Con teléfono, la lista del comercio. */
export async function obtenerProductosMayorista(distribuidoraId, { telefono, lista } = {}) {
  const q = telefono ? `telefono=${encodeURIComponent(telefono)}` : `lista=${encodeURIComponent(lista || "MINORISTA")}`;
  const data = await llamar(distribuidoraId, `/productos?${q}`);
  return data.productos || [];
}

export async function registrarPedidoMayorista({ distribuidoraId, items, telefono, referencia }) {
  try {
    const data = await llamar(distribuidoraId, "/pedidos", {
      method: "POST",
      body: {
        telefono,
        referencia,
        items: items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })),
      },
    });
    if (!data.ok) return { ok: false, motivo: data.motivo };
    return {
      ok: true,
      pedidoId: data.pedidoId,
      numeroPedido: data.numeroPedido,
      estado: data.estado,
      superaCredito: data.superaCredito,
      total: data.total,
      items,
    };
  } catch (err) {
    console.error("[mayorista] pedido:", err.message);
    return {
      ok: false,
      motivo: "No pude comunicarme con el sistema de la distribuidora. Tu pedido sigue armado: escribí *confirmar* en unos minutos.",
    };
  }
}

/** Últimos pedidos de ese teléfono (para "¿cómo viene mi pedido?"). */
export async function ultimosPedidosMayorista(distribuidoraId, telefono) {
  return llamar(distribuidoraId, `/pedidos?telefono=${encodeURIComponent(telefono)}`);
}
