import { sportCorePool } from "../../config/db.js";

function normalizarTelefono(tel = "") {
  return String(tel).replace(/\D/g, "");
}

function normalizarDni(dni = "") {
  return String(dni).replace(/\D/g, "").trim();
}

export async function obtenerContextoSportCore(tenantId, telefono) {
  const [rows] = await sportCorePool.query(
    `SELECT
       t.id,
       t.name,
       t.short_name,
       t.slug,
       t.city,
       t.province,
       t.contact_email,
       t.contact_phone,
       t.subscription_status,
       t.is_active,
       tc.whatsapp_secretary,
       tc.bank_alias,
       tc.bank_cbu,
       tc.bank_holder_name,
       tc.address,
       tc.has_memberships,
       tc.has_canteen,
       tc.has_bookings,
       tc.has_store,
       tc.has_colonia,
       tc.has_qr_access,
       tc.has_subcommissions
     FROM tenants t
     LEFT JOIN tenant_config tc ON tc.tenant_id = t.id
     WHERE t.id = ?
     LIMIT 1`,
    [tenantId],
  );

  const club = rows[0] || null;
  if (!club || Number(club.is_active) === 0) {
    return { valida: false, motivo: "Club inexistente o inactivo" };
  }

  let socio = null;
  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);

  if (ultimos8.length >= 6) {
    const [socioRows] = await sportCorePool.query(
      `SELECT id, tenant_id, member_number, dni, first_name, last_name, phone, status, paid_until
       FROM members
       WHERE tenant_id = ?
         AND REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(phone, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?
       LIMIT 1`,
      [tenantId, `%${ultimos8}`],
    );
    socio = socioRows[0] || null;
  }

  return {
    valida: true,
    club,
    socio,
    adminPhone: club.whatsapp_secretary || club.contact_phone || null,
  };
}

export async function consultarSocioPorDniOSocio(tenantId, consulta) {
  const limpio = String(consulta || "").trim();
  const dniLimpio = normalizarDni(limpio);

  let rows = [];
  if (dniLimpio.length >= 6) {
    [rows] = await sportCorePool.query(
      `SELECT id, member_number, dni, first_name, last_name, phone, status, paid_until
       FROM members
       WHERE tenant_id = ?
         AND (dni = ? OR CAST(member_number AS CHAR) = ?)
       LIMIT 1`,
      [tenantId, dniLimpio, limpio],
    );
  } else if (limpio) {
    [rows] = await sportCorePool.query(
      `SELECT id, member_number, dni, first_name, last_name, phone, status, paid_until
       FROM members
       WHERE tenant_id = ?
         AND (
           CAST(member_number AS CHAR) = ?
           OR CONCAT(IFNULL(first_name, ''), ' ', IFNULL(last_name, '')) LIKE ?
         )
       LIMIT 1`,
      [tenantId, limpio, `%${limpio}%`],
    );
  }

  const socio = rows[0] || null;
  if (!socio) return null;

  const [pagos] = await sportCorePool
    .query(
      `SELECT id, amount, payment_date, status, notes
     FROM member_payments
     WHERE tenant_id = ? AND member_id = ?
     ORDER BY id DESC
     LIMIT 3`,
      [tenantId, socio.id],
    )
    .catch(() => [[]]);

  return {
    ...socio,
    ultimosPagos: pagos,
  };
}

export async function consultarTurnosSocioOTelefono(
  tenantId,
  telefono,
  socioId = null,
) {
  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);

  const condiciones = ["r.tenant_id = ?", "r.status != 'cancelled'"];
  const params = [tenantId];

  if (socioId && ultimos8.length >= 6) {
    condiciones.push(
      "(r.member_id = ? OR REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(r.client_phone, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?)",
    );
    params.push(socioId, `%${ultimos8}`);
  } else if (socioId) {
    condiciones.push("r.member_id = ?");
    params.push(socioId);
  } else if (ultimos8.length >= 6) {
    condiciones.push(
      "REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(r.client_phone, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?",
    );
    params.push(`%${ultimos8}`);
  } else {
    return [];
  }

  const [rows] = await sportCorePool.query(
    `SELECT
       r.id,
       r.facility_id,
       r.client_name,
       r.reservation_date,
       r.start_time,
       r.end_time,
       r.reservation_type,
       r.final_price,
       r.deposit_paid,
       r.payment_status,
       r.status
     FROM reservations r
     WHERE ${condiciones.join(" AND ")}
     ORDER BY r.reservation_date DESC, r.start_time DESC
     LIMIT 5`,
    params,
  );

  return rows;
}

export async function consultarFaqsSportCore(tenantId) {
  const [rows] = await sportCorePool.query(
    `SELECT id, question, answer
     FROM tenant_faqs
     WHERE tenant_id = ?
     ORDER BY sort_order ASC, id ASC
     LIMIT 8`,
    [tenantId],
  );
  return rows;
}
