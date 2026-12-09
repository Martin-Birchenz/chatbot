import pool from "../config/db.js";
import { obtenerTenantPorRubroYEmpresa } from "./tenants.store.js";

let tablaMensajesLista = false;

export async function asegurarTablaMensajes() {
  if (tablaMensajesLista) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS wa_mensajes (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      rubro VARCHAR(40) NOT NULL,
      empresa_id INT NOT NULL,
      phone_number_id VARCHAR(80) NULL,
      cliente_telefono VARCHAR(40) NOT NULL,
      cliente_nombre VARCHAR(140) NULL,
      direccion ENUM('IN', 'OUT') NOT NULL,
      contenido LONGTEXT NOT NULL,
      tipo VARCHAR(30) NOT NULL DEFAULT 'text',
      meta_message_id VARCHAR(120) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_tenant_chat_fecha (rubro, empresa_id, cliente_telefono, created_at),
      INDEX idx_tenant_fecha (rubro, empresa_id, created_at),
      INDEX idx_meta_msg_id (meta_message_id)
    )
  `);

  tablaMensajesLista = true;
}

// Meta reintenta webhooks si no respondemos rápido: evitamos procesar dos veces el mismo mensaje.
export async function mensajeEntranteYaProcesado(metaMessageId) {
  if (!metaMessageId) return false;
  await asegurarTablaMensajes();
  const [rows] = await pool.query(
    `SELECT id FROM wa_mensajes WHERE meta_message_id = ? AND direccion = 'IN' LIMIT 1`,
    [String(metaMessageId).slice(0, 120)],
  );
  return rows.length > 0;
}

export function normalizarTelefono(tel = "") {
  return String(tel || "").replace(/\D/g, "");
}

export async function guardarMensajeWhatsApp({
  rubro,
  empresaId,
  phoneNumberId = null,
  clienteTelefono,
  clienteNombre = null,
  direccion,
  contenido,
  tipo = "text",
  metaMessageId = null,
}) {
  await asegurarTablaMensajes();

  const tel =
    normalizarTelefono(clienteTelefono) || String(clienteTelefono || "");
  const dir = direccion === "OUT" ? "OUT" : "IN";
  const textoContenido =
    typeof contenido === "string" ? contenido : JSON.stringify(contenido ?? "");

  const [res] = await pool.query(
    `INSERT INTO wa_mensajes
      (rubro, empresa_id, phone_number_id, cliente_telefono, cliente_nombre, direccion, contenido, tipo, meta_message_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(rubro || "general")
        .trim()
        .toLowerCase(),
      Number(empresaId || 1),
      phoneNumberId ? String(phoneNumberId) : null,
      tel,
      clienteNombre ? String(clienteNombre).slice(0, 140) : null,
      dir,
      textoContenido,
      String(tipo || "text").slice(0, 30),
      metaMessageId ? String(metaMessageId).slice(0, 120) : null,
    ],
  );

  return {
    id: res.insertId,
    rubro: String(rubro || "general")
      .trim()
      .toLowerCase(),
    empresaId: Number(empresaId || 1),
    phoneNumberId: phoneNumberId || null,
    clienteTelefono: tel,
    clienteNombre: clienteNombre || null,
    direccion: dir,
    contenido: textoContenido,
    tipo: String(tipo || "text"),
    metaMessageId: metaMessageId || null,
  };
}

export async function listarConversaciones({ rubro, empresaId, limit = 50 }) {
  await asegurarTablaMensajes();

  const rubroClean = String(rubro || "")
    .trim()
    .toLowerCase();
  const empId = Number(empresaId);
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);

  const [rows] = await pool.query(
    `SELECT
       m.cliente_telefono,
       (
         SELECT m2.cliente_nombre
         FROM wa_mensajes m2
         WHERE m2.rubro = m.rubro
           AND m2.empresa_id = m.empresa_id
           AND m2.cliente_telefono = m.cliente_telefono
           AND m2.cliente_nombre IS NOT NULL
           AND m2.cliente_nombre != ''
         ORDER BY m2.id DESC
         LIMIT 1
       ) AS cliente_nombre,
       m.contenido AS ultimo_mensaje,
       m.direccion AS ultima_direccion,
       m.tipo AS ultimo_tipo,
       m.created_at AS ultima_fecha,
       (
         SELECT COUNT(*)
         FROM wa_mensajes m3
         WHERE m3.rubro = m.rubro
           AND m3.empresa_id = m.empresa_id
           AND m3.cliente_telefono = m.cliente_telefono
       ) AS total_mensajes
     FROM wa_mensajes m
     INNER JOIN (
       SELECT cliente_telefono, MAX(id) AS max_id
       FROM wa_mensajes
       WHERE rubro = ? AND empresa_id = ?
       GROUP BY cliente_telefono
     ) ult ON ult.max_id = m.id
     WHERE m.rubro = ? AND m.empresa_id = ?
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ?`,
    [rubroClean, empId, rubroClean, empId, safeLimit],
  );

  return rows;
}

export async function obtenerHistorialChat({
  rubro,
  empresaId,
  telefono,
  limit = 100,
}) {
  await asegurarTablaMensajes();

  const rubroClean = String(rubro || "")
    .trim()
    .toLowerCase();
  const empId = Number(empresaId);
  const tel = normalizarTelefono(telefono);
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);

  const [rows] = await pool.query(
    `SELECT *
     FROM (
       SELECT
         id,
         rubro,
         empresa_id,
         phone_number_id,
         cliente_telefono,
         cliente_nombre,
         direccion,
         contenido,
         tipo,
         meta_message_id,
         created_at
       FROM wa_mensajes
       WHERE rubro = ?
         AND empresa_id = ?
         AND cliente_telefono = ?
       ORDER BY id DESC
       LIMIT ?
     ) AS ultimos
     ORDER BY id ASC`,
    [rubroClean, empId, tel, safeLimit],
  );

  return rows;
}

export async function resolverCredencialesTenant({ rubro, empresaId }) {
  const rubroClean = String(rubro || "")
    .trim()
    .toLowerCase();
  const empId = Number(empresaId);

  if (!rubroClean || !Number.isInteger(empId) || empId <= 0) {
    throw new Error("Debe enviar rubro y empresaId válidos");
  }

  const tenant = await obtenerTenantPorRubroYEmpresa(rubroClean, empId);

  if (!tenant) {
    throw new Error("No existe un tenant registrado para esta empresa");
  }

  if (!tenant.phone_number_id || !tenant.access_token) {
    throw new Error(
      "El tenant no tiene número o token de WhatsApp configurado",
    );
  }

  if (tenant.status !== "ACTIVE") {
    throw new Error("El número de WhatsApp de esta empresa no está activo");
  }

  return {
    rubro: rubroClean,
    empresaId: empId,
    phoneNumberId: tenant.phone_number_id,
    wabaId: tenant.waba_id || null,
    accessToken: tenant.access_token,
    adminPhone: tenant.admin_phone,
    status: tenant.status,
  };
}
