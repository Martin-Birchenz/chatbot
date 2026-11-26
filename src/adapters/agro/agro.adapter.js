import { agroPool } from "../../config/db.js";

function normalizarTag(tag = "") {
  return String(tag).trim().toUpperCase().replace(/\s+/g, "");
}

export async function obtenerContextoAgro(farmId = 1) {
  const id = Number(farmId) || 1;
  const [rows] = await agroPool.query(
    `SELECT id, name, surface_ha, location
     FROM fields
     WHERE id = ?
     LIMIT 1`,
    [id],
  );

  const field = rows[0] || {
    id,
    name: "Establecimiento Agro Gestión",
    surface_ha: 0,
    location: "",
  };

  return {
    valida: true,
    field,
  };
}

export async function consultarStockInsumosAgro(farmId = 1) {
  const id = Number(farmId) || 1;
  const [rows] = await agroPool.query(
    `SELECT
       id,
       name,
       category,
       unit_of_measure,
       current_quantity,
       min_quantity_alert,
       cost_per_unit_usd
     FROM stock_items
     WHERE farm_id = ?
     ORDER BY category ASC, name ASC`,
    [id],
  );

  return rows;
}

export async function consultarLotesYCampanasAgro(farmId = 1) {
  const id = Number(farmId) || 1;
  const [rows] = await agroPool.query(
    `SELECT
       p.id AS plot_id,
       p.name AS plot_name,
       p.surface_ha,
       p.soil_type,
       c.crop_type,
       c.season_year,
       c.status,
       c.target_yield_tn_ha,
       c.actual_yield_tn_ha
     FROM agricultural_plots p
     LEFT JOIN agricultural_campaigns c ON p.id = c.plot_id
     WHERE p.farm_id = ?
     ORDER BY p.id ASC, c.id DESC`,
    [id],
  );

  return rows;
}

export async function consultarAnimalPorCaravanaAgro(tagIngresado) {
  const clean = normalizarTag(tagIngresado);
  if (!clean) return null;

  const [rows] = await agroPool.query(
    `SELECT
       a.id,
       a.rfid_tag,
       a.visual_tag,
       a.sex,
       a.target_sale_weight,
       a.target_gdpv,
       c.name AS category_name,
       f.name AS field_name,
       w.weight AS last_weight,
       w.weighed_at AS last_weighed_at,
       w.gdpv_real,
       w.days_to_target_real
     FROM animals a
     INNER JOIN animal_categories c ON a.category_id = c.id
     LEFT JOIN fields f ON a.field_id = f.id
     LEFT JOIN weighings w ON w.id = (
       SELECT w2.id
       FROM weighings w2
       WHERE w2.animal_id = a.id
       ORDER BY w2.weighed_at DESC, w2.id DESC
       LIMIT 1
     )
     WHERE a.is_active = 1
       AND (
         REPLACE(UPPER(TRIM(a.rfid_tag)), ' ', '') = ?
         OR REPLACE(UPPER(TRIM(IFNULL(a.visual_tag, ''))), ' ', '') = ?
       )
     LIMIT 1`,
    [clean, clean],
  );

  return rows[0] || null;
}
