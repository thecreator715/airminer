import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { createServer } from "http";
import { Server } from "socket.io";
import fs from "fs";
import "dotenv/config";
import { verify, deriveAddress } from "ripple-keypairs";
import { mountLuma } from "./server/luma";

const CLAIMS_FILE = path.join(process.cwd(), "claims.json");

// A corrupt file must raise, never read as empty: the next save would erase every claim.
function getClaims(): Record<string, any> {
  if (!fs.existsSync(CLAIMS_FILE)) return {};
  return JSON.parse(fs.readFileSync(CLAIMS_FILE, "utf8"));
}

function saveClaims(claims: any) {
  fs.writeFileSync(CLAIMS_FILE + ".tmp", JSON.stringify(claims, null, 2), "utf8");
  fs.renameSync(CLAIMS_FILE + ".tmp", CLAIMS_FILE);
}

const ADDRESS = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/;
const claimKey = (network: unknown, address: string) => (network === "LUMA" ? "luma:" : "") + address.toLowerCase();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "4kb" }));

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

    socket.on("register_user", (u) => {
      if (!u || typeof u !== "object" || !ADDRESS.test(u.address)) return;
      const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
      activeUsers.set(socket.id, {
        socketId: socket.id,
        address: u.address,
        xrpBalance: String(num(u.xrpBalance)),
        airBalance: String(num(u.airBalance)),
        platformMiners: num(u.platformMiners),
        oracleMiners: num(u.oracleMiners),
        masterNodes: num(u.masterNodes),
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
    try {
      res.json({ freeMiner: false, airdrop: false, ...getClaims()[claimKey(req.query.network, req.params.address)] });
    } catch (e) {
      console.error("Claims unreadable:", e);
      res.status(500).json({ error: "Claims unavailable" });
    }
  });

  for (const [type, field] of [["free-miner", "freeMiner"], ["airdrop", "airdrop"]]) {
    app.post(`/api/claims/${type}`, (req, res) => {
      const { address, network, ts, publicKey, signature } = req.body || {};
      const net = network === "LUMA" ? "LUMA" : "XRPL";
      try {
        const message = Buffer.from(`airminer-claim|${type}|${net}|${address}|${ts}`).toString("hex");
        if (!ADDRESS.test(address) || Math.abs(Date.now() - ts) > 600000
          || deriveAddress(publicKey) !== address || !verify(message, signature, publicKey)) {
          return res.status(403).json({ error: "Signature does not match this wallet" });
        }
      } catch {
        return res.status(400).json({ error: "Invalid request" });
      }
      try {
        const claims = getClaims();
        const key = claimKey(net, address);
        claims[key] = { freeMiner: false, airdrop: false, ...claims[key], [field]: true };
        saveClaims(claims);
        res.json({ success: true, claims: claims[key] });
      } catch (e) {
        console.error("Claims not saved:", e);
        res.status(500).json({ error: "Claims unavailable" });
      }
    });
  }

  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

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
