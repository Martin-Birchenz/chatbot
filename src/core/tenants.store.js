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

function normalizarStatusDb(rawStatus) {
  const val = String(rawStatus || "")
    .trim()
    .toUpperCase();
  if (val === "ACTIVE" || val === "ACTIVO" || val === "TRUE" || val === "1") {
    return "ACTIVE";
  }
  if (val === "PAUSED" || val === "PAUSADO") {
    return "PAUSED";
  }
  if (
    val === "INACTIVE" ||
    val === "INACTIVO" ||
    val === "FALSE" ||
    val === "0"
  ) {
    return "INACTIVE";
  }
  return null;
}

function mapTenantRow(row) {
  if (!row) return null;
  const hasToken =
    typeof row.has_token !== "undefined"
      ? Boolean(row.has_token)
      : Boolean(row.access_token);

  return {
    id: row.id,
    rubro: row.rubro,
    empresaId: Number(row.empresa_id),
    nombreMostrar: row.nombre_cliente || "",
    phoneNumberId: row.phone_number_id || null,
    wabaId: row.waba_id || null,
    displayPhone: row.display_phone || null,
    adminPhone: row.admin_phone || null,
    status: row.status,
    hasToken,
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
     ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, id DESC
     LIMIT 1`,
    [String(rubro).trim().toLowerCase(), Number(empresaId)],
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
  const nombreCliente =
    payload.nombreMostrar ??
    payload.nombre_mostrar ??
    payload.nombreCliente ??
    payload.nombre_cliente ??
    null;
  const accessToken = payload.accessToken || payload.access_token || null;
  const adminPhone = payload.adminPhone || payload.admin_phone || null;
  const status =
    normalizarStatusDb(payload.status ?? payload.estado) || "ACTIVE";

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

    const row = await resolverTenantPorPhoneNumberId(String(phoneNumberId));
    return {
      ...row,
      nombreMostrar: row.nombreCliente || "",
      hasToken: Boolean(row.accessToken),
    };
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
    nombreMostrar: nombreCliente || "",
    phoneNumberId: null,
    wabaId,
    displayPhone,
    adminPhone,
    status,
    hasToken: Boolean(accessToken),
    source: "database",
  };
}

export async function actualizarEstadoTenant(payload = {}) {
  await asegurarTablasMultiTenant();

  const rawEstado =
    payload.status ??
    payload.estado ??
    (typeof payload.activo === "boolean"
      ? payload.activo
        ? "ACTIVE"
        : "PAUSED"
      : undefined);

  const estado = normalizarStatusDb(rawEstado);
  if (!estado) {
    throw new Error(`Estado inválido: "${rawEstado}"`);
  }

  const id = payload.id ? Number(payload.id) : null;
  const phoneNumberId =
    payload.phoneNumberId || payload.phone_number_id || null;
  const rubro = payload.rubro
    ? String(payload.rubro).trim().toLowerCase()
    : null;
  const empresaId = Number(payload.empresaId ?? payload.empresa_id) || null;

  if (id) {
    await pool.query(`UPDATE whatsapp_tenants SET status = ? WHERE id = ?`, [
      estado,
      id,
    ]);
    const [rows] = await pool.query(
      `SELECT
         id, rubro, empresa_id, nombre_cliente, phone_number_id, waba_id,
         display_phone, admin_phone, status,
         CASE WHEN access_token IS NOT NULL AND access_token <> '' THEN 1 ELSE 0 END AS has_token
       FROM whatsapp_tenants WHERE id = ? LIMIT 1`,
      [id],
    );
    return mapTenantRow(rows[0] || null);
  }

  if (phoneNumberId) {
    await pool.query(
      `UPDATE whatsapp_tenants SET status = ? WHERE phone_number_id = ?`,
      [estado, String(phoneNumberId)],
    );
    const row = await resolverTenantPorPhoneNumberId(String(phoneNumberId));
    return {
      ...row,
      nombreMostrar: row.nombreCliente || "",
      hasToken: Boolean(row.accessToken),
    };
  }

  if (rubro && empresaId) {
    await pool.query(
      `UPDATE whatsapp_tenants SET status = ? WHERE rubro = ? AND empresa_id = ?`,
      [estado, rubro, empresaId],
    );
    const row = await obtenerTenantPorRubroYEmpresa(rubro, empresaId);
    return row
      ? {
          ...mapTenantRow(row),
          hasToken: Boolean(row.access_token),
        }
      : null;
  }

  throw new Error("Debe indicar id, phoneNumberId o rubro + empresaId");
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
       CASE WHEN access_token IS NOT NULL AND access_token <> '' THEN 1 ELSE 0 END AS has_token,
       created_at,
       updated_at
     FROM whatsapp_tenants
     ORDER BY id DESC`,
  );
  return rows.map((r) => ({
    ...r,
    hasToken: Boolean(r.has_token),
  }));
}

export async function eliminarTenantWhatsApp({
  rubro,
  empresaId,
  id,
  phoneNumberId,
}) {
  await asegurarTablasMultiTenant();

  const rubroClean = String(rubro || "")
    .trim()
    .toLowerCase();
  const empId = Number(empresaId);
  const tenantId = id ? Number(id) : null;
  const phoneId = phoneNumberId ? String(phoneNumberId) : null;

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    let targetRows = [];
    if (tenantId) {
      const [rows] = await connection.query(
        `SELECT id, rubro, empresa_id, phone_number_id
         FROM whatsapp_tenants
         WHERE id = ?
         FOR UPDATE`,
        [tenantId],
      );
      targetRows = rows;
    } else if (phoneId) {
      const [rows] = await connection.query(
        `SELECT id, rubro, empresa_id, phone_number_id
         FROM whatsapp_tenants
         WHERE phone_number_id = ?
         FOR UPDATE`,
        [phoneId],
      );
      targetRows = rows;
    } else {
      if (!rubroClean || !Number.isInteger(empId) || empId <= 0) {
        throw new Error("Debe indicar rubro y empresaId válidos");
      }
      const [rows] = await connection.query(
        `SELECT id, rubro, empresa_id, phone_number_id
         FROM whatsapp_tenants
         WHERE rubro = ? AND empresa_id = ?
         FOR UPDATE`,
        [rubroClean, empId],
      );
      targetRows = rows;
    }

    if (!targetRows.length) {
      throw new Error("No existe ese tenant");
    }

    const first = targetRows[0];
    const targetRubro = String(first.rubro).trim().toLowerCase();
    const targetEmpId = Number(first.empresa_id);

    if (tenantId || phoneId) {
      await connection.query(`DELETE FROM whatsapp_tenants WHERE id = ?`, [
        first.id,
      ]);
      const [remaining] = await connection.query(
        `SELECT id FROM whatsapp_tenants WHERE rubro = ? AND empresa_id = ? LIMIT 1`,
        [targetRubro, targetEmpId],
      );
      if (!remaining.length) {
        await connection.query(
          `DELETE FROM whatsapp_handoffs WHERE rubro = ? AND empresa_id = ?`,
          [targetRubro, targetEmpId],
        );
      }
    } else {
      await connection.query(
        `DELETE FROM whatsapp_handoffs
         WHERE rubro = ? AND empresa_id = ?`,
        [targetRubro, targetEmpId],
      );
      await connection.query(
        `DELETE FROM whatsapp_tenants
         WHERE rubro = ? AND empresa_id = ?`,
        [targetRubro, targetEmpId],
      );
    }

    await connection.commit();

    return {
      eliminado: true,
      rubro: targetRubro,
      empresaId: targetEmpId,
      id: first.id,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
