import pool from "../config/db.js";
import { asegurarTablasMultiTenant } from "./tenants.store.js";

function normalizarTelefono(tel = "") {
  return String(tel).replace(/\D/g, "");
}

export async function obtenerDerivacionActiva({ rubro, empresaId, telefono }) {
  await asegurarTablasMultiTenant();
  const tel = normalizarTelefono(telefono);
  if (!tel) return null;

  const [rows] = await pool.query(
    `SELECT id, rubro, empresa_id, phone_number_id, telefono, admin_phone, motivo, estado, paused_until, created_at
     FROM whatsapp_handoffs
     WHERE rubro = ?
       AND empresa_id = ?
       AND telefono = ?
       AND estado = 'DERIVADO'
       AND (paused_until IS NULL OR paused_until > NOW())
     ORDER BY id DESC
     LIMIT 1`,
    [String(rubro || "general"), Number(empresaId || 1), tel],
  );

  return rows[0] || null;
}

export async function derivarAHumano({
  rubro,
  empresaId,
  phoneNumberId = null,
  telefono,
  adminPhone = null,
  motivo = "Solicitud de atención humana",
  minutosPausa = 120,
}) {
  await asegurarTablasMultiTenant();
  const tel = normalizarTelefono(telefono);
  const rubroClean = String(rubro || "general");
  const empId = Number(empresaId || 1);

  await pool.query(
    `UPDATE whatsapp_handoffs
     SET estado = 'RESUELTO', resolved_at = NOW()
     WHERE rubro = ? AND empresa_id = ? AND telefono = ? AND estado = 'DERIVADO'`,
    [rubroClean, empId, tel],
  );

  const [res] = await pool.query(
    `INSERT INTO whatsapp_handoffs
      (rubro, empresa_id, phone_number_id, telefono, admin_phone, motivo, estado, paused_until)
     VALUES (?, ?, ?, ?, ?, ?, 'DERIVADO', DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
    [
      rubroClean,
      empId,
      phoneNumberId ? String(phoneNumberId) : null,
      tel,
      adminPhone ? String(adminPhone) : null,
      String(motivo || "Solicitud de atención humana").slice(0, 255),
      Number(minutosPausa) > 0 ? Number(minutosPausa) : 120,
    ],
  );

  return {
    id: res.insertId,
    rubro: rubroClean,
    empresaId: empId,
    telefono: tel,
    adminPhone: adminPhone || null,
    motivo,
    minutosPausa: Number(minutosPausa) > 0 ? Number(minutosPausa) : 120,
    estado: "DERIVADO",
  };
}

export async function resolverDerivacion({ rubro, empresaId, telefono }) {
  await asegurarTablasMultiTenant();
  const tel = normalizarTelefono(telefono);
  const rubroClean = String(rubro || "general");
  const empId = Number(empresaId || 1);

  const [res] = await pool.query(
    `UPDATE whatsapp_handoffs
     SET estado = 'RESUELTO', resolved_at = NOW()
     WHERE rubro = ? AND empresa_id = ? AND telefono = ? AND estado = 'DERIVADO'`,
    [rubroClean, empId, tel],
  );

  return {
    ok: true,
    rubro: rubroClean,
    empresaId: empId,
    telefono: tel,
    afectados: res.affectedRows || 0,
  };
}
