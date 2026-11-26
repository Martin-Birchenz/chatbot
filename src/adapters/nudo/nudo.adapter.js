import { nudoPool } from "../../config/db.js";

function normalizarTexto(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function normalizarTelefono(tel = "") {
  return String(tel).replace(/\D/g, "");
}

export async function obtenerContextoNudo(telefono) {
  const [prodCountRows] = await nudoPool.query(
    `SELECT COUNT(*) AS total FROM products WHERE is_active = 1`,
  );

  const telLimpio = normalizarTelefono(telefono);
  const ultimos8 = telLimpio.slice(-8);
  let pedidos = [];

  if (ultimos8.length >= 6) {
    try {
      const [rows] = await nudoPool.query(
        `SELECT id, estado, total, created_at
         FROM orders
         WHERE REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(telefono, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?
         ORDER BY id DESC
         LIMIT 3`,
        [`%${ultimos8}`],
      );
      pedidos = rows;
    } catch {
      pedidos = [];
    }
  }

  return {
    valida: true,
    nombreTienda: "Nüdo",
    totalProductosActivos: Number(prodCountRows[0]?.total || 0),
    pedidos,
  };
}

export async function buscarProductosNudo(consulta = "") {
  const limpio = normalizarTexto(consulta);

  const [rows] = await nudoPool.query(
    `SELECT
       p.idproducts AS id,
       p.name,
       p.description,
       p.price,
       p.member_price,
       p.unit_type,
       pv.idproducts_variants AS variant_id,
       pv.size,
       pv.stock
     FROM products p
     LEFT JOIN products_variants pv ON pv.product_id = p.idproducts
     WHERE p.is_active = 1
     ORDER BY p.idproducts ASC, pv.idproducts_variants ASC`,
  );

  const mapa = new Map();
  for (const r of rows) {
    if (!mapa.has(r.id)) {
      mapa.set(r.id, {
        id: r.id,
        name: r.name,
        description: r.description || "",
        price: Number(r.price || 0),
        unitType: r.unit_type || "unidad",
        variants: [],
      });
    }
    if (r.variant_id) {
      mapa.get(r.id).variants.push({
        id: r.variant_id,
        size: r.size || "Único",
        stock: Number(r.stock || 0),
      });
    }
  }

  let lista = Array.from(mapa.values());
  if (limpio && limpio !== "*" && limpio !== "todos") {
    lista = lista.filter(
      (item) =>
        normalizarTexto(item.name).includes(limpio) ||
        normalizarTexto(item.description).includes(limpio) ||
        item.variants.some((v) => normalizarTexto(v.size).includes(limpio)),
    );
  }

  return lista.slice(0, 8);
}
