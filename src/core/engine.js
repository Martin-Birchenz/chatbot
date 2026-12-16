import { getSession } from "./session.store.js";
import {
  obtenerDerivacionActiva,
  derivarAHumano,
  resolverDerivacion,
} from "./handoff.service.js";
import {
  obtenerContextoMayorista,
  obtenerProductosMayorista,
  registrarPedidoMayorista,
} from "../adapters/mayorista/mayorista.adapter.js";
import {
  interpretarPedidoConIA,
  buscarMejorProductoLocal,
} from "./ai-interpreter.js";
import {
  obtenerContextoGestorCar,
  consultarEstadoPorPatente,
  consultarHistorialPorPatente,
  consultarRecordatoriosPorPatente,
  consultarPresupuestoYSenaPorPatente,
  registrarSolicitudTurnoOPresupuesto,
} from "../adapters/gestocar/gestocar.adapter.js";
import {
  obtenerContextoEcommerceMt,
  buscarProductosEcommerceMt,
  consultarPedidoEcommerceMt,
} from "../adapters/ecommerce-mt/ecommerce-mt.adapter.js";
import {
  obtenerContextoNudo,
  buscarProductosNudo,
} from "../adapters/nudo/nudo.adapter.js";
import {
  obtenerContextoAgro,
  consultarStockInsumosAgro,
  consultarLotesYCampanasAgro,
  consultarAnimalPorCaravanaAgro,
} from "../adapters/agro/agro.adapter.js";
import {
  obtenerContextoSportCore,
  consultarSocioPorDniOSocio,
  consultarTurnosSocioOTelefono,
  consultarFaqsSportCore,
} from "../adapters/sportcore/sportcore.adapter.js";

const RUBROS_VALIDOS = new Set([
  "agro",
  "gestorcar",
  "mayorista",
  "ecommerce_mt",
  "nudo",
  "sportcore",
]);

