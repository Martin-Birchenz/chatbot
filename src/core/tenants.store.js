import pool from "../config/db.js";

const RUBROS_SOPORTADOS = new Set([
  "agro",
  "gestorcar",
  "mayorista",
  "ecommerce_mt",
  "nudo",
  "sportcore",
  "general",
]);

let tablasInicializadas = false;

export async function asegurarTablasMultiTenant() {
  if (tablasInicializadas) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_tenants (
      id INT AUTO_INCREMENT PRIMARY KEY,
      rubro VARCHAR(40) NOT NULL,
      empresa_id INT NOT NULL,
      nombre_cliente VARCHAR(140) NULL,
      phone_number_id VARCHAR(80) NULL,
      waba_id VARCHAR(80) NULL,
      display_phone VARCHAR(40) NULL,
      access_token TEXT NULL,
      admin_phone VARCHAR(40) NULL,
      status ENUM('ACTIVE', 'PAUSED', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
      metadata JSON NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_phone_number (phone_number_id),
      INDEX idx_rubro_empresa (rubro, empresa_id),
      INDEX idx_status (status)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_handoffs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      rubro VARCHAR(40) NOT NULL,
      empresa_id INT NOT NULL,
      phone_number_id VARCHAR(80) NULL,
      telefono VARCHAR(40) NOT NULL,
      admin_phone VARCHAR(40) NULL,
      motivo VARCHAR(255) NULL,
      estado ENUM('DERIVADO', 'RESUELTO') NOT NULL DEFAULT 'DERIVADO',
      paused_until DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME NULL,
      INDEX idx_chat_estado (rubro, empresa_id, telefono, estado)
    )
  `);

  tablasInicializadas = true;
}

function resolverDesdeEnvFallback(phoneNumberId) {
  const rawMap = process.env.WHATSAPP_RUBRO_MAP;
  if (rawMap && phoneNumberId) {
    try {
      const parsed = JSON.parse(rawMap);
      const entry = parsed[String(phoneNumberId)];
      if (entry) {
        return {
          rubro: entry.rubro || process.env.WHATSAPP_DEFAULT_RUBRO || "general",
          empresaId: Number(
            entry.empresaId ??
              entry.empresa_id ??
              process.env.WHATSAPP_DEFAULT_EMPRESA_ID ??
              1,
          ),
          phoneNumberId: String(phoneNumberId),
          wabaId: entry.wabaId || entry.waba_id || null,
          accessToken:
            entry.accessToken ||
            entry.access_token ||
            process.env.WHATSAPP_TOKEN ||
            null,
          adminPhone: entry.adminPhone || entry.admin_phone || null,
          status: entry.status || "ACTIVE",
          source: "env_map",
        };
      }
    } catch {
      // Ignora JSON inválido y cae al default
    }
  }

  return {
    rubro: process.env.WHATSAPP_DEFAULT_RUBRO || "general",
    empresaId: Number(process.env.WHATSAPP_DEFAULT_EMPRESA_ID || 1),
    phoneNumberId: phoneNumberId
      ? String(phoneNumberId)
      : process.env.WHATSAPP_PHONE_NUMBER_ID || null,
    wabaId: process.env.WHATSAPP_WABA_ID || null,
    accessToken: process.env.WHATSAPP_TOKEN || null,
    adminPhone: process.env.WHATSAPP_DEFAULT_ADMIN_PHONE || null,
    status: "ACTIVE",
    source: "env_default",
  };
}

export async function resolverTenantPorPhoneNumberId(phoneNumberId) {
  await asegurarTablasMultiTenant();

  if (!phoneNumberId) {
    throw new Error("phone_number_id no proporcionado");
  }

  const [rows] = await pool.query(
    `SELECT
       id,
       rubro,
       empresa_id,
       nombre_cliente,
       phone_number_id,
       waba_id,
       display_phone,
       access_token,
       admin_phone,
       status
     FROM whatsapp_tenants
     WHERE phone_number_id = ?
     LIMIT 1`,
    [String(phoneNumberId)],
  );

  if (!rows[0]) {
    throw new Error(`Número de WhatsApp no registrado: ${phoneNumberId}`);
  }

  const row = rows[0];

  return {
    id: row.id,
    rubro: row.rubro,
    empresaId: Number(row.empresa_id),
    nombreCliente: row.nombre_cliente,
    phoneNumberId: row.phone_number_id,
    wabaId: row.waba_id,
    displayPhone: row.display_phone,
    accessToken: row.access_token,
    adminPhone: row.admin_phone,
    status: row.status,
    source: "database",
  };
}

export async function obtenerTenantPorRubroYEmpresa(rubro, empresaId) {
  await asegurarTablasMultiTenant();
  const [rows] = await pool.query(
    `SELECT
       id,
       rubro,
       empresa_id,
       nombre_cliente,
       phone_number_id,
       waba_id,
       display_phone,
       access_token,
       admin_phone,
       status
     FROM whatsapp_tenants
     WHERE rubro = ? AND empresa_id = ?
     ORDER BY id DESC
     LIMIT 1`,
    [String(rubro), Number(empresaId)],
  );
  return rows[0] || null;
}

export async function vincularClienteWhatsApp(payload = {}) {
  await asegurarTablasMultiTenant();

  const rubro = String(payload.rubro || "")
    .trim()
    .toLowerCase();
  const empresaId = Number(payload.empresaId ?? payload.empresa_id);
  const phoneNumberId =
    payload.phoneNumberId || payload.phone_number_id || null;
  const wabaId = payload.wabaId || payload.waba_id || null;
  const displayPhone = payload.displayPhone || payload.display_phone || null;
  const nombreCliente = payload.nombreCliente || payload.nombre_cliente || null;
  const accessToken = payload.accessToken || payload.access_token || null;
  const adminPhone = payload.adminPhone || payload.admin_phone || null;
  const status = ["ACTIVE", "PAUSED", "INACTIVE"].includes(
    String(payload.status || "ACTIVE").toUpperCase(),
  )
    ? String(payload.status || "ACTIVE").toUpperCase()
    : "ACTIVE";

  if (!RUBROS_SOPORTADOS.has(rubro)) {
    throw new Error(`Rubro inválido o no soportado: "${rubro}"`);
  }
  if (!Number.isInteger(empresaId) || empresaId <= 0) {
    throw new Error("empresaId debe ser un entero positivo");
  }

  if (phoneNumberId) {
    await pool.query(
      `INSERT INTO whatsapp_tenants
        (rubro, empresa_id, nombre_cliente, phone_number_id, waba_id, display_phone, access_token, admin_phone, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         rubro = VALUES(rubro),
         empresa_id = VALUES(empresa_id),
         nombre_cliente = COALESCE(VALUES(nombre_cliente), nombre_cliente),
         waba_id = COALESCE(VALUES(waba_id), waba_id),
         display_phone = COALESCE(VALUES(display_phone), display_phone),
         access_token = COALESCE(VALUES(access_token), access_token),
         admin_phone = COALESCE(VALUES(admin_phone), admin_phone),
         status = VALUES(status)`,
      [
        rubro,
        empresaId,
        nombreCliente,
        String(phoneNumberId),
        wabaId ? String(wabaId) : null,
        displayPhone ? String(displayPhone) : null,
        accessToken,
        adminPhone ? String(adminPhone) : null,
        status,
      ],
    );

    return resolverTenantPorPhoneNumberId(String(phoneNumberId));
  }

  const [res] = await pool.query(
    `INSERT INTO whatsapp_tenants
      (rubro, empresa_id, nombre_cliente, phone_number_id, waba_id, display_phone, access_token, admin_phone, status)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    [
      rubro,
      empresaId,
      nombreCliente,
      wabaId ? String(wabaId) : null,
      displayPhone ? String(displayPhone) : null,
      accessToken,
      adminPhone ? String(adminPhone) : null,
      status,
    ],
  );

  return {
    id: res.insertId,
    rubro,
    empresaId,
    nombreCliente,
    phoneNumberId: null,
    wabaId,
    displayPhone,
    adminPhone,
    status,
    source: "database",
  };
}

export async function actualizarEstadoTenant({ id, phoneNumberId, status }) {
  await asegurarTablasMultiTenant();
  const estado = String(status || "").toUpperCase();
  if (!["ACTIVE", "PAUSED", "INACTIVE"].includes(estado)) {
    throw new Error(`Estado inválido: "${estado}"`);
  }

  if (phoneNumberId) {
    await pool.query(
      `UPDATE whatsapp_tenants SET status = ? WHERE phone_number_id = ?`,
      [estado, String(phoneNumberId)],
    );
    return resolverTenantPorPhoneNumberId(String(phoneNumberId));
  }

  if (id) {
    await pool.query(`UPDATE whatsapp_tenants SET status = ? WHERE id = ?`, [
      estado,
      Number(id),
    ]);
    const [rows] = await pool.query(
      `SELECT id, rubro, empresa_id, nombre_cliente, phone_number_id, waba_id, display_phone, admin_phone, status
       FROM whatsapp_tenants WHERE id = ? LIMIT 1`,
      [Number(id)],
    );
    return rows[0] || null;
  }

  throw new Error("Debe indicar id o phoneNumberId");
}

export async function listarTenantsWhatsApp() {
  await asegurarTablasMultiTenant();
  const [rows] = await pool.query(
    `SELECT
       id,
       rubro,
       empresa_id,
       nombre_cliente,
       phone_number_id,
       waba_id,
       display_phone,
       admin_phone,
       status,
       created_at,
       updated_at
     FROM whatsapp_tenants
     ORDER BY id DESC`,
  );
  return rows;
}

export async function eliminarTenantWhatsApp({ rubro, empresaId }) {
  await asegurarTablasMultiTenant();

  const rubroClean = String(rubro || "")
    .trim()
    .toLowerCase();
  const empId = Number(empresaId);

  if (!rubroClean || !Number.isInteger(empId) || empId <= 0) {
    throw new Error("Debe indicar rubro y empresaId válidos");
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id FROM whatsapp_tenants
       WHERE rubro = ? AND empresa_id = ?
       FOR UPDATE`,
      [rubroClean, empId],
    );

    if (!rows.length) {
      throw new Error("No existe ese tenant");
    }

    await connection.query(
      `DELETE FROM whatsapp_handoffs
       WHERE rubro = ? AND empresa_id = ?`,
      [rubroClean, empId],
    );

    await connection.query(
      `DELETE FROM whatsapp_tenants
       WHERE rubro = ? AND empresa_id = ?`,
      [rubroClean, empId],
    );

    await connection.commit();

    return { eliminado: true, rubro: rubroClean, empresaId: empId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
