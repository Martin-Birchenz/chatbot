import { gestorCarPool } from "../../config/db.js";

function normalizarPatente(patente = "") {
  return String(patente)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normalizarTelefono(tel = "") {
  return String(tel).replace(/\D/g, "");
}

// Solo el dueño del vehículo (por teléfono) puede ver datos de una patente: estado, saldo, historial, etc.
// Se comparan los últimos 8 dígitos, igual que al identificar al cliente. Sin teléfono válido no hay datos.
function condicionDuenio(telefono, alias = "c") {
  const ult8 = normalizarTelefono(telefono).slice(-8);
  if (ult8.length < 8) return { sql: " AND 1 = 0", params: [] };
  return {
    sql: ` AND REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(${alias}.telefono, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?`,
    params: [`%${ult8}`],
  };
}

async function asegurarTablaSolicitudes() {
  await gestorCarPool.query(`
    CREATE TABLE IF NOT EXISTS solicitudes_whatsapp (
      id INT AUTO_INCREMENT PRIMARY KEY,
      taller_id INT NOT NULL,
      telefono VARCHAR(40) NOT NULL,
      patente VARCHAR(20) NULL,
      tipo ENUM('TURNO', 'PRESUPUESTO') NOT NULL DEFAULT 'TURNO',
      detalle TEXT NOT NULL,
      franja_horaria VARCHAR(120) NULL,
      estado VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_taller_estado (taller_id, estado)
    )
  `);
}

export async function obtenerContextoGestorCar(tallerId, telefono) {
  const [tallerRows] = await gestorCarPool.query(
    `SELECT id, nombre, slug, telefono, direccion, horarios, descripcion_servicios, activo
     FROM talleres
     WHERE id = ?
     LIMIT 1`,
    [tallerId],
  );

  const taller = tallerRows[0] || null;
  if (!taller || Number(taller.activo) === 0) {
    return { valida: false, motivo: "Taller inexistente o inactivo" };
  }

  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);

  let cliente = null;
  let vehiculos = [];

  if (ultimos8.length >= 6) {
    const [cliRows] = await gestorCarPool.query(
      `SELECT id, nombre_completo, telefono
       FROM clientes
       WHERE taller_id = ?
         AND deleted_at IS NULL
         AND REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(telefono, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?
       LIMIT 1`,
      [tallerId, `%${ultimos8}`],
    );
    cliente = cliRows[0] || null;

    if (cliente) {
      const [vehRows] = await gestorCarPool.query(
        `SELECT id, patente, marca, modelo, anio, kilometraje
         FROM vehiculos
         WHERE taller_id = ? AND cliente_id = ? AND deleted_at IS NULL
         ORDER BY id DESC`,
        [tallerId, cliente.id],
      );
      vehiculos = vehRows;
    }
  }

  return {
    valida: true,
    taller,
    cliente,
    vehiculos,
  };
}

export async function consultarEstadoPorPatente(tallerId, patenteIngresada, telefono) {
  const patenteClean = normalizarPatente(patenteIngresada);
  const duenio = condicionDuenio(telefono);
  if (patenteClean.length < 5) {
    return { encontrada: false, motivo: "Patente inválida" };
  }

  const [rows] = await gestorCarPool.query(
    `SELECT
       v.id AS vehiculo_id,
       v.patente,
       v.marca,
       v.modelo,
       v.anio,
       v.kilometraje,
       c.nombre_completo AS cliente_nombre,
       ot.id AS orden_id,
       ot.estado,
       ot.falla_declarada,
       ot.fecha_ingreso,
       ot.fecha_entrega,
       ot.total_final,
       COALESCE((
         SELECT SUM(p.monto)
         FROM pagos p
         WHERE p.orden_id = ot.id AND p.deleted_at IS NULL
       ), 0) AS total_pagado
     FROM vehiculos v
     INNER JOIN clientes c ON v.cliente_id = c.id
     LEFT JOIN ordenes_trabajo ot
       ON ot.vehiculo_id = v.id
      AND ot.taller_id = v.taller_id
      AND ot.deleted_at IS NULL
     WHERE v.taller_id = ?
       AND REPLACE(UPPER(TRIM(v.patente)), ' ', '') = ?
       AND v.deleted_at IS NULL${duenio.sql}
     ORDER BY ot.id DESC
     LIMIT 1`,
    [tallerId, patenteClean, ...duenio.params],
  );

  const row = rows[0] || null;
  if (!row) {
    return { encontrada: false, patente: patenteClean };
  }

  const total = Number(row.total_final || 0);
  const pagado = Number(row.total_pagado || 0);
  const saldoPendiente = Math.max(0, Number((total - pagado).toFixed(2)));

  return {
    encontrada: true,
    vehiculo: {
      id: row.vehiculo_id,
      patente: row.patente,
      marca: row.marca,
      modelo: row.modelo,
      anio: row.anio,
      kilometraje: row.kilometraje,
      clienteNombre: row.cliente_nombre,
    },
    orden: row.orden_id
      ? {
          id: row.orden_id,
          estado: row.estado,
          falla: row.falla_declarada,
          fechaIngreso: row.fecha_ingreso,
          fechaEntrega: row.fecha_entrega,
          total,
          totalPagado: pagado,
          saldoPendiente,
        }
      : null,
  };
}

