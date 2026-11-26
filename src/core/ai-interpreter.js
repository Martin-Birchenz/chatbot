import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";

const respuestaIASchema = z.object({
  items: z
    .array(
      z.object({
        producto_id: z.number().int().positive().nullable().optional(),
        cantidad: z.number().int().positive(),
        consulta: z.string().default(""),
      }),
    )
    .default([]),
  no_identificados: z.array(z.string()).default([]),
});

const NUMEROS_PALABRAS = {
  un: 1,
  una: 1,
  uno: 1,
  par: 2,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  docena: 12,
  quince: 15,
  veinte: 20,
};

function normalizarTexto(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parsearLineasLocal(texto) {
  const limpio = normalizarTexto(texto);
  if (!limpio) return [];

  const partes = limpio
    .split(/\s+(?:y|e)\s+|,|;|\n/g)
    .map((p) =>
      p
        .replace(
          /^(hola|buenas|che|mandame|pasame|necesito|quiero|poneme|agregame)\s+/g,
          "",
        )
        .trim(),
    )
    .filter(Boolean);

  return partes.map((parte) => {
    let cantidad = 1;
    let resto = parte;

    if (/^media docena\b/.test(resto)) {
      cantidad = 6;
      resto = resto.replace(/^media docena\s*(de)?\s*/, "");
    } else if (/^un par\b/.test(resto)) {
      cantidad = 2;
      resto = resto.replace(/^un par\s*(de)?\s*/, "");
    } else {
      const matchNum = resto.match(/^(\d+)\s+(.*)$/);
      if (matchNum) {
        cantidad = Math.max(1, Number(matchNum[1]));
        resto = matchNum[2];
      } else {
        const matchPalabra = resto.match(/^([a-z]+)\s+(.*)$/);
        if (matchPalabra && NUMEROS_PALABRAS[matchPalabra[1]]) {
          cantidad = NUMEROS_PALABRAS[matchPalabra[1]];
          resto = matchPalabra[2];
        }
      }
    }

    resto = resto
      .replace(
        /\b(de|del|la|el|los|las|packs?|bultos?|cajas?|cajones?|unidades?|u|lt|litros?|kg|kilos?)\b/g,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();

    return {
      producto_id: null,
      cantidad,
      consulta: resto || parte,
    };
  });
}

export function buscarMejorProductoLocal(consulta, productos) {
  const tokens = normalizarTexto(consulta)
    .split(" ")
    .filter((t) => t.length >= 2);
  if (!tokens.length) return null;

  let mejor = null;
  let mejorScore = 0;

  for (const prod of productos) {
    const nombreNorm = normalizarTexto(
      `${prod.nombre} ${prod.sku} ${prod.unidad_venta}`,
    );
    let score = 0;

    for (const token of tokens) {
      if (nombreNorm.includes(token)) {
        score += token.length >= 4 ? 3 : 1;
      }
    }

    if (score > mejorScore) {
      mejorScore = score;
      mejor = prod;
    }
  }

  return mejorScore >= 2 ? mejor : null;
}

function conTimeout(promise, ms = 15000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Timeout IA")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function interpretarPedidoConIA(texto, productos) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !String(texto || "").trim()) {
    return {
      fuente: "LOCAL",
      lineas: parsearLineasLocal(texto),
      noIdentificados: [],
    };
  }

  const modelo = process.env.GEMINI_MODEL || "gemini-3.8-flash";

  const catalogoCompacto = productos
    .slice(0, 200)
    .map(
      (p) =>
        `ID:${p.id} | SKU:${p.sku} | ${p.nombre} [${p.unidad_venta}] (stock:${p.stock_actual})`,
    )
    .join("\n");

  const systemInstruction = `Sos un intérprete de pedidos mayoristas para una distribuidora.
Mapeá el mensaje del usuario contra el CATÁLOGO disponible.
Reglas:
- Si identificás un producto claro del catálogo, devolvé su "producto_id" exacto y la "cantidad" entera positiva.
- Convertí cantidades coloquiales ("media docena" = 6, "un par" = 2, "dos bultos" = 2, "tres packs" = 3) a enteros positivos.
- Si algo no coincide claramente con el catálogo, ponelo en "no_identificados".
- Nunca inventes precios ni totales.

CATÁLOGO:
${catalogoCompacto}`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await conTimeout(
      ai.models.generateContent({
        model: modelo,
        contents: String(texto).trim(),
        config: {
          systemInstruction,
          temperature: 0,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    producto_id: { type: Type.INTEGER, nullable: true },
                    cantidad: { type: Type.INTEGER },
                    consulta: { type: Type.STRING },
                  },
                  required: ["cantidad", "consulta"],
                },
              },
              no_identificados: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ["items", "no_identificados"],
          },
        },
      }),
      15000,
    );

    const jsonCrudo = JSON.parse(String(response.text || "{}").trim());
    const validado = respuestaIASchema.parse(jsonCrudo);

    return {
      fuente: `GEMINI (${modelo})`,
      lineas: validado.items,
      noIdentificados: validado.no_identificados,
    };
  } catch (error) {
    console.warn(
      "[ai-interpreter] Fallback a parser local:",
      error?.message || error,
    );
    return {
      fuente: "LOCAL_FALLBACK",
      lineas: parsearLineasLocal(texto),
      noIdentificados: [],
    };
  }
}
