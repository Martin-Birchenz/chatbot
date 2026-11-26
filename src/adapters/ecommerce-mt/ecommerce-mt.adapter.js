import { ecommerceMtPool } from "../../config/db.js";

function normalizarTelefono(tel = "") {
  return String(tel).replace(/\D/g, "");
}

export async function obtenerContextoEcommerceMt(storeId, telefono) {
  const [rows] = await ecommerceMtPool.query(
    `SELECT
       s.id,
       s.name,
       s.slug,
       s.whatsapp_number,
       s.address,
       s.is_active,
       s.plan_status,
       st.hero_title,
       st.hero_subtitle,
       st.bank_alias,
       st.allow_pickup,
       st.allow_delivery,
       st.flat_delivery_cost
     FROM stores s
     LEFT JOIN store_settings st ON s.id = st.store_id
     WHERE s.id = ?
     LIMIT 1`,
    [storeId],
  );

  const store = rows[0] || null;
  if (!store || !store.is_active || store.plan_status === "suspended") {
    return { valida: false, motivo: "Tienda inexistente o suspendida" };
  }

  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);
  let ultimosPedidos = [];

  if (ultimos8.length >= 6) {
    const [pedidosRows] = await ecommerceMtPool.query(
      `SELECT order_number, status, payment_method, delivery_method, total_amount, created_at
       FROM orders
       WHERE store_id = ?
         AND REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(customer_phone, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?
       ORDER BY id DESC
       LIMIT 3`,
      [storeId, `%${ultimos8}`],
    );
    ultimosPedidos = pedidosRows;
  }

  return {
    valida: true,
    store,
    ultimosPedidos,
  };
}

function normalizarBusqueda(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export async function buscarProductosEcommerceMt(storeId, consulta = "") {
  const limpio = normalizarBusqueda(consulta);

  const [rows] = await ecommerceMtPool.query(
    `SELECT
       p.id,
       p.name,
       p.slug,
       p.description,
       p.base_price,
       p.unit_type,
       pv.id AS variant_id,
       pv.attribute_name,
       pv.attribute_value,
       pv.price_override,
       pv.stock
     FROM products p
     LEFT JOIN product_variants pv
       ON pv.product_id = p.id
      AND pv.store_id = p.store_id
      AND pv.is_active = 1
     WHERE p.store_id = ?
       AND p.is_active = 1
     ORDER BY p.id ASC, pv.id ASC`,
    [storeId],
  );

  const agrupados = new Map();
  for (const r of rows) {
    if (!agrupados.has(r.id)) {
      agrupados.set(r.id, {
        id: r.id,
        name: r.name,
        slug: r.slug,
        description: r.description || "",
        basePrice: Number(r.base_price || 0),
        unitType: r.unit_type || "unidad",
        variants: [],
      });
    }
    if (r.variant_id) {
      const precioFinal =
        r.price_override !== null && r.price_override !== undefined
          ? Number(r.price_override)
          : Number(r.base_price || 0);
      agrupados.get(r.id).variants.push({
        id: r.variant_id,
        label: r.attribute_name,
        value: r.attribute_value,
        price: precioFinal,
        stock: Number(r.stock || 0),
      });
    }
  }

  let lista = Array.from(agrupados.values());
  if (limpio) {
    lista = lista.filter(
      (prod) =>
        normalizarBusqueda(prod.name).includes(limpio) ||
        normalizarBusqueda(prod.description).includes(limpio) ||
        prod.variants.some(
          (v) =>
            normalizarBusqueda(v.value).includes(limpio) ||
            normalizarBusqueda(v.label).includes(limpio),
        ),
    );
  }

  return lista.slice(0, 8);
}

export async function consultarPedidoEcommerceMt(
  storeId,
  codigoOpcional = "",
  telefono = "",
) {
  const codigo = String(codigoOpcional || "")
    .trim()
    .toUpperCase();

  if (codigo) {
    const [rows] = await ecommerceMtPool.query(
      `SELECT order_number, customer_name, status, payment_method, delivery_method, total_amount, created_at
       FROM orders
       WHERE store_id = ?
         AND UPPER(TRIM(order_number)) = ?
       LIMIT 1`,
      [storeId, codigo],
    );
    return rows[0] || null;
  }

  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);
  if (ultimos8.length < 6) return null;

  const [rows] = await ecommerceMtPool.query(
    `SELECT order_number, customer_name, status, payment_method, delivery_method, total_amount, created_at
     FROM orders
     WHERE store_id = ?
       AND REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(customer_phone, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?
     ORDER BY id DESC
     LIMIT 1`,
    [storeId, `%${ultimos8}`],
  );

  return rows[0] || null;
}