export async function consultarHistorialPorPatente(tallerId, patenteIngresada, telefono) {
  const patenteClean = normalizarPatente(patenteIngresada);
  const duenio = condicionDuenio(telefono);
  if (patenteClean.length < 5) {
    return { encontrada: false, patente: patenteClean };
  }

  const [vehRows] = await gestorCarPool.query(
    `SELECT v.id, v.patente, v.marca, v.modelo, v.anio, v.kilometraje, c.nombre_completo AS cliente_nombre
     FROM vehiculos v
     INNER JOIN clientes c ON v.cliente_id = c.id
     WHERE v.taller_id = ?
       AND REPLACE(UPPER(TRIM(v.patente)), ' ', '') = ?
       AND v.deleted_at IS NULL${duenio.sql}
     LIMIT 1`,
    [tallerId, patenteClean, ...duenio.params],
  );

  const vehiculo = vehRows[0] || null;
  if (!vehiculo) {
    return { encontrada: false, patente: patenteClean };
  }

  const [ordenes] = await gestorCarPool.query(
    `SELECT
       ot.id,
       ot.estado,
       ot.falla_declarada,
       ot.fecha_ingreso,
       ot.fecha_entrega,
       ot.total_final,
       COALESCE((
         SELECT SUM(p.monto)
         FROM pagos p
         WHERE p.orden_id = ot.id AND p.deleted_at IS NULL
       ), 0) AS total_pagado
     FROM ordenes_trabajo ot
     WHERE ot.taller_id = ?
       AND ot.vehiculo_id = ?
       AND ot.deleted_at IS NULL
     ORDER BY ot.id DESC
     LIMIT 5`,
    [tallerId, vehiculo.id],
  );

  return {
    encontrada: true,
    vehiculo,
    ordenes: ordenes.map((o) => {
      const total = Number(o.total_final || 0);
      const pagado = Number(o.total_pagado || 0);
      return {
        id: o.id,
        estado: o.estado,
        falla: o.falla_declarada,
        fechaIngreso: o.fecha_ingreso,
        fechaEntrega: o.fecha_entrega,
        total,
        totalPagado: pagado,
        saldoPendiente: Math.max(0, Number((total - pagado).toFixed(2))),
      };
    }),
  };
}

export async function consultarRecordatoriosPorPatente(
  tallerId,
  patenteIngresada,
  telefono,
) {
  const patenteClean = normalizarPatente(patenteIngresada);
  const duenio = condicionDuenio(telefono);
  const [rows] = await gestorCarPool.query(
    `SELECT
       r.id,
       r.fecha_recordatorio,
       r.km_proximo,
       r.motivo,
       r.contactado,
       v.patente,
       v.marca,
       v.modelo,
       v.kilometraje AS km_actual
     FROM recordatorios_service r
     INNER JOIN vehiculos v ON r.vehiculo_id = v.id
     INNER JOIN clientes c ON v.cliente_id = c.id
     WHERE r.taller_id = ?
       AND REPLACE(UPPER(TRIM(v.patente)), ' ', '') = ?${duenio.sql}
     ORDER BY r.contactado ASC, r.fecha_recordatorio ASC
     LIMIT 5`,
    [tallerId, patenteClean, ...duenio.params],
  );

  return rows;
}

export async function consultarPresupuestoYSenaPorPatente(
  tallerId,
  patenteIngresada,
  telefono,
) {
  const estadoRes = await consultarEstadoPorPatente(tallerId, patenteIngresada, telefono);
  if (!estadoRes.encontrada) return estadoRes;

  let presupuesto = null;
  try {
    const [presRows] = await gestorCarPool.query(
      `SELECT id, estado, total, validez_dias, created_at
       FROM presupuestos
       WHERE taller_id = ?
         AND vehiculo_id = ?
         AND deleted_at IS NULL
       ORDER BY id DESC
       LIMIT 1`,
      [tallerId, estadoRes.vehiculo.id],
    );
    presupuesto = presRows[0] || null;
  } catch {
    presupuesto = null;
  }

  return {
    ...estadoRes,
    presupuesto,
  };
}

export async function registrarSolicitudTurnoOPresupuesto({
  tallerId,
  telefono,
  patente = null,
  tipo = "TURNO",
  detalle,
  franjaHoraria = null,
}) {
  await asegurarTablaSolicitudes();
  const patenteClean = patente ? normalizarPatente(patente) : null;

  const [res] = await gestorCarPool.query(
    `INSERT INTO solicitudes_whatsapp
      (taller_id, telefono, patente, tipo, detalle, franja_horaria, estado)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDIENTE')`,
    [
      tallerId,
      String(telefono || ""),
      patenteClean || null,
      tipo === "PRESUPUESTO" ? "PRESUPUESTO" : "TURNO",
      String(detalle || "").trim(),
      franjaHoraria ? String(franjaHoraria).trim() : null,
    ],
  );

  return {
    id: res.insertId,
    tipo: tipo === "PRESUPUESTO" ? "PRESUPUESTO" : "TURNO",
    patente: patenteClean,
    detalle: String(detalle || "").trim(),
    franjaHoraria: franjaHoraria ? String(franjaHoraria).trim() : null,
  };
}
