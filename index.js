const express = require("express");
const helmet = require("helmet");
const cors = require("cors");

const app = express();

app.use(helmet({
  contentSecurityPolicy: false
}));

app.use(cors());

app.use(express.json({
  limit: "64kb"
}));

const PORT = Number(process.env.PORT || 3000);

const PEER_TTL_MS = Number(
  process.env.PEER_TTL_MS || 1000 * 60 * 5
);

const MAX_PEERS = Number(
  process.env.MAX_PEERS || 1000
);

const peers = new Map();

function now() {
  return Date.now();
}

function cleanOldPeers() {
  const t = now();

  for (const [id, peer] of peers.entries()) {
    if (t - peer.lastSeen > PEER_TTL_MS) {
      peers.delete(id);
    }
  }
}

function safeId(id) {
  return String(id || "")
    .replace(/[^\w.-]/g, "")
    .slice(0, 120);
}

function safeName(name) {
  return String(name || "anon")
    .replace(/[^\w\s.-]/g, "")
    .slice(0, 32);
}

function safeHost(host, req) {
  if (!host || host === "AUTO") {
    return (
      req.headers["x-forwarded-for"]?.split(",")[0]
      || req.socket.remoteAddress
      || ""
    )
      .replace("::ffff:", "")
      .replace("::1", "127.0.0.1");
  }

  return String(host)
    .replace(/^https?:\/\//, "")
    .replace(/[^\w.:-]/g, "")
    .slice(0, 120);
}

function publicPeer(peer) {
  return {
    id: peer.id,
    name: peer.name,
    host: peer.host,
    port: peer.port,
    publicKey: peer.publicKey,
    lastSeen: peer.lastSeen
  };
}

function peerList(exclude = null) {
  cleanOldPeers();

  return [...peers.values()]
    .filter(p => p.id !== exclude)
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map(publicPeer);
}

app.get("/", (req, res) => {
  res.json({
    ok: true,
    service: "P2P Discovery Server",
    peers: peers.size,
    endpoints: [
      "/announce",
      "/peers",
      "/health"
    ]
  });
});

app.get("/health", (req, res) => {
  cleanOldPeers();

  res.json({
    ok: true,
    uptime: process.uptime(),
    peers: peers.size,
    maxPeers: MAX_PEERS,
    ttl: PEER_TTL_MS
  });
});

app.get("/peers", (req, res) => {
  res.json({
    ok: true,
    peers: peerList()
  });
});

app.post("/announce", (req, res) => {
  cleanOldPeers();

  if (
    peers.size >= MAX_PEERS &&
    !peers.has(req.body?.id)
  ) {
    return res.status(429).json({
      ok: false,
      error: "Server full"
    });
  }

  const id = safeId(req.body?.id);
  const name = safeName(req.body?.name);

  const host = safeHost(
    req.body?.host,
    req
  );

  const port = Number(req.body?.port || 0);

  const publicKey = String(
    req.body?.publicKey || ""
  ).slice(0, 4000);

  if (!id) {
    return res.status(400).json({
      ok: false,
      error: "Missing id"
    });
  }

  if (!host) {
    return res.status(400).json({
      ok: false,
      error: "Missing host"
    });
  }

  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    return res.status(400).json({
      ok: false,
      error: "Invalid port"
    });
  }

  if (!publicKey) {
    return res.status(400).json({
      ok: false,
      error: "Missing publicKey"
    });
  }

  peers.set(id, {
    id,
    name,
    host,
    port,
    publicKey,
    lastSeen: now(),
    ua: String(
      req.headers["user-agent"] || ""
    ).slice(0, 200)
  });

  res.json({
    ok: true,

    yourPeer: publicPeer(
      peers.get(id)
    ),

    peers: peerList(id),

    message:
      "Discovery complete. Server no longer needed for messaging."
  });
});

app.delete("/peer/:id", (req, res) => {
  const id = safeId(req.params.id);

  if (!peers.has(id)) {
    return res.status(404).json({
      ok: false,
      error: "Peer not found"
    });
  }

  peers.delete(id);

  res.json({
    ok: true,
    deleted: id
  });
});

app.use((req, res) => {
  res.status(404).json({
    ok: false,
    error: "Not found"
  });
});

setInterval(() => {
  cleanOldPeers();
}, 30000);

app.listen(PORT, "0.0.0.0", () => {
  console.log("");
  console.log("==================================");
  console.log(" P2P DISCOVERY SERVER ONLINE");
  console.log("==================================");
  console.log("PORT:", PORT);
  console.log("TTL:", PEER_TTL_MS);
  console.log("MAX PEERS:", MAX_PEERS);
  console.log("==================================");
  console.log("");
});