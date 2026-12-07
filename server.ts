import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { createServer } from "http";
import { Server } from "socket.io";
import fs from "fs";
import "dotenv/config";
import { mountLuma } from "./server/luma";

const CLAIMS_FILE = path.join(process.cwd(), "claims.json");

function getClaims() {
  try {
    if (fs.existsSync(CLAIMS_FILE)) {
      return JSON.parse(fs.readFileSync(CLAIMS_FILE, "utf8"));
    }
  } catch (err) {
    console.error("Error reading claims file:", err);
  }
  return {};
}

function saveClaims(claims: any) {
  try {
    fs.writeFileSync(CLAIMS_FILE, JSON.stringify(claims, null, 2), "utf8");
  } catch (err) {
    console.error("Error writing claims file:", err);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const server = createServer(app);
  const io = new Server(server, {
    cors: { origin: "*" }
  });
  
  const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

  // Active sockets map
  const activeUsers = new Map();

  io.on("connection", (socket) => {
    // Send current users to newly connected client
    socket.emit("global_users_update", Array.from(activeUsers.values()));

    socket.on("register_user", (userData) => {
      // userData includes: address, xrpBalance, airBalance, platformMiners, oracleMiners, airNodes
      activeUsers.set(socket.id, {
        socketId: socket.id,
        ...userData,
        lastActive: Date.now()
      });
      io.emit("global_users_update", Array.from(activeUsers.values()));
    });

    socket.on("disconnect", () => {
      activeUsers.delete(socket.id);
      io.emit("global_users_update", Array.from(activeUsers.values()));
    });
  });

  // API Routes
  mountLuma(app);
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/claims/:address", (req, res) => {
    const address = (req.query.network === "LUMA" ? "luma:" : "") + req.params.address.toLowerCase();
    const claims = getClaims();
    const userClaims = claims[address] || { freeMiner: false, airdrop: false };
    res.json(userClaims);
  });

  app.post("/api/claims/free-miner", (req, res) => {
    const { address, network } = req.body;
    if (!address) {
      return res.status(400).json({ error: "Address is required" });
    }
    const addr = (network === "LUMA" ? "luma:" : "") + address.toLowerCase();
    const claims = getClaims();
    if (!claims[addr]) {
      claims[addr] = { freeMiner: false, airdrop: false };
    }
    claims[addr].freeMiner = true;
    saveClaims(claims);
    res.json({ success: true, claims: claims[addr] });
  });

  app.post("/api/claims/airdrop", (req, res) => {
    const { address, network } = req.body;
    if (!address) {
      return res.status(400).json({ error: "Address is required" });
    }
    const addr = (network === "LUMA" ? "luma:" : "") + address.toLowerCase();
    const claims = getClaims();
    if (!claims[addr]) {
      claims[addr] = { freeMiner: false, airdrop: false };
    }
    claims[addr].airdrop = true;
    saveClaims(claims);
    res.json({ success: true, claims: claims[addr] });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
