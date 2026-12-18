// Webhook de WhatsApp: un mensaje que falla no frena a los demás, los audios/imágenes reciben
// respuesta (una sola vez) y las sesiones vencen a los 30 minutos. Sin base real ni Meta real.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";

process.env.META_APP_SECRET = "secreto-de-prueba";
process.env.WHATSAPP_TOKEN = "token-de-prueba";
process.env.DB_HOST = "x";

const { default: pool } = await import("../src/config/db.js");
const enviados = [];
let guardados = [];
let fallaPara = "5491111111111";

pool.query = async (sql, params = []) => {
  if (/FROM whatsapp_tenants/.test(sql))
    return [[{ id: 1, rubro: "gestorcar", empresa_id: 5, nombre_cliente: "Taller", phone_number_id: params[0], access_token: "tok", admin_phone: null, status: "ACTIVE" }]];
  if (/INSERT INTO wa_mensajes/.test(sql)) { guardados.push(params); return [{ insertId: 1 }]; }
  if (/FROM wa_mensajes WHERE meta_message_id/.test(sql)) return [[]];
  if (/FROM whatsapp_handoffs/.test(sql)) return [[]];
  return [[]];
};
const fetchReal = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url).startsWith("http://127.0.0.1")) return fetchReal(url, opts);
  const body = JSON.parse(opts.body);
  enviados.push({ to: body.to, text: body.text.body });
  return { ok: true, json: async () => ({ messages: [{ id: "wamid.out" }] }) };
};

// El motor falla con un teléfono determinado (simula un error inesperado).
const engine = await import("../src/core/engine.js");
const original = engine.procesarMensajeEntrante;
const { default: whatsappRoutes } = await import("../src/channels/whatsapp/whatsapp.routes.js");

function firmar(raw) {
  return "sha256=" + crypto.createHmac("sha256", process.env.META_APP_SECRET).update(raw).digest("hex");
}
const msg = (id, from, type, extra = {}) => ({ id, from, type, ...extra });

test("un mensaje que falla no frena al resto y los audios reciben respuesta una sola vez", async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use("/wa", whatsappRoutes);
  const server = app.listen(0);
  try {
    // pool.query lanza para el teléfono que "falla" en cualquier consulta de motor: lo forzamos en el guardado del IN.
    const queryOriginal = pool.query;
    pool.query = async (sql, params = []) => {
      if (/INSERT INTO wa_mensajes/.test(sql) && params[3] === fallaPara && params[4] === "IN") throw new Error("falla simulada");
      return queryOriginal(sql, params);
    };
    const cuerpo = JSON.stringify({
      entry: [{ changes: [{ value: {
        metadata: { phone_number_id: "PN1" },
        contacts: [],
        messages: [
          msg("m1", fallaPara, "text", { text: { body: "hola" } }),
          msg("m2", "5492222222222", "audio", { audio: { id: "a" } }),
          msg("m3", "5492222222222", "image", { image: { id: "i" } }),
          msg("m4", "5493333333333", "reaction", { reaction: { emoji: "👍" } }),
        ],
      } }] }],
    });
    const r = await fetch(`http://127.0.0.1:${server.address().port}/wa/webhook`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": firmar(cuerpo) }, body: cuerpo,
    });
    assert.equal(r.status, 200);
    await new Promise((res) => setTimeout(res, 400));

    const aFalla = enviados.filter((e) => e.to === fallaPara);
    assert.equal(aFalla.length, 1, "el cliente cuyo mensaje falló recibe un aviso");
    assert.match(aFalla[0].text, /problema/);
    const aAudio = enviados.filter((e) => e.to === "5492222222222");
    assert.equal(aAudio.length, 1, "el audio recibe respuesta aunque el mensaje anterior falló, y la imagen siguiente no repite el aviso");
    assert.match(aAudio[0].text, /solo entiendo mensajes de texto/);
    assert.equal(enviados.filter((e) => e.to === "5493333333333").length, 0, "una reacción no recibe respuesta");
  } finally { server.close(); }
});

test("las sesiones vencen a los 30 minutos y se limpian", async () => {
  const { getSession, limpiarSesionesVencidas, VIDA_SESION_MS } = await import("../src/core/session.store.js");
  const t0 = 1_000_000;
  const s = getSession("gestorcar", 5, "549111", t0);
  s.step = "ESPERANDO_PATENTE";
  assert.equal(getSession("gestorcar", 5, "549111", t0 + VIDA_SESION_MS - 1000).step, "ESPERANDO_PATENTE", "dentro del plazo sigue");
  // el uso renueva el plazo
  assert.equal(getSession("gestorcar", 5, "549111", t0 + 2 * VIDA_SESION_MS - 2000).step, "ESPERANDO_PATENTE");
  const vencida = getSession("gestorcar", 5, "549111", t0 + 4 * VIDA_SESION_MS);
  assert.equal(vencida.step, "MENU", "vencida: vuelve al menú");
  getSession("gestorcar", 5, "549999", t0);
  assert.ok(limpiarSesionesVencidas(t0 + 10 * VIDA_SESION_MS) >= 1, "se limpian las vencidas");
});
