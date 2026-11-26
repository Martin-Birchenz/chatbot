import pool from "../../config/db.js";

function normalizarTelefono(tel = "") {
  return String(tel).replace(/\D/g, "");
}

export async function obtenerContextoMayorista(distribuidoraId, telefono) {
  const [distRows] = await pool.query(
    `SELECT id, nombre_fantasia, is_active
     FROM distribuidoras
     WHERE id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [distribuidoraId],
  );

  const distribuidora = distRows[0] || null;
  if (!distribuidora || !distribuidora.is_active) {
    return { valida: false, motivo: "Distribuidora inexistente o inactiva" };
  }

  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);

  let cliente = null;
  if (ultimos8.length >= 6) {
    const [cliRows] = await pool.query(
      `SELECT id, nombre_fantasia, lista_precio_default, credit_limit, current_balance, telefono
       FROM clientes_comercios
       WHERE distribuidora_id = ?
         AND deleted_at IS NULL
         AND REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(telefono, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?
       LIMIT 1`,
      [distribuidoraId, `%${ultimos8}`],
    );
    cliente = cliRows[0] || null;
  }

  return {
    valida: true,
    distribuidora,
    cliente: cliente
      ? {
          id: cliente.id,
          nombreFantasia: cliente.nombre_fantasia,
          telefono: cliente.telefono,
          listaPrecioDefault: cliente.lista_precio_default,
          limiteCredito: Number(cliente.credit_limit || 0),
          saldoActual: Number(cliente.current_balance || 0),
        }
      : null,
    listaPrecios: cliente?.lista_precio_default || "MINORISTA",
  };
}

export async function registrarPedidoMayorista({
  distribuidoraId,
  cliente,
  listaPrecios,
  items,
  telefono,
}) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const itemsValidados = [];
    let total = 0;

    for (const item of items) {
      const [prodRows] = await connection.query(
        `SELECT id, sku, nombre, unidad_venta, stock_actual, precio_minorista, precio_mayorista, precio_especial
         FROM productos
         WHERE id = ?
           AND distribuidora_id = ?
           AND is_active = 1
           AND deleted_at IS NULL
         FOR UPDATE`,
        [item.productoId, distribuidoraId],
      );

      const prod = prodRows[0];
      if (!prod) {
        await connection.rollback();
        return {
          ok: false,
          motivo: `El producto "${item.nombre}" ya no está disponible en el catálogo.`,
        };
      }

      const stockReal = Number(prod.stock_actual || 0);
      const cantidad = Number(item.cantidad || 0);

      if (cantidad <= 0 || stockReal < cantidad) {
        await connection.rollback();
        return {
          ok: false,
          motivo: `No hay stock suficiente de "${prod.nombre}" (stock actual: ${stockReal}, pedido: ${cantidad}).`,
        };
      }

      const precioUnitario =
        listaPrecios === "MAYORISTA"
          ? Number(prod.precio_mayorista)
          : listaPrecios === "ESPECIAL"
            ? Number(prod.precio_especial)
            : Number(prod.precio_minorista);

      const subtotal = Number((precioUnitario * cantidad).toFixed(2));
      total = Number((total + subtotal).toFixed(2));

      itemsValidados.push({
        productoId: prod.id,
        sku: prod.sku,
        nombre: prod.nombre,
        unidadVenta: prod.unidad_venta,
        cantidad,
        precioUnitario,
        subtotal,
      });
    }

    const numeroPedido = `PED-${Date.now().toString().slice(-7)}`;
    const superaCredito =
      cliente &&
      Number(cliente.limiteCredito || 0) > 0 &&
      Number(cliente.saldoActual || 0) + total >
        Number(cliente.limiteCredito || 0);

    const estadoPedido = superaCredito ? "PENDIENTE_APROBACION" : "CONFIRMADO";

    const [pedRes] = await connection.query(
      `INSERT INTO pedidos (
        distribuidora_id, numero_pedido, cliente_comercio_id, origen,
        lista_aplicada, estado, condicion_pago, guest_telefono, notas, total
      ) VALUES (?, ?, ?, 'WHATSAPP_IA', ?, ?, 'CUENTA_CORRIENTE', ?, ?, ?)`,
      [
        distribuidoraId,
        numeroPedido,
        cliente ? cliente.id : null,
        listaPrecios,
        estadoPedido,
        telefono,
        `Pedido confirmado desde simulador/motor (${telefono})`,
        total,
      ],
    );

    const pedidoId = pedRes.insertId;

    for (const it of itemsValidados) {
      await connection.query(
        `INSERT INTO pedido_items (
          pedido_id, producto_id, sku_snapshot, nombre_snapshot,
          unidad_snapshot, cantidad, precio_unitario, subtotal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          pedidoId,
          it.productoId,
          it.sku,
          it.nombre,
          it.unidadVenta,
          it.cantidad,
          it.precioUnitario,
          it.subtotal,
        ],
      );

      await connection.query(
        `UPDATE productos
         SET stock_actual = GREATEST(0, stock_actual - ?)
         WHERE id = ? AND distribuidora_id = ?`,
        [it.cantidad, it.productoId, distribuidoraId],
      );
    }

    await connection.commit();

    return {
      ok: true,
      pedidoId,
      numeroPedido,
      estado: estadoPedido,
      superaCredito,
      total,
      items: itemsValidados,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
