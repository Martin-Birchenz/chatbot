import crypto from "node:crypto";

// Verifica que el webhook venga realmente de Meta (cabecera X-Hub-Signature-256).
// META_APP_SECRETS admite varios secretos separados por coma, porque cuando un
// cliente usa su propia app de Meta, los webhooks llegan firmados con SU secreto.
function obtenerSecretos() {
  const raw = [process.env.META_APP_SECRETS, process.env.META_APP_SECRET]
    .filter(Boolean)
    .join(",");
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function firmaValida(rawBody, firmaRecibida, secreto) {
  const esperada =
    "sha256=" +
    crypto.createHmac("sha256", secreto).update(rawBody).digest("hex");
  const a = Buffer.from(esperada);
  const b = Buffer.from(firmaRecibida);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function requireMetaSignature(req, res, next) {
  const secretos = obtenerSecretos();
  if (secretos.length === 0) {
    console.error(
      "[WEBHOOK] Falta META_APP_SECRET / META_APP_SECRETS: se rechazan todos los webhooks.",
    );
    return res.status(503).json({ ok: false, error: "Webhook no configurado" });
  }

  const firma = req.header("x-hub-signature-256");
  if (!firma || !req.rawBody) {
    return res.status(401).json({ ok: false, error: "Firma ausente" });
  }

  const ok = secretos.some((s) => firmaValida(req.rawBody, firma, s));
  if (!ok) {
    console.warn("[WEBHOOK] Firma inválida, request descartado.");
    return res.status(401).json({ ok: false, error: "Firma inválida" });
  }

  return next();
}
