import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import pool from "./src/config/db.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3010;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/api/health", (req, res) => {
  res.status(200).json({ ok: true, service: "mb-chatbot-motor" });
});

async function startServer() {
  try {
    const connection = await pool.getConnection();
    console.log("Conectado a MySQL correctamente.");
    connection.release();

    app.listen(PORT, () => {
      console.log(`Motor de chatbot escuchando en http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Error al conectar con MySQL:", error.message);
    process.exit(1);
  }
}

startServer();
