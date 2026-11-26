const sesiones = new Map();

function buildKey(rubro, empresaId, telefono) {
  const tel = String(telefono || "").replace(/\D/g, "");
  return `${rubro}:${empresaId}:${tel}`;
}

export function getSession(rubro, empresaId, telefono) {
  const key = buildKey(rubro, empresaId, telefono);
  if (!sesiones.has(key)) {
    sesiones.set(key, {
      step: "MENU",
      borrador: [],
      updatedAt: Date.now(),
    });
  }
  return sesiones.get(key);
}

export function resetSession(rubro, empresaId, telefono) {
  const key = buildKey(rubro, empresaId, telefono);
  sesiones.delete(key);
}
