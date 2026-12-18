// Los datos de una patente solo se entregan al teléfono del cliente dueño del vehículo.
import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_HOST = "x";
const { gestorCarPool } = await import("../src/config/db.js");
const a = await import("../src/adapters/gestocar/gestocar.adapter.js");

test("consultas por patente filtran por el teléfono del dueño", async () => {
  const llamadas = [];
  gestorCarPool.query = async (sql, params) => { llamadas.push({ sql, params }); return [[]]; };
  await a.consultarEstadoPorPatente(5, "AB 123 CD", "+54 9 3434 808173");
  await a.consultarHistorialPorPatente(5, "AB123CD", "5493434808173");
  await a.consultarRecordatoriosPorPatente(5, "AB123CD", "5493434808173");
  for (const l of llamadas) {
    assert.match(l.sql, /LIKE \?/);
    assert.equal(l.params.at(-1), "%34808173");
  }
});

test("sin teléfono válido no se devuelve nada", async () => {
  const llamadas = [];
  gestorCarPool.query = async (sql, params) => { llamadas.push({ sql, params }); return [[]]; };
  await a.consultarEstadoPorPatente(5, "AB123CD", undefined);
  await a.consultarEstadoPorPatente(5, "AB123CD", "123");
  await a.consultarHistorialPorPatente(5, "AB123CD", "");
  assert.ok(llamadas.every((l) => /AND 1 = 0/.test(l.sql)));
});
