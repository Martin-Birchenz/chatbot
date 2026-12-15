import { test } from "node:test";
import assert from "node:assert/strict";
import {
  usarTransporte,
  obtenerContextoMayorista,
  registrarPedidoMayorista,
  obtenerProductosMayorista,
} from "../src/adapters/mayorista/mayorista.adapter.js";

process.env.MAYORISTA_API_URL = "https://api.ejemplo.com/api/v1/";
process.env.BOT_API_KEY = "k".repeat(40);

const respuesta = (status, body) => ({ ok: status < 400, status, json: async () => body });

test("manda la clave y arma bien la URL", async () => {
  let llamada;
  usarTransporte(async (url, op) => {
    llamada = { url, op };
    return respuesta(200, { success: true, data: { valida: true, cliente: null, listaPrecios: "MINORISTA" } });
  });
  await obtenerContextoMayorista(2, "+54 9 343 412-3456");
  assert.equal(llamada.url, "https://api.ejemplo.com/api/v1/bot/2/contexto?telefono=%2B54%209%20343%20412-3456");
  assert.equal(llamada.op.headers.Authorization, `Bearer ${"k".repeat(40)}`);
});

test("el pedido se manda con producto_id, cantidad y referencia", async () => {
  let cuerpo;
  usarTransporte(async (url, op) => {
    cuerpo = JSON.parse(op.body);
    return respuesta(201, { success: true, data: { ok: true, pedidoId: 7, numeroPedido: "P-000007", estado: "CONFIRMADO", total: 100 } });
  });
  const r = await registrarPedidoMayorista({
    distribuidoraId: 2,
    telefono: "5493434123456",
    referencia: "babc12345",
    items: [{ productoId: 10, cantidad: 3, nombre: "Yerba" }],
  });
  assert.deepEqual(cuerpo, { telefono: "5493434123456", referencia: "babc12345", items: [{ producto_id: 10, cantidad: 3 }] });
  assert.equal(r.ok, true);
  assert.equal(r.numeroPedido, "P-000007");
});

test("si el sistema rechaza (stock), devuelve el motivo para el comercio", async () => {
  usarTransporte(async () => respuesta(200, { success: true, data: { ok: false, motivo: "Stock insuficiente" } }));
  const r = await registrarPedidoMayorista({ distribuidoraId: 2, telefono: "1", items: [{ productoId: 1, cantidad: 1 }] });
  assert.deepEqual(r, { ok: false, motivo: "Stock insuficiente" });
});

test("si el sistema no responde, el pedido no se pierde: pide reintentar", async () => {
  usarTransporte(async () => {
    throw new Error("timeout");
  });
  const r = await registrarPedidoMayorista({ distribuidoraId: 2, telefono: "1", items: [{ productoId: 1, cantidad: 1 }] });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /confirmar\* en unos minutos/);
  const ctx = await obtenerContextoMayorista(2, "1");
  assert.equal(ctx.valida, false);
});

test("distribuidora inactiva", async () => {
  usarTransporte(async () => respuesta(404, { success: false, message: "Distribuidora inexistente o inactiva" }));
  const ctx = await obtenerContextoMayorista(9, "1");
  assert.deepEqual(ctx, { valida: false, motivo: "Distribuidora inexistente o inactiva" });
});

test("catálogo por lista", async () => {
  let url;
  usarTransporte(async (u) => {
    url = u;
    return respuesta(200, { success: true, data: { lista: "MAYORISTA", productos: [{ id: 1, precio: 10 }] } });
  });
  const p = await obtenerProductosMayorista(2, { lista: "MAYORISTA" });
  assert.match(url, /\/bot\/2\/productos\?lista=MAYORISTA$/);
  assert.equal(p.length, 1);
});
