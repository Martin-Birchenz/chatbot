import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import pool from "./src/config/db.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3010;

// Solo el panel de MB Software puede llamar al motor desde el navegador.
// (Las llamadas servidor a servidor, como mb-hub-backend o Meta, no usan CORS.)
const allowedOrigins = (
  process.env.CORS_ORIGINS ||
  "https://www.mbsoftware.com.ar,https://mbsoftware.com.ar,http://localhost:5173"
)
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
  }),
);

// Guardamos el cuerpo crudo: hace falta para verificar la firma de Meta.
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: true }));

import simulatorRoutes from "./src/channels/simulator/simulator.routes.js";
import whatsappRoutes from "./src/channels/whatsapp/whatsapp.routes.js";
import tenantsRoutes from "./src/routes/tenants.routes.js";
import mensajesRoutes from "./src/routes/mensajes.routes.js";
import templatesRoutes from "./src/routes/templates.routes.js";

app.get("/api/health", (req, res) => {
  res.status(200).json({ ok: true, service: "mb-chatbot-motor" });
});

app.use("/api/tenants", tenantsRoutes);
app.use("/api/mensajes", mensajesRoutes);
app.use("/api/templates", templatesRoutes);
app.use("/api/simulator", simulatorRoutes);
app.use("/api/webhooks/whatsapp", whatsappRoutes);

async function startServer() {
  try {
    const connection = await pool.getConnection();
    console.log("Conectado a MySQL correctamente.");
    connection.release();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Motor de chatbot escuchando en puerto ${PORT}`);
    });
  } catch (error) {
    console.error("Error al conectar con MySQL:", error.message);
    process.exit(1);
  }
}

startServer();
