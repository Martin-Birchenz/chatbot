export function requireAdminKey(req, res, next) {
  const expectedKey = process.env.ADMIN_API_KEY;
  const providedKey = req.header("x-admin-key");

  if (!expectedKey) {
    console.warn("[ADMIN AUTH] Falta ADMIN_API_KEY en variables de entorno");
    return res.status(503).json({
      ok: false,
      error: "Servicio de administración no configurado (falta ADMIN_API_KEY)",
    });
  }

  if (!providedKey || providedKey !== expectedKey) {
    return res.status(401).json({
      ok: false,
      error: "No autorizado: x-admin-key inválida o ausente",
    });
  }

  return next();
}
