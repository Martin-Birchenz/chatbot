const sesiones = new Map();

// Una conversación a medias vence a los 30 minutos sin actividad: el cliente vuelve al menú
// en vez de quedar atrapado en un trámite viejo. Además se limpian las vencidas para no
// llenar la memoria.
export const VIDA_SESION_MS = 30 * 60 * 1000;
const LIMPIEZA_CADA_MS = 10 * 60 * 1000;

function buildKey(rubro, empresaId, telefono) {
  const tel = String(telefono || "").replace(/\D/g, "");
  return `${rubro}:${empresaId}:${tel}`;
}

export function getSession(rubro, empresaId, telefono, ahora = Date.now()) {
  const key = buildKey(rubro, empresaId, telefono);
  const actual = sesiones.get(key);
  if (actual && ahora - actual.updatedAt > VIDA_SESION_MS) sesiones.delete(key);
  if (!sesiones.has(key)) {
    sesiones.set(key, {
      step: "MENU",
      borrador: [],
      updatedAt: ahora,
    });
  }
  const sesion = sesiones.get(key);
  // Cada vez que se usa, se renueva el plazo.
  sesion.updatedAt = ahora;
  return sesion;
}

export function resetSession(rubro, empresaId, telefono) {
  const key = buildKey(rubro, empresaId, telefono);
  sesiones.delete(key);
}

export function limpiarSesionesVencidas(ahora = Date.now()) {
  let borradas = 0;
  for (const [key, sesion] of sesiones) {
    if (ahora - sesion.updatedAt > VIDA_SESION_MS) {
      sesiones.delete(key);
      borradas += 1;
    }
  }
  return borradas;
}

setInterval(limpiarSesionesVencidas, LIMPIEZA_CADA_MS).unref();
