import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config();

function crearPoolDesdeConfig({
  host,
  port,
  user,
  password,
  database,
  sslEnabled = false,
  connectionLimit = 10,
}) {
  return mysql.createPool({
    host,
    port: Number(port) || 3306,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit,
    queueLimit: 0,
    decimalNumbers: true,
    ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
  });
}

// GestorMayorista
export const mayoristaPool = crearPoolDesdeConfig({
  host: process.env.DB_HOST || "127.0.0.1",
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "mayorista",
  sslEnabled: process.env.DB_SSL === "true",
  connectionLimit: 10,
});

// GestorCar
export const gestorCarPool = crearPoolDesdeConfig({
  host: process.env.GESTORCAR_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  port: process.env.GESTORCAR_DB_PORT || process.env.DB_PORT || 3306,
  user: process.env.GESTORCAR_DB_USER || process.env.DB_USER || "root",
  password: process.env.GESTORCAR_DB_PASSWORD ?? process.env.DB_PASSWORD ?? "",
  database: process.env.GESTORCAR_DB_NAME || "gestorcar",
  sslEnabled:
    process.env.GESTORCAR_DB_SSL !== undefined
      ? process.env.GESTORCAR_DB_SSL === "true"
      : process.env.DB_SSL === "true",
  connectionLimit: 10,
});

// Ecommerce
export const ecommerceMtPool = crearPoolDesdeConfig({
  host: process.env.ECOMMERCE_MT_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  port: process.env.ECOMMERCE_MT_DB_PORT || process.env.DB_PORT || 3306,
  user: process.env.ECOMMERCE_MT_DB_USER || process.env.DB_USER || "root",
  password:
    process.env.ECOMMERCE_MT_DB_PASSWORD ?? process.env.DB_PASSWORD ?? "",
  database: process.env.ECOMMERCE_MT_DB_NAME || "ecommerce_mt",
  sslEnabled:
    process.env.ECOMMERCE_MT_DB_SSL !== undefined
      ? process.env.ECOMMERCE_MT_DB_SSL === "true"
      : process.env.DB_SSL === "true",
  connectionLimit: 10,
});

// Nüdo
export const nudoPool = crearPoolDesdeConfig({
  host: process.env.NUDO_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  port: process.env.NUDO_DB_PORT || process.env.DB_PORT || 3306,
  user: process.env.NUDO_DB_USER || process.env.DB_USER || "root",
  password: process.env.NUDO_DB_PASSWORD ?? process.env.DB_PASSWORD ?? "",
  database: process.env.NUDO_DB_NAME || "nudo",
  sslEnabled:
    process.env.NUDO_DB_SSL !== undefined
      ? process.env.NUDO_DB_SSL === "true"
      : process.env.DB_SSL === "true",
  connectionLimit: 10,
});

// Agro Gestión
export const agroPool = crearPoolDesdeConfig({
  host: process.env.AGRO_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  port: process.env.AGRO_DB_PORT || process.env.DB_PORT || 3306,
  user: process.env.AGRO_DB_USER || process.env.DB_USER || "root",
  password: process.env.AGRO_DB_PASSWORD ?? process.env.DB_PASSWORD ?? "",
  database: process.env.AGRO_DB_NAME || "agro_gestion",
  sslEnabled:
    process.env.AGRO_DB_SSL !== undefined
      ? process.env.AGRO_DB_SSL === "true"
      : process.env.DB_SSL === "true",
  connectionLimit: 10,
});

// SportCore / Core Deportivo (clubesdb)
export const sportCorePool = crearPoolDesdeConfig({
  host: process.env.SPORTCORE_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  port: process.env.SPORTCORE_DB_PORT || process.env.DB_PORT || 3306,
  user: process.env.SPORTCORE_DB_USER || process.env.DB_USER || "root",
  password: process.env.SPORTCORE_DB_PASSWORD ?? process.env.DB_PASSWORD ?? "",
  database: process.env.SPORTCORE_DB_NAME || "clubesdb",
  sslEnabled:
    process.env.SPORTCORE_DB_SSL !== undefined
      ? process.env.SPORTCORE_DB_SSL === "true"
      : process.env.DB_SSL === "true",
  connectionLimit: 10,
});

export function getPoolByRubro(rubro) {
  if (rubro === "gestorcar") return gestorCarPool;
  if (rubro === "mayorista") return mayoristaPool;
  if (rubro === "ecommerce_mt") return ecommerceMtPool;
  if (rubro === "nudo") return nudoPool;
  if (rubro === "agro") return agroPool;
  if (rubro === "sportcore") return sportCorePool;
  throw new Error(
    `No hay pool de base de datos configurado para el rubro "${rubro}"`,
  );
}

export default mayoristaPool;