function normalizarTexto(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function menuGeneralSelector() {
  return (
    `¡Hola! 👋 Bienvenido al asistente de *MB Software*.\n\n` +
    `¿Con qué rubro o sistema querés interactuar hoy?\n` +
    `1. *Agro* (insumos, lotes, campañas y hacienda)\n` +
    `2. *GestorCar* (taller, patentes, turnos y presupuestos)\n` +
    `3. *Mayorista* (distribuidora, catálogo y pedidos)\n` +
    `4. *E-commerce MT* (tienda, productos y pedidos)\n` +
    `5. *Nudo* (catálogo y pedidos)\n` +
    `6. *SportCore* (clubes, socios, cuotas, turnos y FAQs)\n\n` +
    `Respondé con el *número* o el *nombre del rubro*. (Podés escribir *cambiar rubro* en cualquier momento para volver acá).`
  );
}

function detectarRubroElegido(texto = "") {
  const limpio = normalizarTexto(texto);
  if (!limpio) return null;

  if (
    limpio === "1" ||
    limpio.includes("agro") ||
    limpio.includes("campo") ||
    limpio.includes("ganader")
  ) {
    return "agro";
  }
  if (
    limpio === "2" ||
    limpio.includes("gestorcar") ||
    limpio.includes("taller") ||
    limpio.includes("patente") ||
    limpio.includes("auto")
  ) {
    return "gestorcar";
  }
  if (
    limpio === "3" ||
    limpio.includes("mayorista") ||
    limpio.includes("distribuidora")
  ) {
    return "mayorista";
  }
  if (
    limpio === "4" ||
    limpio.includes("ecommerce") ||
    limpio.includes("e commerce") ||
    limpio.includes("tienda mt")
  ) {
    return "ecommerce_mt";
  }
  if (limpio === "5" || limpio.includes("nudo") || limpio.includes("niudo")) {
    return "nudo";
  }
  if (
    limpio === "6" ||
    limpio.includes("sportcore") ||
    limpio.includes("sport core") ||
    limpio.includes("club") ||
    limpio.includes("socio")
  ) {
    return "sportcore";
  }

  return null;
}

async function ejecutarDerivacion({
  rubro,
  empresaId,
  phoneNumberId = null,
  telefono,
  adminPhone = null,
  motivo = "Solicitud de atención humana",
  nombreDestino = "el equipo",
  minutosPausa = 120,
}) {
  await derivarAHumano({
    rubro,
    empresaId,
    phoneNumberId,
    telefono,
    adminPhone,
    motivo,
    minutosPausa,
  });

  const contactoTxt = adminPhone ? ` (${adminPhone})` : "";
  return {
    ok: true,
    rubro,
    derivado: true,
    notificacionAdmin:
      `🚨 *Derivación a humano — ${rubro.toUpperCase()}*\n` +
      `• Empresa/Club ID: ${empresaId}\n` +
      `• Teléfono usuario: ${telefono}\n` +
      `• Motivo: ${motivo}\n` +
      `• Bot pausado para este chat por ${minutosPausa} min (escribí *reactivar bot* para retomar).`,
    reply:
      `🙋‍♂️ Derivamos tu consulta con *${nombreDestino}*${contactoTxt}. Enseguida te responden por acá.\n\n` +
      `(El bot quedó pausado en este chat para no pisar la atención humana. Escribí *reactivar bot* si querés volver al menú automático).`,
  };
}

function construirMenuInicial(contexto) {
  const nombreNegocio = contexto.distribuidora.nombre_fantasia;

  if (contexto.cliente) {
    return (
      `¡Hola ${contexto.cliente.nombreFantasia}! 👋 Bienvenido a *${nombreNegocio}* (Lista: ${contexto.listaPrecios}).\n\n` +
      `Elegí una opción:\n` +
      `1. Armar un pedido\n` +
      `2. Consultar catálogo, precios o stock\n` +
      `3. Ver mi saldo / cuenta corriente\n` +
      `4. Hablar con alguien de la distribuidora`
    );
  }

  return (
    `¡Hola! 👋 Bienvenido a *${nombreNegocio}*.\n\n` +
    `Elegí una opción para ayudarte:\n` +
    `1. Consultar productos y precios de referencia\n` +
    `2. Horarios, dirección o formas de pago\n` +
    `3. Quiero hacerme cliente mayorista / hablar con ventas`
  );
}

// El catálogo sale de la API de GestorMayorista (con el precio de la lista pedida)
async function obtenerProductosDistribuidora(distribuidoraId, listaPrecios) {
  return obtenerProductosMayorista(distribuidoraId, { lista: listaPrecios });
}

async function listarCatalogoCorto(distribuidoraId, listaPrecios) {
  const rows = await obtenerProductosDistribuidora(
    distribuidoraId,
    listaPrecios,
  );
  const primerosDiez = rows.slice(0, 10);

  if (!primerosDiez.length) {
    return "Por el momento no hay productos activos cargados para mostrar.";
  }

  const lineas = primerosDiez.map((p) => {
    const stockTxt =
      Number(p.stock_actual) > 0 ? `Stock: ${p.stock_actual}` : "Sin stock";
    const promoTxt = p.promo ? ` | 🏷️ ${p.promo}` : "";
    return `• *${p.nombre}* (${p.unidad_venta}) — $${Number(p.precio).toLocaleString("es-AR")} | ${stockTxt}${promoTxt}`;
  });

  return (
    `📦 *Catálogo (${listaPrecios}) — primeros 10 ítems:*\n` + lineas.join("\n")
  );
}

function extraerCantidadEnTexto(texto) {
  const limpio = normalizarTexto(texto);
  if (/\bmedia docena\b/.test(limpio)) return 6;
  if (/\bun par\b/.test(limpio)) return 2;

  const numMatch = limpio.match(/\b(\d+)\b/);
  if (numMatch) return Math.max(1, Number(numMatch[1]));

  const palabras = {
    un: 1,
    una: 1,
    uno: 1,
    dos: 2,
    tres: 3,
    cuatro: 4,
    cinco: 5,
    seis: 6,
    siete: 7,
    ocho: 8,
    nueve: 9,
    diez: 10,
    doce: 12,
    docena: 12,
  };

  for (const [palabra, val] of Object.entries(palabras)) {
    if (new RegExp(`\\b${palabra}\\b`).test(limpio)) {
      return val;
    }
  }

  return null;
}

function evaluarItemContraStock(prod, cantidad) {
  const stockDisp = Number(prod.stock_actual || 0);
  const precioUnitario = Number(prod.precio || 0);

  if (stockDisp <= 0) {
    return {
      estado: "SIN_STOCK",
      productoId: prod.id,
      nombre: prod.nombre,
      unidadVenta: prod.unidad_venta,
      cantidad,
      stockDisponible: stockDisp,
      precioUnitario,
      subtotal: 0,
    };
  }

  if (cantidad > stockDisp) {
    return {
      estado: "STOCK_PARCIAL",
      productoId: prod.id,
      nombre: prod.nombre,
      unidadVenta: prod.unidad_venta,
      cantidad,
      stockDisponible: stockDisp,
      precioUnitario,
      subtotal: 0,
    };
  }

  return {
    estado: "OK",
    productoId: prod.id,
    nombre: prod.nombre,
    unidadVenta: prod.unidad_venta,
    cantidad,
    stockDisponible: stockDisp,
    precioUnitario,
    subtotal: cantidad * precioUnitario,
  };
}

async function intentarEditarBorrador(texto, session, empresaId, listaPrecios) {
  const limpio = normalizarTexto(texto);
  if (!session.borrador || !Array.isArray(session.borrador.items)) {
    return false;
  }

  const subOrdenes = limpio
    .split(/\s+(?:y|e)\s+|,|;|\n/g)
    .map((s) => s.trim())
    .filter(Boolean);

  const regexQuitar =
    /\b(saca|sacar|borra|borrar|quita|quitar|elimina|eliminar)\b/;
  const regexCambiar = /\b(cambia|cambiar|pone|poner|deja|dejar|fija|fijar)\b/;
  const regexAgregar =
    /\b(agrega|agregar|suma|sumar|anadi|anadir|mete|meter)\b/;

  const tieneAlgunaAccion = subOrdenes.some(
    (s) => regexQuitar.test(s) || regexCambiar.test(s) || regexAgregar.test(s),
  );

  if (!tieneAlgunaAccion) {
    return false;
  }

  const productos = await obtenerProductosDistribuidora(
    empresaId,
    listaPrecios,
  );

  const itemsActuales = [...session.borrador.items];
  let huboCambios = false;

  for (const orden of subOrdenes) {
    const esQuitar = regexQuitar.test(orden);
    const esAgregar = regexAgregar.test(orden);
    const esCambiar = regexCambiar.test(orden) && !esAgregar;

    if (!esQuitar && !esCambiar && !esAgregar) continue;

    const consultaLimpia = orden
      .replace(
        /\b(saca|sacar|borra|borrar|quita|quitar|elimina|eliminar|cambia|cambiar|pone|poner|deja|dejar|fija|fijar|agrega|agregar|suma|sumar|anadi|anadir|mete|meter|a|en|de|del|la|el|los|las|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|docena|media|par|mas|packs?|bultos?|cajas?|cajones?|unidades?|kg|kilos?|litros?|lt)\b/g,
        " ",
      )
      .replace(/\d+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (esQuitar) {
      const tokens = consultaLimpia.split(" ").filter((t) => t.length >= 3);
      const idx = itemsActuales.findIndex((it) => {
        const nom = normalizarTexto(it.nombre || it.consulta || "");
        return tokens.some((tk) => nom.includes(tk));
      });

      if (idx !== -1) {
        itemsActuales.splice(idx, 1);
        huboCambios = true;
      }
      continue;
    }

    const prodMatch =
      buscarMejorProductoLocal(consultaLimpia, productos) ||
      buscarMejorProductoLocal(orden, productos);

    if (!prodMatch) continue;

    const cant = extraerCantidadEnTexto(orden) ?? 1;
    const idxExistente = itemsActuales.findIndex(
      (it) => Number(it.productoId) === Number(prodMatch.id),
    );

    if (esCambiar) {
      const nuevoItem = evaluarItemContraStock(prodMatch, cant);
      if (idxExistente !== -1) {
        itemsActuales[idxExistente] = nuevoItem;
      } else {
        itemsActuales.push(nuevoItem);
      }
      huboCambios = true;
      continue;
    }

    if (esAgregar) {
      const cantAnterior =
        idxExistente !== -1
          ? Number(itemsActuales[idxExistente].cantidad || 0)
          : 0;
      const itemActualizado = evaluarItemContraStock(
        prodMatch,
        cantAnterior + cant,
      );

      if (idxExistente !== -1) {
        itemsActuales[idxExistente] = itemActualizado;
      } else {
        itemsActuales.push(itemActualizado);
      }
      huboCambios = true;
    }
  }

  if (huboCambios) {
    session.borrador.items = itemsActuales;
    return true;
  }

  return false;
}

function formatearBorrador(cliente, listaPrecios, borrador) {
  const okItems = borrador.items.filter((i) => i.estado === "OK");
  const alertas = borrador.items.filter((i) => i.estado !== "OK");

  const subtotalOk = okItems.reduce((acc, item) => acc + item.subtotal, 0);
  const nuevoSaldoEstimado = cliente.saldoActual + subtotalOk;
  const excedeCredito =
    cliente.limiteCredito > 0 && nuevoSaldoEstimado > cliente.limiteCredito;

  const lineasOk = okItems.map(
    (i) =>
      `• ${i.cantidad} x *${i.nombre}* (${i.unidadVenta}) — $${i.precioUnitario.toLocaleString("es-AR")} = *$${i.subtotal.toLocaleString("es-AR")}*`,
  );

  const lineasAlerta = alertas.map((a) => {
    if (a.estado === "SIN_STOCK") {
      return `⚠️ *${a.nombre}* (${a.unidadVenta}): pediste ${a.cantidad}, pero hoy figura *sin stock*.`;
    }
    if (a.estado === "STOCK_PARCIAL") {
      return `⚠️ *${a.nombre}* (${a.unidadVenta}): pediste ${a.cantidad}, pero hay *${a.stockDisponible}* en stock (subtotal posible con ${a.stockDisponible}: $${(a.stockDisponible * a.precioUnitario).toLocaleString("es-AR")}).`;
    }
    return `❓ No encontré un producto claro para *"${a.consulta}"* (pediste ${a.cantidad}).`;
  });

  let msg = `📝 *Borrador de pedido — ${cliente.nombreFantasia}* (Lista: ${listaPrecios})\n\n`;

  if (lineasOk.length) {
    msg += `*Ítems disponibles:*\n` + lineasOk.join("\n") + "\n\n";
  } else {
    msg += `No hay ítems con stock completo listos para sumar todavía.\n\n`;
  }

  if (lineasAlerta.length) {
    msg += `*Observaciones:*\n` + lineasAlerta.join("\n") + "\n\n";
  }

  msg += `💰 *Subtotal disponible:* $${subtotalOk.toLocaleString("es-AR")}\n`;
  msg += `💳 *Saldo actual:* $${cliente.saldoActual.toLocaleString("es-AR")} | *Límite:* $${cliente.limiteCredito.toLocaleString("es-AR")}\n`;

  if (excedeCredito) {
    msg += `🚨 *Atención:* con este subtotal el saldo estimado ($${nuevoSaldoEstimado.toLocaleString("es-AR")}) supera el límite de crédito.\n\n`;
  } else {
    msg += `\n`;
  }

  msg += `Respondé *CONFIRMAR* para registrar el pedido, *CANCELAR* para descartarlo, o escribí otro mensaje para ajustar.`;
  return msg;
}

export async function procesarMensajeEntrante({
  rubro,
  empresaId,
  telefono,
  mensaje,
  phoneNumberId = null,
  adminPhone = null,
}) {
  const texto = String(mensaje || "").trim();
  const lower = texto.toLowerCase();
  const limpio = normalizarTexto(texto);
  const empId = Number(empresaId || 1);

  const generalSession = getSession("general", empId, telefono);
  let rubroResuelto = rubro;

  if (!rubroResuelto || rubroResuelto === "general") {
    if (
      generalSession.rubroActivo &&
      RUBROS_VALIDOS.has(generalSession.rubroActivo)
    ) {
      rubroResuelto = generalSession.rubroActivo;
    }
  }

  const rubroEfectivo = rubroResuelto || "general";

  // Permitir reactivar el bot si estaba derivado a humano
  if (["reactivar bot", "volver al bot", "activar bot"].includes(limpio)) {
    await resolverDerivacion({
      rubro: rubroEfectivo,
      empresaId: empId,
      telefono,
    });
    const s = getSession(rubroEfectivo, empId, telefono);
    s.step = "MENU";
    return {
      ok: true,
      rubro: rubroEfectivo,
      step: "MENU",
      reply:
        "✅ Bot reactivado. Escribí *hola* o *menú* para ver las opciones.",
    };
  }

  // Si está derivado a humano, no pisamos la conversación del administrador
  const derivacionActiva = await obtenerDerivacionActiva({
    rubro: rubroEfectivo,
    empresaId: empId,
    telefono,
  });
  if (derivacionActiva) {
    return {
      ok: true,
      rubro: rubroEfectivo,
      derivado: true,
      silenciado: true,
      reply: null,
    };
  }

  // Permitir cambiar de rubro en cualquier momento si el usuario lo pide
  if (
    ["cambiar rubro", "rubros", "otro rubro", "cambiar sistema"].includes(
      limpio,
    )
  ) {
    generalSession.rubroActivo = null;
    return {
      ok: true,
      rubro: "general",
      step: "SELECTOR_RUBRO",
      reply: menuGeneralSelector(),
    };
  }

  if (!rubroResuelto || rubroResuelto === "general") {
    const elegido = detectarRubroElegido(texto);
    if (elegido) {
      generalSession.rubroActivo = elegido;
      return procesarMensajeEntrante({
        rubro: elegido,
        empresaId: empId,
        telefono,
        mensaje: "hola",
        phoneNumberId,
        adminPhone,
      });
    }

    return {
      ok: true,
      rubro: "general",
      step: "SELECTOR_RUBRO",
      reply: menuGeneralSelector(),
    };
  }

  // ---------------- SPORTCORE ----------------
  if (rubroResuelto === "sportcore") {
    const contexto = await obtenerContextoSportCore(empId, telefono);
    if (!contexto.valida) {
      return { ok: false, reply: contexto.motivo };
    }

    const session = getSession(rubroResuelto, empId, telefono);
    const nombreClub = contexto.club.short_name || contexto.club.name;
    const adminDestino = adminPhone || contexto.adminPhone;

    const menuClub = () => {
      const saludo = contexto.socio
        ? `¡Hola ${contexto.socio.first_name || ""}! 👋 Te comunicás con *${nombreClub}*.`
        : `¡Hola! 👋 Bienvenido a *${nombreClub}*.`;

      return (
        `${saludo}\n\n` +
        `¿En qué te podemos ayudar?\n` +
        `1. Consultar estado de socio y cuota (por DNI o N° socio)\n` +
        `2. Ver mis turnos / reservas\n` +
        `3. Preguntas frecuentes, dirección y datos del club\n` +
        `4. Hablar con secretaría / administrador`
      );
    };

    if (!texto || ["hola", "menu", "menú", "inicio", "0"].includes(lower)) {
      session.step = "MENU";
      return {
        ok: true,
        rubro: "sportcore",
        identificado: Boolean(contexto.socio),
        step: session.step,
        reply: menuClub(),
      };
    }

    if (session.step === "CONSULTANDO_SOCIO_SC") {
      session.step = "MENU";
      const socioInfo = await consultarSocioPorDniOSocio(empId, texto);
      if (!socioInfo) {
        return {
          ok: true,
          rubro: "sportcore",
          step: session.step,
          reply:
            `No encontré un socio con *"${texto}"* en *${nombreClub}*.\n\n` +
            menuClub(),
        };
      }

      const pagadoHasta = socioInfo.paid_until
        ? new Date(socioInfo.paid_until).toLocaleDateString("es-AR")
        : "Sin fecha registrada";

      return {
        ok: true,
        rubro: "sportcore",
        step: session.step,
        reply:
          `🏅 *Socio #${socioInfo.member_number || socioInfo.id} — ${socioInfo.first_name || ""} ${socioInfo.last_name || ""}*\n` +
          `• DNI: ${socioInfo.dni || "N/D"}\n` +
          `• Estado: *${socioInfo.status || "N/D"}*\n` +
          `• Al día hasta: *${pagadoHasta}*\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "1" ||
      lower.includes("socio") ||
      lower.includes("cuota") ||
      lower.includes("dni")
    ) {
      session.step = "CONSULTANDO_SOCIO_SC";
      return {
        ok: true,
        rubro: "sportcore",
        step: session.step,
        reply: `🪪 Escribime tu *DNI* o *número de socio* para consultar tu estado en *${nombreClub}*.`,
      };
    }

    if (
      lower === "2" ||
      lower.includes("turno") ||
      lower.includes("reserva") ||
      lower.includes("cancha")
    ) {
      const turnos = await consultarTurnosSocioOTelefono(
        empId,
        telefono,
        contexto.socio?.id || null,
      );

      const lineas = turnos.length
        ? turnos.map((t) => {
            const fechaTxt = t.reservation_date
              ? new Date(t.reservation_date).toLocaleDateString("es-AR")
              : "";
            return `• *${fechaTxt}* ${t.start_time || ""}–${t.end_time || ""} | Estado: *${t.status}* | Pago: ${t.payment_status}`;
          })
        : [
            "No encontré turnos registrados asociados a tu teléfono o ficha de socio.",
          ];

      return {
        ok: true,
        rubro: "sportcore",
        step: session.step,
        reply: `🎾 *Turnos — ${nombreClub}:*\n${lineas.join("\n")}\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "3" ||
      lower.includes("faq") ||
      lower.includes("info") ||
      lower.includes("direccion") ||
      lower.includes("dirección")
    ) {
      const faqs = await consultarFaqsSportCore(empId);
      const faqsTxt = faqs.length
        ? faqs.map((f) => `• *${f.question}*: ${f.answer}`).join("\n")
        : "Consultá con secretaría por horarios, aranceles y disciplinas.";

      const dirTxt = contexto.club.address
        ? `\n• Dirección: ${contexto.club.address}`
        : "";
      const aliasTxt = contexto.club.bank_alias
        ? `\n• Alias: *${contexto.club.bank_alias}*`
        : "";

      return {
        ok: true,
        rubro: "sportcore",
        step: session.step,
        reply: `ℹ️ *${nombreClub}*${dirTxt}${aliasTxt}\n\n${faqsTxt}\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "4" ||
      lower.includes("secretaria") ||
      lower.includes("secretaría") ||
      lower.includes("humano") ||
      lower.includes("admin")
    ) {
      return ejecutarDerivacion({
        rubro: "sportcore",
        empresaId: empId,
        phoneNumberId,
        telefono,
        adminPhone: adminDestino,
        motivo: "Consulta derivada a secretaría/administrador del club",
        nombreDestino: `secretaría de *${nombreClub}*`,
      });
    }

    return {
      ok: true,
      rubro: "sportcore",
      step: session.step,
      reply: menuClub(),
    };
  }

  // ---------------- GESTORCAR ----------------
  if (rubroResuelto === "gestorcar") {
    const contexto = await obtenerContextoGestorCar(empId, telefono);
    if (!contexto.valida) {
      return { ok: false, reply: contexto.motivo };
    }

    const session = getSession(rubroResuelto, empId, telefono);
    const nombreTaller = contexto.taller.nombre;
    const adminDestino = adminPhone || contexto.taller.telefono || null;

    const menuTaller = () => {
      const saludo = contexto.cliente
        ? `¡Hola ${contexto.cliente.nombre_completo}! 👋 Te comunicás con *${nombreTaller}*.`
        : `¡Hola! 👋 Bienvenido a *${nombreTaller}*.`;

      return (
        `${saludo}\n\n` +
        `¿En qué te podemos ayudar?\n` +
        `1. Estado de un vehículo por patente\n` +
        `2. Historial y últimos servicios por patente\n` +
        `3. Pedir turno o presupuesto\n` +
        `4. Consultar próximo service\n` +
        `5. Consultar presupuesto, seña y saldo\n` +
        `6. Horarios, dirección y servicios\n` +
        `7. Hablar con el taller`
      );
    };

    if (!texto || ["hola", "menu", "menú", "inicio", "0"].includes(lower)) {
      session.step = "MENU";
      session.solicitudDraft = null;
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply: menuTaller(),
      };
    }

    if (session.step === "SOLICITUD_DETALLE") {
      session.solicitudDraft = {
        tipo: session.solicitudDraft?.tipo || "TURNO",
        detalle: texto,
      };
      session.step = "SOLICITUD_PATENTE_HORARIO";
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          "Perfecto. Ahora indicame la *patente* (o modelo del auto) y qué *día / franja horaria* preferís.",
      };
    }

    if (session.step === "SOLICITUD_PATENTE_HORARIO") {
      const matchPat = texto
        .toUpperCase()
        .match(/[A-Z]{2}\d{3}[A-Z]{2}|[A-Z]{3}\d{3}/);
      const patenteDetectada = matchPat ? matchPat[0] : null;
      const tipo = session.solicitudDraft?.tipo || "TURNO";
      const detalle = session.solicitudDraft?.detalle || texto;

      const guardada = await registrarSolicitudTurnoOPresupuesto({
        tallerId: empId,
        telefono,
        patente: patenteDetectada,
        tipo,
        detalle,
        franjaHoraria: texto,
      });

      session.step = "MENU";
      session.solicitudDraft = null;

      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        solicitud: guardada,
        reply:
          `✅ *Solicitud de ${tipo.toLowerCase()} registrada (#${guardada.id})*\n` +
          `• Detalle: ${guardada.detalle}\n` +
          (guardada.patente ? `• Patente: *${guardada.patente}*\n` : "") +
          `• Disponibilidad: ${guardada.franjaHoraria}\n\n` +
          `El equipo de *${nombreTaller}* lo revisará y te confirmará por acá.\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    const posiblePatente = texto.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const esPatenteFormato =
      /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(posiblePatente) ||
      /^[A-Z]{3}\d{3}$/.test(posiblePatente);

    if (
      (session.step === "ESPERANDO_PATENTE" ||
        session.step === "ESPERANDO_PATENTE_HISTORIAL" ||
        session.step === "ESPERANDO_PATENTE_SERVICE" ||
        session.step === "ESPERANDO_PATENTE_PRESUPUESTO" ||
        esPatenteFormato) &&
      !["1", "2", "3", "4", "5", "6", "7"].includes(lower)
    ) {
      const modo = session.step;
      session.step = "MENU";

      if (!esPatenteFormato) {
        return {
          ok: true,
          rubro: "gestorcar",
          identificado: Boolean(contexto.cliente),
          step: session.step,
          reply:
            `No reconocí una patente válida en *"${texto}"* (ej: *AF123JK* o *AB452CD*).\n\n` +
            menuTaller(),
        };
      }

      if (modo === "ESPERANDO_PATENTE_HISTORIAL") {
        const hist = await consultarHistorialPorPatente(empId, posiblePatente);
        if (!hist.encontrada) {
          return {
            ok: true,
            rubro: "gestorcar",
            identificado: Boolean(contexto.cliente),
            step: session.step,
            reply:
              `No encontré historial para la patente *${posiblePatente}* en *${nombreTaller}*.\n\n` +
              menuTaller(),
          };
        }

        const lineasHist = hist.ordenes.length
          ? hist.ordenes.map(
              (o) =>
                `• *Orden #${o.id}* (${o.estado}) — ${o.falla} | Total: $${o.total.toLocaleString("es-AR")} | Saldo: $${o.saldoPendiente.toLocaleString("es-AR")}`,
            )
          : ["Sin órdenes registradas todavía."];

        return {
          ok: true,
          rubro: "gestorcar",
          identificado: Boolean(contexto.cliente),
          step: session.step,
          reply:
            `📋 *Historial — ${hist.vehiculo.marca} ${hist.vehiculo.modelo}* (*${hist.vehiculo.patente}*)\n` +
            `${lineasHist.join("\n")}\n\n` +
            `Escribí *0* o *menú* para volver atrás.`,
        };
      }

      if (modo === "ESPERANDO_PATENTE_SERVICE") {
        const recs = await consultarRecordatoriosPorPatente(
          empId,
          posiblePatente,
        );
        if (!recs.length) {
          return {
            ok: true,
            rubro: "gestorcar",
            identificado: Boolean(contexto.cliente),
            step: session.step,
            reply:
              `No hay recordatorios de próximo service cargados para la patente *${posiblePatente}*.\n\n` +
              menuTaller(),
          };
        }

        const lineasRec = recs.map((r) => {
          const fechaTxt = r.fecha_recordatorio
            ? new Date(r.fecha_recordatorio).toLocaleDateString("es-AR")
            : "A confirmar";
          const kmTxt = r.km_proximo
            ? ` | Km estimado: ${Number(r.km_proximo).toLocaleString("es-AR")} km`
            : "";
          return `• *${r.motivo}* — Fecha sugerida: *${fechaTxt}*${kmTxt}`;
        });

        return {
          ok: true,
          rubro: "gestorcar",
          identificado: Boolean(contexto.cliente),
          step: session.step,
          reply:
            `🔔 *Próximo service — Patente ${posiblePatente}*\n` +
            `${lineasRec.join("\n")}\n\n` +
            `Escribí *0* o *menú* para volver atrás.`,
        };
      }

      if (modo === "ESPERANDO_PATENTE_PRESUPUESTO") {
        const info = await consultarPresupuestoYSenaPorPatente(
          empId,
          posiblePatente,
        );
        if (!info.encontrada) {
          return {
            ok: true,
            rubro: "gestorcar",
            identificado: Boolean(contexto.cliente),
            step: session.step,
            reply:
              `No encontré registros de presupuesto o seña para la patente *${posiblePatente}*.\n\n` +
              menuTaller(),
          };
        }

        let txt = `💰 *Presupuesto, seña y saldo — ${info.vehiculo.marca} ${info.vehiculo.modelo}* (*${info.vehiculo.patente}*)\n`;
        if (info.orden) {
          txt +=
            `• Orden #${info.orden.id} (${info.orden.estado}): Total $${info.orden.total.toLocaleString("es-AR")}\n` +
            `• Seña / Pagado: *$${info.orden.totalPagado.toLocaleString("es-AR")}*\n` +
            `• Saldo pendiente: *$${info.orden.saldoPendiente.toLocaleString("es-AR")}*\n`;
        } else {
          txt += `• Sin orden activa con cobros registrados.\n`;
        }
        if (info.presupuesto) {
          txt += `• Último presupuesto #${info.presupuesto.id} (${info.presupuesto.estado}): $${Number(info.presupuesto.total || 0).toLocaleString("es-AR")}\n`;
        }
        txt += `\nEscribí *0* o *menú* para volver atrás.`;

        return {
          ok: true,
          rubro: "gestorcar",
          identificado: Boolean(contexto.cliente),
          step: session.step,
          reply: txt,
        };
      }

      const resPat = await consultarEstadoPorPatente(empId, posiblePatente);
      if (!resPat.encontrada) {
        return {
          ok: true,
          rubro: "gestorcar",
          identificado: Boolean(contexto.cliente),
          step: session.step,
          reply:
            `No encontré registros para la patente *${posiblePatente}* en *${nombreTaller}*.\n\n` +
            menuTaller(),
        };
      }

      const { vehiculo, orden } = resPat;
      let detalleOrden =
        "El vehículo figura registrado, pero no tiene una orden de trabajo abierta o reciente.";

      if (orden) {
        detalleOrden =
          `• *Orden #${orden.id}* — Estado: *${orden.estado}*\n` +
          `• Trabajo/Falla: ${orden.falla}\n` +
          `• Total: $${orden.total.toLocaleString("es-AR")} | Pagado: $${orden.totalPagado.toLocaleString("es-AR")} | *Saldo pendiente: $${orden.saldoPendiente.toLocaleString("es-AR")}*`;
      }

      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          `🚗 *${vehiculo.marca} ${vehiculo.modelo}* (Patente: *${vehiculo.patente}*)\n` +
          `${detalleOrden}\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (lower === "1" || lower.includes("estado") || lower.includes("auto")) {
      session.step = "ESPERANDO_PATENTE";
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          "🔎 Escribime la *patente* del vehículo (ej: *AF123JK* o *AB452CD*) para consultar su estado actual.",
      };
    }

    if (
      lower === "2" ||
      lower.includes("historial") ||
      lower.includes("servicio")
    ) {
      session.step = "ESPERANDO_PATENTE_HISTORIAL";
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          "📋 Escribime la *patente* del vehículo para ver su *historial y últimos servicios*.",
      };
    }

    if (
      lower === "3" ||
      lower.includes("turno") ||
      lower.includes("presupuesto pedir")
    ) {
      session.step = "SOLICITUD_DETALLE";
      session.solicitudDraft = {
        tipo: lower.includes("presupuesto") ? "PRESUPUESTO" : "TURNO",
      };
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          "📅 Contame qué *falla, service o presupuesto* necesitás para el vehículo.",
      };
    }

    if (
      lower === "4" ||
      lower.includes("service") ||
      lower.includes("recordatorio")
    ) {
      session.step = "ESPERANDO_PATENTE_SERVICE";
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          "🔔 Escribime la *patente* para consultar la fecha o kilometraje del *próximo service*.",
      };
    }

    if (
      lower === "5" ||
      lower.includes("presupuesto") ||
      lower.includes("sena") ||
      lower.includes("seña") ||
      lower.includes("saldo")
    ) {
      session.step = "ESPERANDO_PATENTE_PRESUPUESTO";
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          "💰 Escribime la *patente* para consultar el *presupuesto, seña abonada y saldo pendiente*.",
      };
    }

    if (
      lower === "6" ||
      lower.includes("horario") ||
      lower.includes("direccion") ||
      lower.includes("dirección")
    ) {
      return {
        ok: true,
        rubro: "gestorcar",
        identificado: Boolean(contexto.cliente),
        step: session.step,
        reply:
          `🛠️ *${nombreTaller}*\n` +
          `• Dirección: ${contexto.taller.direccion || "A consultar"}\n` +
          `• Horarios: ${contexto.taller.horarios || "A consultar"}\n` +
          `• Servicios: ${contexto.taller.descripcion_servicios || "Mecánica general y mantenimiento"}\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (lower === "7" || lower.includes("hablar") || lower.includes("taller")) {
      return ejecutarDerivacion({
        rubro: "gestorcar",
        empresaId: empId,
        phoneNumberId,
        telefono,
        adminPhone: adminDestino,
        motivo: "Consulta derivada al taller",
        nombreDestino: `*${nombreTaller}*`,
      });
    }

    return {
      ok: true,
      rubro: "gestorcar",
      identificado: Boolean(contexto.cliente),
      step: session.step,
      reply: menuTaller(),
    };
  }

  // ---------------- ECOMMERCE_MT ----------------
  if (rubroResuelto === "ecommerce_mt") {
    const contexto = await obtenerContextoEcommerceMt(empId, telefono);
    if (!contexto.valida) {
      return { ok: false, reply: contexto.motivo };
    }

    const session = getSession(rubroResuelto, empId, telefono);
    const nombreTienda = contexto.store.name;
    const adminDestino = adminPhone || contexto.store.whatsapp_number || null;

    const menuTienda = () =>
      `¡Hola! 👋 Bienvenido a *${nombreTienda}*.\n\n` +
      `¿En qué te podemos ayudar?\n` +
      `1. Buscar productos, variantes y stock\n` +
      `2. Consultar estado de un pedido\n` +
      `3. Medios de pago, envíos y retiro\n` +
      `4. Hablar con la tienda`;

    if (!texto || ["hola", "menu", "menú", "inicio", "0"].includes(lower)) {
      session.step = "MENU";
      return {
        ok: true,
        rubro: "ecommerce_mt",
        step: session.step,
        reply: menuTienda(),
      };
    }

    if (session.step === "BUSCANDO_PRODUCTO_MT") {
      session.step = "MENU";
      const productos = await buscarProductosEcommerceMt(empId, texto);
      if (!productos.length) {
        return {
          ok: true,
          rubro: "ecommerce_mt",
          step: session.step,
          reply:
            `No encontré productos para *"${texto}"* en *${nombreTienda}*.\n\n` +
            menuTienda(),
        };
      }

      const lines = productos.map((p) => {
        const variantesTxt = p.variants.length
          ? p.variants
              .map(
                (v) =>
                  `${v.value}: $${v.price.toLocaleString("es-AR")} (${v.stock > 0 ? `${v.stock} disp.` : "sin stock"})`,
              )
              .join(" | ")
          : `Base: $${p.basePrice.toLocaleString("es-AR")} (${p.unitType})`;
        return `• *${p.name}* — ${variantesTxt}`;
      });

      return {
        ok: true,
        rubro: "ecommerce_mt",
        step: session.step,
        reply:
          `🛍️ *Resultados en ${nombreTienda}:*\n` +
          `${lines.join("\n")}\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (session.step === "CONSULTANDO_PEDIDO_MT") {
      session.step = "MENU";
      const codigo = /^ORD-\d+$/i.test(texto) ? texto : "";
      const pedido = await consultarPedidoEcommerceMt(empId, codigo, telefono);

      if (!pedido) {
        return {
          ok: true,
          rubro: "ecommerce_mt",
          step: session.step,
          reply:
            `No encontré un pedido con ese código o teléfono en *${nombreTienda}*.\n\n` +
            menuTienda(),
        };
      }

      return {
        ok: true,
        rubro: "ecommerce_mt",
        step: session.step,
        reply:
          `📦 *Pedido ${pedido.order_number}* (${nombreTienda})\n` +
          `• Estado: *${pedido.status}*\n` +
          `• Entrega: ${pedido.delivery_method} | Pago: ${pedido.payment_method}\n` +
          `• Total: *$${Number(pedido.total_amount || 0).toLocaleString("es-AR")}*\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "1" ||
      lower.includes("producto") ||
      lower.includes("stock") ||
      lower.includes("precio")
    ) {
      session.step = "BUSCANDO_PRODUCTO_MT";
      return {
        ok: true,
        rubro: "ecommerce_mt",
        step: session.step,
        reply: `🔎 ¿Qué producto, variante o categoría querés consultar en *${nombreTienda}*?`,
      };
    }

    if (lower === "2" || lower.includes("pedido") || lower.includes("ord-")) {
      session.step = "CONSULTANDO_PEDIDO_MT";
      return {
        ok: true,
        rubro: "ecommerce_mt",
        step: session.step,
        reply:
          "🧾 Escribí tu número de pedido (ej: *ORD-482910*) o confirmá para buscar por tu teléfono.",
      };
    }

    if (
      lower === "3" ||
      lower.includes("envio") ||
      lower.includes("envío") ||
      lower.includes("pago") ||
      lower.includes("alias")
    ) {
      return {
        ok: true,
        rubro: "ecommerce_mt",
        step: session.step,
        reply:
          `🚚 *Envíos y pagos — ${nombreTienda}*\n` +
          `• Retiro en local: ${contexto.store.allow_pickup ? "Disponible" : "No disponible"}\n` +
          `• Envío / Cadetería: ${contexto.store.allow_delivery ? `Disponible (tarifa base $${Number(contexto.store.flat_delivery_cost || 0).toLocaleString("es-AR")})` : "No disponible"}\n` +
          (contexto.store.bank_alias
            ? `• Alias transferencia: *${contexto.store.bank_alias}*\n`
            : "") +
          (contexto.store.address
            ? `• Dirección: ${contexto.store.address}\n`
            : "") +
          `\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "4" ||
      lower.includes("hablar") ||
      lower.includes("humano") ||
      lower.includes("tienda")
    ) {
      return ejecutarDerivacion({
        rubro: "ecommerce_mt",
        empresaId: empId,
        phoneNumberId,
        telefono,
        adminPhone: adminDestino,
        motivo: "Consulta derivada a la tienda",
        nombreDestino: `*${nombreTienda}*`,
      });
    }

    return {
      ok: true,
      rubro: "ecommerce_mt",
      step: session.step,
      reply: menuTienda(),
    };
  }

  // ---------------- NUDO ----------------
  if (rubroResuelto === "nudo") {
    const contexto = await obtenerContextoNudo(telefono);
    const session = getSession(rubroResuelto, empId, telefono);

    const menuNudo = () =>
      `¡Hola! 👋 Bienvenido a *${contexto.nombreTienda}*.\n\n` +
      `¿En qué te podemos ayudar?\n` +
      `1. Consultar productos, variantes y stock\n` +
      `2. Consultar mis pedidos recientes\n` +
      `3. Hablar con la tienda`;

    if (!texto || ["hola", "menu", "menú", "inicio", "0"].includes(lower)) {
      session.step = "MENU";
      return {
        ok: true,
        rubro: "nudo",
        step: session.step,
        reply: menuNudo(),
      };
    }

    if (session.step === "BUSCANDO_PRODUCTO_NUDO") {
      session.step = "MENU";
      const productos = await buscarProductosNudo(texto);

      if (!productos.length) {
        return {
          ok: true,
          rubro: "nudo",
          step: session.step,
          reply:
            `No encontré productos para *"${texto}"* en *${contexto.nombreTienda}*.\n\n` +
            menuNudo(),
        };
      }

      const lineas = productos.map((p) => {
        const variantesTxt = p.variants.length
          ? p.variants
              .map(
                (v) =>
                  `${v.size}: ${v.stock > 0 ? `${v.stock} disp.` : "sin stock"}`,
              )
              .join(" | ")
          : `(${p.unitType})`;
        return `• *${p.name}* — $${p.price.toLocaleString("es-AR")} — ${variantesTxt}`;
      });

      return {
        ok: true,
        rubro: "nudo",
        step: session.step,
        reply:
          `🧶 *Catálogo ${contexto.nombreTienda}:*\n` +
          `${lineas.join("\n")}\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "1" ||
      lower.includes("producto") ||
      lower.includes("stock") ||
      lower.includes("lana") ||
      lower.includes("hilo")
    ) {
      session.step = "BUSCANDO_PRODUCTO_NUDO";
      return {
        ok: true,
        rubro: "nudo",
        step: session.step,
        reply: `🔎 ¿Qué producto, variante o rubro querés consultar en *${contexto.nombreTienda}*? (Escribí *todos* para ver un listado rápido).`,
      };
    }

    if (lower === "2" || lower.includes("pedido")) {
      const pedidosTxt = contexto.pedidos.length
        ? contexto.pedidos
            .map(
              (ped) =>
                `• Pedido #${ped.id} — Estado: *${ped.estado}* — Total: $${Number(ped.total || 0).toLocaleString("es-AR")}`,
            )
            .join("\n")
        : "No encontré pedidos recientes asociados a este teléfono.";

      return {
        ok: true,
        rubro: "nudo",
        step: session.step,
        reply: `📦 *Pedidos — ${contexto.nombreTienda}*\n${pedidosTxt}\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (lower === "3" || lower.includes("hablar") || lower.includes("tienda")) {
      return ejecutarDerivacion({
        rubro: "nudo",
        empresaId: empId,
        phoneNumberId,
        telefono,
        adminPhone,
        motivo: "Consulta derivada a la tienda",
        nombreDestino: `*${contexto.nombreTienda}*`,
      });
    }

    return {
      ok: true,
      rubro: "nudo",
      step: session.step,
      reply: menuNudo(),
    };
  }

  // ---------------- AGRO ----------------
  if (rubroResuelto === "agro") {
    const contexto = await obtenerContextoAgro(empId);
    const session = getSession(rubroResuelto, empId, telefono);
    const nombreCampo = contexto.field.name;

    const menuAgro = () =>
      `¡Hola! 👋 *Agro Gestión — ${nombreCampo}*.\n\n` +
      `¿Qué querés consultar?\n` +
      `1. Stock de insumos del galpón\n` +
      `2. Lotes y campañas agrícolas\n` +
      `3. Estado y pesaje de un animal (RFID / caravana)\n` +
      `4. Resumen del establecimiento`;

    if (!texto || ["hola", "menu", "menú", "inicio", "0"].includes(lower)) {
      session.step = "MENU";
      return {
        ok: true,
        rubro: "agro",
        step: session.step,
        reply: menuAgro(),
      };
    }

    if (session.step === "ESPERANDO_CARAVANA_AGRO") {
      session.step = "MENU";
      const animal = await consultarAnimalPorCaravanaAgro(texto);

      if (!animal) {
        return {
          ok: true,
          rubro: "agro",
          step: session.step,
          reply:
            `No encontré un animal activo con caravana *"${texto}"*.\n\n` +
            menuAgro(),
        };
      }

      const pesoTxt =
        animal.last_weight !== null && animal.last_weight !== undefined
          ? `${Number(animal.last_weight).toLocaleString("es-AR")} kg`
          : "Sin pesajes aún";
      const gdpvTxt =
        animal.gdpv_real !== null && animal.gdpv_real !== undefined
          ? `${Number(animal.gdpv_real).toLocaleString("es-AR")} g/día`
          : "N/D";
      const diasTxt =
        animal.days_to_target_real !== null &&
        animal.days_to_target_real !== undefined
          ? `${Number(animal.days_to_target_real).toFixed(0)} días`
          : "N/D";

      return {
        ok: true,
        rubro: "agro",
        step: session.step,
        reply:
          `🐄 *${animal.category_name}* — RFID: *${animal.rfid_tag}*` +
          (animal.visual_tag ? ` (Visual: *${animal.visual_tag}*)` : "") +
          `\n• Último peso: *${pesoTxt}* (Meta: ${Number(animal.target_sale_weight || 0)} kg)` +
          `\n• GDPV real: *${gdpvTxt}* | Días est. a meta: *${diasTxt}*\n\n` +
          `Escribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "1" ||
      lower.includes("stock") ||
      lower.includes("insumo") ||
      lower.includes("galpon") ||
      lower.includes("galpón")
    ) {
      const items = await consultarStockInsumosAgro(empId);
      if (!items.length) {
        return {
          ok: true,
          rubro: "agro",
          step: session.step,
          reply: `No hay insumos cargados para *${nombreCampo}*.\n\nEscribí *0* o *menú* para volver atrás.`,
        };
      }

      const lineas = items.slice(0, 10).map((it) => {
        const cant = Number(it.current_quantity || 0);
        const min = Number(it.min_quantity_alert || 0);
        const alerta = min > 0 && cant <= min ? " ⚠️ STOCK BAJO" : "";
        return `• *${it.name}* (${it.category}): *${cant.toLocaleString("es-AR")} ${it.unit_of_measure}*${alerta}`;
      });

      return {
        ok: true,
        rubro: "agro",
        step: session.step,
        reply: `📦 *Galpón de Insumos — ${nombreCampo}:*\n${lineas.join("\n")}\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "2" ||
      lower.includes("lote") ||
      lower.includes("campana") ||
      lower.includes("campaña") ||
      lower.includes("agricultura")
    ) {
      const lotes = await consultarLotesYCampanasAgro(empId);
      if (!lotes.length) {
        return {
          ok: true,
          rubro: "agro",
          step: session.step,
          reply: `No hay lotes agrícolas registrados para *${nombreCampo}*.\n\nEscribí *0* o *menú* para volver atrás.`,
        };
      }

      const lineas = lotes.slice(0, 8).map((l) => {
        const cultTxt = l.crop_type
          ? `${l.crop_type} (${l.season_year || ""} · ${l.status || ""})`
          : "Sin campaña activa";
        const rindeTxt = l.target_yield_tn_ha
          ? ` | Meta: ${Number(l.target_yield_tn_ha)} tn/ha`
          : "";
        return `• *${l.plot_name}* (${Number(l.surface_ha || 0)} ha) — ${cultTxt}${rindeTxt}`;
      });

      return {
        ok: true,
        rubro: "agro",
        step: session.step,
        reply: `🌾 *Lotes y Campañas — ${nombreCampo}:*\n${lineas.join("\n")}\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "3" ||
      lower.includes("animal") ||
      lower.includes("caravana") ||
      lower.includes("rfid") ||
      lower.includes("peso")
    ) {
      session.step = "ESPERANDO_CARAVANA_AGRO";
      return {
        ok: true,
        rubro: "agro",
        step: session.step,
        reply: `🏷️ Escribime el *número de caravana RFID* (15 dígitos) o *caravana visual* del animal.`,
      };
    }

    if (lower === "4" || lower.includes("campo") || lower.includes("resumen")) {
      return {
        ok: true,
        rubro: "agro",
        step: session.step,
        reply:
          `🏡 *${nombreCampo}*\n` +
          `• Superficie total: ${Number(contexto.field.surface_ha || 0).toLocaleString("es-AR")} ha\n` +
          (contexto.field.location
            ? `• Ubicación: ${contexto.field.location}\n`
            : "") +
          `\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    return {
      ok: true,
      rubro: "agro",
      step: session.step,
      reply: menuAgro(),
    };
  }

  // ---------------- MAYORISTA ----------------
  if (rubroResuelto !== "mayorista") {
    return {
      ok: true,
      rubro: "general",
      step: "SELECTOR_RUBRO",
      reply: menuGeneralSelector(),
    };
  }

  const contexto = await obtenerContextoMayorista(empId, telefono);
  if (!contexto.valida) {
    return { ok: false, reply: contexto.motivo };
  }

  const session = getSession(rubroResuelto, empId, telefono);

  if (!texto || ["hola", "menu", "menú", "inicio", "0"].includes(lower)) {
    session.step = "MENU";
    session.borrador = null;
    return {
      ok: true,
      rubro: "mayorista",
      identificado: Boolean(contexto.cliente),
      listaPrecios: contexto.listaPrecios,
      step: session.step,
      reply: construirMenuInicial(contexto),
    };
  }

  if (!contexto.cliente) {
    if (
      lower === "1" ||
      lower.includes("producto") ||
      lower.includes("precio") ||
      lower.includes("catalogo") ||
      lower.includes("catálogo")
    ) {
      const catalogo = await listarCatalogoCorto(empId, "MINORISTA");
      return {
        ok: true,
        rubro: "mayorista",
        identificado: false,
        listaPrecios: "MINORISTA",
        step: session.step,
        reply: `${catalogo}\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "2" ||
      lower.includes("horario") ||
      lower.includes("direccion") ||
      lower.includes("dirección") ||
      lower.includes("pago")
    ) {
      return {
        ok: true,
        rubro: "mayorista",
        identificado: false,
        listaPrecios: "MINORISTA",
        step: session.step,
        reply:
          `ℹ️ *Información general — ${contexto.distribuidora.nombre_fantasia}*\n` +
          `Consultá horarios, días de reparto y medios de pago vigentes con la distribuidora.\n\nEscribí *0* o *menú* para volver atrás.`,
      };
    }

    if (
      lower === "3" ||
      lower.includes("mayorista") ||
      lower.includes("venta") ||
      lower.includes("alta")
    ) {
      return ejecutarDerivacion({
        rubro: "mayorista",
        empresaId: empId,
        phoneNumberId,
        telefono,
        adminPhone,
        motivo: "Solicitud de alta mayorista / contacto ventas",
        nombreDestino: `ventas de *${contexto.distribuidora.nombre_fantasia}*`,
      });
    }

    return {
      ok: true,
      rubro: "mayorista",
      identificado: false,
      listaPrecios: "MINORISTA",
      step: session.step,
      reply: construirMenuInicial(contexto),
    };
  }

  if (session.step === "CONFIRMAR_PEDIDO" && session.borrador) {
    if (["confirmar", "confirmo", "si", "sí", "dale"].includes(lower)) {
      const itemsListos = session.borrador.items.filter(
        (i) => i.estado === "OK",
      );
      if (!itemsListos.length) {
        session.step = "ARMANDO_PEDIDO";
        return {
          ok: true,
          rubro: "mayorista",
          identificado: true,
          listaPrecios: contexto.listaPrecios,
          step: session.step,
          reply:
            "No tenés ítems disponibles para confirmar todavía. Escribime qué productos y cantidades querés pedir.",
        };
      }

      const resumenItems = itemsListos
        .map(
          (i) =>
            `• ${i.cantidad} x *${i.nombre}* ($${i.subtotal.toLocaleString("es-AR")})`,
        )
        .join("\n");

      // Referencia fija del borrador: si se confirma dos veces (reintento), no se duplica
      session.borrador.referencia ??= `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      const resultado = await registrarPedidoMayorista({
        distribuidoraId: empId,
        items: itemsListos,
        telefono,
        referencia: session.borrador.referencia,
      });

      if (!resultado.ok) {
        session.step = "ARMANDO_PEDIDO";
        return {
          ok: true,
          rubro: "mayorista",
          identificado: true,
          listaPrecios: contexto.listaPrecios,
          step: session.step,
          reply:
            `⚠️ No pude registrar el pedido todavía: ${resultado.motivo}\n\n` +
            `Escribime cómo querés ajustar el pedido.`,
        };
      }

      session.step = "MENU";
      session.borrador = null;

      // El sistema aplica las promociones al guardar: si el total bajó, se avisa el ahorro
      const totalLista = (resultado.items || []).reduce((acc, i) => acc + Number(i.subtotal || 0), 0);
      const ahorro = Math.round((totalLista - Number(resultado.total || 0)) * 100) / 100;
      const avisoPromo = ahorro >= 0.01 ? `\n🏷️ Ahorro por promociones: *$${ahorro.toLocaleString("es-AR")}*` : "";

      const avisoCredito = resultado.superaCredito
        ? "\n⏳ *Nota:* Superó el límite de crédito disponible, quedó en estado *PENDIENTE_APROBACION*."
        : "";

      return {
        ok: true,
        rubro: "mayorista",
        identificado: true,
        listaPrecios: contexto.listaPrecios,
        step: session.step,
        pedido: resultado,
        reply:
          `✅ *¡Pedido registrado con éxito!* (${resultado.numeroPedido})\n` +
          `• Estado: *${resultado.estado}*\n` +
          `${resumenItems}\n` +
          `Total: *$${resultado.total.toLocaleString("es-AR")}*${avisoPromo}${avisoCredito}\n\n` +
          `Escribí *hola* o *0* para volver al menú principal.`,
      };
    }

    if (["cancelar", "cancelo", "no", "anular"].includes(lower)) {
      session.step = "MENU";
      session.borrador = null;
      return {
        ok: true,
        rubro: "mayorista",
        identificado: true,
        listaPrecios: contexto.listaPrecios,
        step: session.step,
        reply:
          `❌ Borrador descartado. No se modificó el stock ni se generó ningún pedido.\n\n` +
          construirMenuInicial(contexto),
      };
    }

    const editado = await intentarEditarBorrador(
      texto,
      session,
      empId,
      contexto.listaPrecios,
    );
    if (editado) {
      return {
        ok: true,
        rubro: "mayorista",
        identificado: true,
        listaPrecios: contexto.listaPrecios,
        step: session.step,
        reply: formatearBorrador(
          contexto.cliente,
          contexto.listaPrecios,
          session.borrador,
        ),
      };
    }

    session.step = "ARMANDO_PEDIDO";
  }

  if (session.step === "ARMANDO_PEDIDO") {
    const productos = await obtenerProductosDistribuidora(
      empId,
      contexto.listaPrecios,
    );
    const interpretacion = await interpretarPedidoConIA(texto, productos);
    const prodById = new Map(productos.map((p) => [Number(p.id), p]));

    const items = interpretacion.lineas.map(
      ({ producto_id, cantidad, consulta }) => {
        const prod =
          (producto_id && prodById.get(Number(producto_id))) ||
          buscarMejorProductoLocal(consulta, productos);

        if (!prod) {
          return {
            estado: "NO_ENCONTRADO",
            consulta: consulta || "ítem",
            cantidad,
            subtotal: 0,
          };
        }

        const stockDisp = Number(prod.stock_actual || 0);
        const precioUnitario = Number(prod.precio || 0);

        if (stockDisp <= 0) {
          return {
            estado: "SIN_STOCK",
            productoId: prod.id,
            nombre: prod.nombre,
            unidadVenta: prod.unidad_venta,
            cantidad,
            stockDisponible: stockDisp,
            precioUnitario,
            subtotal: 0,
          };
        }

        if (cantidad > stockDisp) {
          return {
            estado: "STOCK_PARCIAL",
            productoId: prod.id,
            nombre: prod.nombre,
            unidadVenta: prod.unidad_venta,
            cantidad,
            stockDisponible: stockDisp,
            precioUnitario,
            subtotal: 0,
          };
        }

        return {
          estado: "OK",
          productoId: prod.id,
          nombre: prod.nombre,
          unidadVenta: prod.unidad_venta,
          cantidad,
          stockDisponible: stockDisp,
          precioUnitario,
          subtotal: cantidad * precioUnitario,
        };
      },
    );

    for (const desc of interpretacion.noIdentificados || []) {
      items.push({
        estado: "NO_ENCONTRADO",
        consulta: desc,
        cantidad: 1,
        subtotal: 0,
      });
    }

    session.borrador = { items };
    session.step = "CONFIRMAR_PEDIDO";

    return {
      ok: true,
      rubro: "mayorista",
      identificado: true,
      listaPrecios: contexto.listaPrecios,
      step: session.step,
      reply: formatearBorrador(
        contexto.cliente,
        contexto.listaPrecios,
        session.borrador,
      ),
    };
  }

  if (lower === "1" || lower.includes("pedido")) {
    session.step = "ARMANDO_PEDIDO";
    return {
      ok: true,
      rubro: "mayorista",
      identificado: true,
      listaPrecios: contexto.listaPrecios,
      step: session.step,
      reply:
        `🛒 *Armar pedido (${contexto.listaPrecios})*\n` +
        `Escribime qué productos y cantidades querés pedir (ej: *"3 packs de agua mineral 2L y 2 bultos de yerba"*).`,
    };
  }

  if (
    lower === "2" ||
    lower.includes("catalogo") ||
    lower.includes("catálogo") ||
    lower.includes("stock") ||
    lower.includes("precio")
  ) {
    const catalogo = await listarCatalogoCorto(empId, contexto.listaPrecios);
    return {
      ok: true,
      rubro: "mayorista",
      identificado: true,
      listaPrecios: contexto.listaPrecios,
      step: session.step,
      reply: `${catalogo}\n\nEscribí *0* o *menú* para volver atrás.`,
    };
  }

  if (lower === "3" || lower.includes("saldo") || lower.includes("cuenta")) {
    const disponible = Math.max(
      0,
      contexto.cliente.limiteCredito - contexto.cliente.saldoActual,
    );
    return {
      ok: true,
      rubro: "mayorista",
      identificado: true,
      listaPrecios: contexto.listaPrecios,
      step: session.step,
      reply:
        `💳 *Cuenta corriente — ${contexto.cliente.nombreFantasia}*\n` +
        `• Saldo actual: $${contexto.cliente.saldoActual.toLocaleString("es-AR")}\n` +
        `• Límite de crédito: $${contexto.cliente.limiteCredito.toLocaleString("es-AR")}\n` +
        `• Disponible estimado: $${disponible.toLocaleString("es-AR")}\n\nEscribí *0* o *menú* para volver atrás.`,
    };
  }

  if (
    lower === "4" ||
    lower.includes("alguien") ||
    lower.includes("humano") ||
    lower.includes("operador")
  ) {
    return ejecutarDerivacion({
      rubro: "mayorista",
      empresaId: empId,
      phoneNumberId,
      telefono,
      adminPhone,
      motivo: "Consulta derivada a operador de la distribuidora",
      nombreDestino: `el equipo de *${contexto.distribuidora.nombre_fantasia}*`,
    });
  }

  return {
    ok: true,
    rubro: "mayorista",
    identificado: true,
    listaPrecios: contexto.listaPrecios,
    step: session.step,
    reply: construirMenuInicial(contexto),
  };
}
