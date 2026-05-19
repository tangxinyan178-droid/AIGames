import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import { parse } from "csv-parse/sync";

const PORT = 3000;
const SPREADSHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/1FM6pUWt414vao1ePQps_D5KeXOFeg5UcZJFU2y5ox1o/export?format=csv";

interface Player {
  id: string;
  socketId: string;
  x: number;
  y: number;
  score: number;
  isNpc: boolean;
  characterType: number; // 1 or 2
}

interface Platform {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Item {
  id: string;
  type: 'food_red' | 'food_yellow' | 'diamond_green' | 'bomb';
  x: number;
  y: number;
}

const PLATFORMS: Platform[] = [
  { x: 0, y: 550, width: 800, height: 50 }, // Floor
  { x: 100, y: 450, width: 250, height: 20 },
  { x: 450, y: 450, width: 250, height: 20 },
  { x: 275, y: 350, width: 250, height: 20 },
  { x: 100, y: 250, width: 250, height: 20 },
  { x: 450, y: 250, width: 250, height: 20 },
  { x: 275, y: 150, width: 250, height: 20 },
];

let players: Record<string, Player> = {};
let items: Item[] = [];
let gameStartTime: number | null = null;
const GAME_DURATION = 5 * 60 * 1000; // 5 minutes

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
    },
  });

  app.use(express.json());

  // Login validation endpoint
  app.post("/api/login", async (req, res) => {
    const { loginId, password } = req.body;
    try {
      const response = await axios.get(SPREADSHEET_CSV_URL);
      const records = parse(response.data, {
        columns: true,
        skip_empty_lines: true,
      });

      const user = records.find((r: any) => r.ID === loginId && r.PW === password);

      if (user) {
        res.json({ success: true, user: { id: loginId } });
      } else {
        res.status(401).json({ success: false, message: "Invalid ID or Password" });
      }
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ success: false, message: "Database connection error" });
    }
  });

  // Game Logic
  function spawnItem() {
    const types: Item['type'][] = ['food_red', 'food_yellow', 'diamond_green', 'bomb'];
    const type = types[Math.floor(Math.random() * types.length)];
    const plat = PLATFORMS[Math.floor(Math.random() * PLATFORMS.length)];
    
    const newItem: Item = {
      id: Math.random().toString(36).substr(2, 9),
      type,
      x: plat.x + Math.random() * (plat.width - 20),
      y: plat.y - 30, // Spawn above platforms
    };
    items.push(newItem);
    io.emit("item:spawned", newItem);
  }

  // Periodic item spawning
  setInterval(() => {
    if (gameStartTime && Date.now() - gameStartTime < GAME_DURATION) {
      if (items.length < 15) {
        spawnItem();
      }
    }
  }, 1500);

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    socket.on("player:join", (data: { id: string }) => {
      // Check if player already exists
      const existingPlayer = Object.values(players).find(p => p.id === data.id);
      
      const playerCount = Object.values(players).filter(p => !p.isNpc).length;
      const characterType = playerCount === 0 ? 1 : 2;

      const newPlayer: Player = {
        id: data.id,
        socketId: socket.id,
        x: characterType === 1 ? 100 : 700,
        y: 400,
        score: 0,
        isNpc: false,
        characterType,
      };

      players[socket.id] = newPlayer;

      const allPlayers = Object.values(players);
      const totalHumans = allPlayers.filter(p => !p.isNpc).length;

      if (totalHumans === 1) {
        // Remove old NPCs if any
        players = Object.fromEntries(Object.entries(players).filter(([_, p]) => !p.isNpc));
        
        const npcId = "npc_socket";
        players[npcId] = {
          id: "NPC_COM",
          socketId: npcId,
          x: characterType === 1 ? 700 : 100,
          y: 400,
          score: 0,
          isNpc: true,
          characterType: characterType === 1 ? 2 : 1,
        };
        gameStartTime = Date.now();
      } else if (totalHumans >= 2) {
        // If 2 humans, remove NPCs and RESET game
        players = Object.fromEntries(Object.entries(players).filter(([_, p]) => !p.isNpc));
        // Reset scores
        Object.values(players).forEach(p => p.score = 0);
        // Reset items
        items = [];
        // Reset time
        gameStartTime = Date.now();
      }

      io.emit("game:state", { 
        players, 
        items, 
        platforms: PLATFORMS,
        gameStartTime, 
        gameDuration: GAME_DURATION 
      });
    });

    socket.on("player:move", (data: { x: number, y: number, score?: number }) => {
      if (players[socket.id]) {
        players[socket.id].x = data.x;
        players[socket.id].y = data.y;
        if (data.score !== undefined) players[socket.id].score = data.score;
        socket.broadcast.emit("player:moved", { 
          socketId: socket.id, 
          x: data.x, 
          y: data.y, 
          score: players[socket.id].score 
        });
      }
    });

    socket.on("item:collect", (data: { itemId: string }) => {
      const itemIndex = items.findIndex(i => i.id === data.itemId);
      if (itemIndex > -1 && players[socket.id]) {
        const item = items[itemIndex];
        let points = 0;
        if (item.type === 'food_red') points = 10;
        else if (item.type === 'food_yellow') points = 20;
        else if (item.type === 'diamond_green') points = 50;
        else if (item.type === 'bomb') points = -50;

        players[socket.id].score += points;
        items.splice(itemIndex, 1);

        io.emit("item:collected", { 
          socketId: socket.id, 
          itemId: data.itemId, 
          newScore: players[socket.id].score,
          points
        });
      }
    });

    socket.on("npc:collect", (data: { itemId: string }) => {
      const hostId = Object.values(players).find(p => !p.isNpc)?.socketId;
      if (socket.id !== hostId) return;

      const npcSocketId = "npc_socket";
      const npc = players[npcSocketId];
      const itemIndex = items.findIndex(i => i.id === data.itemId);
      
      if (npc && itemIndex > -1) {
        const item = items[itemIndex];
        let points = 0;
        if (item.type === 'food_red') points = 10;
        else if (item.type === 'food_yellow') points = 20;
        else if (item.type === 'diamond_green') points = 50;
        else if (item.type === 'bomb') points = -50;

        npc.score += points;
        items.splice(itemIndex, 1);

        io.emit("item:collected", { 
          socketId: npcSocketId, 
          itemId: data.itemId, 
          newScore: npc.score,
          points
        });
      }
    });

    socket.on("npc:update", (data: { x: number, y: number, score: number }) => {
      // NPC logic is handled client-side by leading player for simplicity 
      // but synchronized here
      const npcRef = Object.values(players).find(p => p.isNpc);
      if (npcRef) {
        npcRef.x = data.x;
        npcRef.y = data.y;
        npcRef.score = data.score;
        socket.broadcast.emit("player:moved", { socketId: "npc_socket", x: data.x, y: data.y, score: data.score });
      }
    });

    socket.on("game:reset", () => {
      gameStartTime = Date.now();
      items = [];
      Object.values(players).forEach(p => p.score = 0);
      io.emit("game:state", { 
        players, 
        items, 
        platforms: PLATFORMS,
        gameStartTime, 
        gameDuration: GAME_DURATION 
      });
    });

    socket.on("disconnect", () => {
      console.log("User disconnected:", socket.id);
      delete players[socket.id];
      
      const humansLeft = Object.values(players).filter(p => !p.isNpc).length;
      if (humansLeft === 0) {
        players = {};
        items = [];
        gameStartTime = null;
      } else if (humansLeft === 1) {
        // Add NPC back if only 1 human left
        const human = Object.values(players).find(p => !p.isNpc);
        if (human) {
            const npcId = "npc_socket";
            players[npcId] = {
                id: "NPC_COM",
                socketId: npcId,
                x: human.x < 400 ? 700 : 100,
                y: 500,
                score: 0,
                isNpc: true,
                characterType: human.characterType === 1 ? 2 : 1,
            };
        }
      }
      
      io.emit("game:state", { 
        players, 
        items, 
        platforms: PLATFORMS,
        gameStartTime, 
        gameDuration: GAME_DURATION 
      });
    });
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

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
