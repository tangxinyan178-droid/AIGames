import React, { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import { Button } from "@/components/ui/button";
import { Home, Trophy, Bomb, Apple, Pizza, Candy } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface Player {
  id: string;
  socketId: string;
  x: number;
  y: number;
  score: number;
  isNpc: boolean;
  characterType: number;
}

interface Item {
  id: string;
  type: 'food_red' | 'food_yellow' | 'diamond_green' | 'bomb';
  x: number;
  y: number;
}

interface Platform {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface GameProps {
  user: { id: string };
  onBack: () => void;
}

const CANVAS_WIDTH = 800;
const CANVAS_HEIGHT = 600;
const GRAVITY = 0.5;
const JUMP_FORCE = -12;
const SPEED = 5;

// Asset paths
const BACKGROUND_IMG = "/src/assets/images/snow_platform_bg_v2_1779190118376.png";
const PLAYER1_IMG = "/src/assets/images/p1_blue_robot_1779190078794.png";
const PLAYER2_IMG = "/src/assets/images/p2_yellow_alien_v2_1779190096319.png";

const isImageOk = (img: any): img is (HTMLImageElement | HTMLCanvasElement) => {
  if (!img) return false;
  if (img instanceof HTMLCanvasElement) return true;
  return img.complete && img.naturalWidth > 0;
};

const removeWhite = (img: HTMLImageElement): HTMLCanvasElement | null => {
  if (!img.complete || img.naturalWidth === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    // If pixel is white or near-white, make it transparent
    if (data[i] > 240 && data[i+1] > 240 && data[i+2] > 240) {
      data[i + 3] = 0;
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
};

export default function Game({ user, onBack }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const socketRef = useRef<Socket | null>(null);
  const [players, setPlayers] = useState<Record<string, Player>>({});
  const [items, setItems] = useState<Item[]>([]);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [gameTimeInfo, setGameTimeInfo] = useState({ start: 0, duration: 300000 });
  const [timeLeft, setTimeLeft] = useState(300); // 5 mins
  const [gameState, setGameState] = useState<"connecting" | "playing" | "ended">("connecting");
  const [lastPoints, setLastPoints] = useState<{ socketId: string, points: number, id: string } | null>(null);

  const requestRef = useRef<number>(0);
  const playerPos = useRef({ x: 0, y: 0, vy: 0, onGround: false });
  const npcPos = useRef({ x: 0, y: 0, vy: 0, onGround: false, targetX: 0, jumpTimer: 0 });
  const keys = useRef<Record<string, boolean>>({});
  const particles = useRef<Particle[]>([]);
  const assets = useRef<{ background?: HTMLImageElement, p1?: any, p2?: any }>({});

  const audioCtx = useRef<AudioContext | null>(null);
  const explosionRings = useRef<{ x: number, y: number, life: number, r: number }[]>([]);

  useEffect(() => {
    // Load assets
    const bg = new Image(); 
    bg.onload = () => { assets.current.background = bg; };
    bg.src = BACKGROUND_IMG;

    const p1 = new Image(); 
    p1.onload = () => { assets.current.p1 = removeWhite(p1); };
    p1.src = PLAYER1_IMG;

    const p2 = new Image(); 
    p2.onload = () => { assets.current.p2 = removeWhite(p2); };
    p2.src = PLAYER2_IMG;

    const initAudio = () => {
      if (audioCtx.current) return;
      audioCtx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      
      const playBgm = () => {
        if (!audioCtx.current) return;
        const notes = [261.63, 293.66, 329.63, 349.23, 392.00, 440.00, 493.88];
        const pattern = [0, 2, 4, 0, 2, 4, 5, 4];
        let step = 0;
        
        const nextNote = () => {
          if (!audioCtx.current || audioCtx.current.state === "closed") return;
          const osc = audioCtx.current.createOscillator();
          const gain = audioCtx.current.createGain();
          osc.connect(gain);
          gain.connect(audioCtx.current.destination);
          osc.type = "triangle";
          osc.frequency.setValueAtTime(notes[pattern[step % pattern.length]], audioCtx.current.currentTime);
          gain.gain.setValueAtTime(0.04, audioCtx.current.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.current.currentTime + 0.2);
          osc.start();
          osc.stop(audioCtx.current.currentTime + 0.2);
          step++;
          setTimeout(nextNote, 250);
        };
        nextNote();
      };
      playBgm();
    };

    const playSfx = (type: 'ding' | 'boom') => {
      if (!audioCtx.current) initAudio();
      if (!audioCtx.current) return;
      const osc = audioCtx.current.createOscillator();
      const gain = audioCtx.current.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.current.destination);
      if (type === 'ding') {
        osc.type = "square";
        osc.frequency.setValueAtTime(880, audioCtx.current.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1760, audioCtx.current.currentTime + 0.1);
        gain.gain.setValueAtTime(0.1, audioCtx.current.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.current.currentTime + 0.2);
        osc.start();
        osc.stop(audioCtx.current.currentTime + 0.2);
      } else {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(100, audioCtx.current.currentTime);
        osc.frequency.linearRampToValueAtTime(10, audioCtx.current.currentTime + 0.5);
        gain.gain.setValueAtTime(0.2, audioCtx.current.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.current.currentTime + 0.5);
        osc.start();
        osc.stop(audioCtx.current.currentTime + 0.5);
      }
    };

    // Start audio on first interaction
    const startListener = () => {
        initAudio();
        window.removeEventListener('keydown', startListener);
        window.removeEventListener('mousedown', startListener);
    };
    window.addEventListener('keydown', startListener);
    window.addEventListener('mousedown', startListener);

    // Socket Setup
    socketRef.current = io();
    socketRef.current.emit("player:join", { id: user.id });

    socketRef.current.on("game:state", (data) => {
      setPlayers(data.players);
      setItems(data.items);
      setPlatforms(data.platforms);
      setGameTimeInfo({ start: data.gameStartTime, duration: data.gameDuration });
      setGameState("playing");
      
      const me = data.players[socketRef.current?.id || ""];
      if (me) {
        playerPos.current.x = me.x;
        playerPos.current.y = me.y;
      }
    });

    socketRef.current.on("player:moved", (data) => {
      setPlayers(prev => {
        const existing = prev[data.socketId];
        if (!existing) return prev; // Wait for game:state to define full object
        return {
          ...prev,
          [data.socketId]: { 
            ...existing, 
            x: data.x, 
            y: data.y,
            score: data.score !== undefined ? data.score : (existing.score || 0)
          }
        };
      });
    });

    socketRef.current.on("item:spawned", (item) => {
      setItems(prev => [...prev, item]);
    });

    socketRef.current.on("item:collected", (data) => {
      setItems(prev => prev.filter(i => i.id !== data.itemId));
      setPlayers(prev => ({
        ...prev,
        [data.socketId]: { ...prev[data.socketId], score: data.newScore }
      }));
      setLastPoints({ socketId: data.socketId, points: data.points, id: Math.random().toString() });
      
      if (data.points > 0) {
        playSfx('ding');
      } else {
        playSfx('boom');
        // Find item position for explosion
        const it = items.find(i => i.id === data.itemId);
        const col = players[data.socketId];
        const exX = it?.x || col?.x || 400;
        const exY = it?.y || col?.y || 300;
        explosionRings.current.push({ x: exX, y: exY, life: 20, r: 10 });
      }

      // Add particles
      const collector = players[data.socketId];
      if (collector) {
        for (let i = 0; i < 20; i++) {
          particles.current.push({
            x: collector.x + 30,
            y: collector.y + 30,
            vx: (Math.random() - 0.5) * 15,
            vy: (Math.random() - 0.5) * 15,
            life: 40,
            color: data.points > 0 ? "#4ade80" : "#ef4444"
          });
        }
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => keys.current[e.code] = true;
    const handleKeyUp = (e: KeyboardEvent) => keys.current[e.code] = false;
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      socketRef.current?.disconnect();
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      cancelAnimationFrame(requestRef.current);
      if (audioCtx.current) {
        audioCtx.current.close();
      }
    };
  }, [user.id]);

  const playersList = Object.values(players) as Player[];

  // Game Loop
  const animate = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Physics
    let moved = false;
    if (keys.current["ArrowLeft"] || keys.current["KeyA"]) {
      playerPos.current.x -= SPEED;
      moved = true;
    }
    if (keys.current["ArrowRight"] || keys.current["KeyD"]) {
      playerPos.current.x += SPEED;
      moved = true;
    }
    if ((keys.current["ArrowUp"] || keys.current["Space"] || keys.current["KeyW"]) && playerPos.current.onGround) {
      playerPos.current.vy = JUMP_FORCE;
      playerPos.current.onGround = false;
      moved = true;
    }

    playerPos.current.vy += GRAVITY;
    playerPos.current.y += playerPos.current.vy;

    // Platform Collision logic
    playerPos.current.onGround = false;
    if (platforms && Array.isArray(platforms)) {
      for (const plat of platforms) {
          // Player bottom hitting platform top
          if (
              playerPos.current.vy >= 0 &&
              playerPos.current.y + 60 >= plat.y &&
              playerPos.current.y + 60 <= plat.y + plat.height + playerPos.current.vy &&
              playerPos.current.x + 40 >= plat.x &&
              playerPos.current.x + 10 <= plat.x + plat.width
          ) {
              playerPos.current.y = plat.y - 60;
              playerPos.current.vy = 0;
              playerPos.current.onGround = true;
              break;
          }
      }
    }

    // Wrap X
    if (playerPos.current.x < -30) playerPos.current.x = CANVAS_WIDTH;
    if (playerPos.current.x > CANVAS_WIDTH) playerPos.current.x = -30;

    if (moved || !playerPos.current.onGround) {
      socketRef.current?.emit("player:move", { x: playerPos.current.x, y: playerPos.current.y });
      setPlayers(prev => ({
        ...prev,
        [socketRef.current?.id || ""]: { ...prev[socketRef.current?.id || ""], x: playerPos.current.x, y: playerPos.current.y }
      }));
    }

    // NPC AI Logic (Only if I am the "host" of the NPC)
    const npc = playersList.find(p => p.isNpc);
    // Use a stable host selection: the non-NPC player with the first socketId alphabetically
    const humans = playersList
      .filter(p => !p.isNpc && p.socketId)
      .sort((a, b) => (a.socketId || "").localeCompare(b.socketId || ""));
    const isHost = socketRef.current?.id === humans[0]?.socketId;
    
    if (npc && isHost) {
      const npcRef = npcPos.current;
      // Initialize NPC position if needed (use a dedicated initialized flag)
      if (npcRef.targetX === 0 && (npcRef.x === 0 && npcRef.y === 0)) {
        npcRef.x = npc.x;
        npcRef.y = npc.y;
        npcRef.targetX = 1; // Mark as initialized
      }

      const NPC_SPEED = 2.8;
      if (items.length > 0) {
        // Target closest item
        let closestItem = items[0];
        let minDist = Infinity;
        items.forEach(item => {
          const d = Math.sqrt(Math.pow(item.x - npcRef.x, 2) + Math.pow(item.y - npcRef.y, 2));
          if (d < minDist) {
            minDist = d;
            closestItem = item;
          }
        });

        const dx = closestItem.x - npcRef.x;
        if (Math.abs(dx) > 5) {
          npcRef.x += dx > 0 ? NPC_SPEED : -NPC_SPEED;
        }

        // Jump if target is higher or if horizontal progress is stalled (stuck at a wall)
        const dy = npcRef.y - closestItem.y;
        // Simple stuck detection: if we are trying to move towards something but onGround and not reaching it
        const isStuck = Math.abs(dx) > 10 && npcRef.onGround && Math.random() < 0.02;

        if (npcRef.onGround && (dy > 30 || isStuck)) {
          // More frequent jumps when specifically needing to climb
          if (Math.random() < 0.08) { 
            npcRef.vy = JUMP_FORCE;
            npcRef.onGround = false;
          }
        }
      } else {
        // Idle movement if no items: wander between platforms
        npcRef.x += Math.sin(Date.now() / 2000) * 1.5;
        if (npcRef.onGround && Math.random() < 0.01) {
            npcRef.vy = JUMP_FORCE;
            npcRef.onGround = false;
        }
      }

      npcRef.vy += GRAVITY;
      npcRef.y += npcRef.vy;

      // NPC Platform Collision
      npcRef.onGround = false;
      if (platforms && Array.isArray(platforms)) {
        for (const plat of platforms) {
          if (
            npcRef.vy >= 0 &&
            npcRef.y + 60 >= plat.y &&
            npcRef.y + 60 <= plat.y + plat.height + npcRef.vy &&
            npcRef.x + 40 >= plat.x &&
            npcRef.x + 10 <= plat.x + plat.width
          ) {
            npcRef.y = plat.y - 60;
            npcRef.vy = 0;
            npcRef.onGround = true;
            break;
          }
        }
      }

      // NPC Wrap and Bounds
      if (npcRef.x < -30) npcRef.x = CANVAS_WIDTH;
      if (npcRef.x > CANVAS_WIDTH) npcRef.x = -30;
      if (npcRef.y > CANVAS_HEIGHT + 100) { npcRef.y = 0; npcRef.vy = 0; } // Rescue if falls deep

      npc.x = npcRef.x;
      npc.y = npcRef.y;
      socketRef.current?.emit("npc:update", { x: npc.x, y: npc.y, score: npc.score });

      // NPC Item Collection (Host side only)
      items.forEach(item => {
        const ndx = (npcRef.x + 30) - item.x;
        const ndy = (npcRef.y + 30) - item.y;
        const ndist = Math.sqrt(ndx * ndx + ndy * ndy);
        if (ndist < 45) {
          socketRef.current?.emit("npc:collect", { itemId: item.id });
        }
      });
    }

    // Collision Detection (Circle based)
    items.forEach(item => {
      const dx = playerPos.current.x + 25 - item.x;
      const dy = playerPos.current.y + 25 - item.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 40) {
        socketRef.current?.emit("item:collect", { itemId: item.id });
      }
    });

    // Rendering
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    
    // Draw Background
    if (isImageOk(assets.current.background)) {
        ctx.globalAlpha = 0.4;
        ctx.drawImage(assets.current.background, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        ctx.globalAlpha = 1.0;
    } else {
        ctx.fillStyle = "#050508";
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }

    // Draw Platforms (Gradients)
    if (platforms && Array.isArray(platforms)) {
      platforms.forEach(plat => {
          const platGradient = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + plat.height);
          platGradient.addColorStop(0, "#312e81");
          platGradient.addColorStop(1, "#1e1b4b");
          ctx.fillStyle = platGradient;
          ctx.fillRect(plat.x, plat.y, plat.width, plat.height);
          
          ctx.strokeStyle = "#4338ca";
          ctx.lineWidth = 2;
          ctx.strokeRect(plat.x, plat.y, plat.width, plat.height);
          
          // Shiny edge
          ctx.strokeStyle = "rgba(255,255,255,0.1)";
          ctx.beginPath();
          ctx.moveTo(plat.x, plat.y);
          ctx.lineTo(plat.x + plat.width, plat.y);
          ctx.stroke();
      });
    }

    // Draw Items
    items.forEach(item => {
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.shadowBlur = 15;
      if (item.type === 'bomb') {
        ctx.shadowColor = "#ef4444";
        ctx.fillStyle = "#111";
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#ef4444"; ctx.fillRect(-2, -20, 4, 10);
      } else {
        const colors = { food_red: "#ef4444", food_yellow: "#eab308", diamond_green: "#22c55e" };
        const color = colors[item.type as keyof typeof colors] || "#ffffff";
        ctx.shadowColor = color;
        ctx.fillStyle = color;
        if (item.type === 'diamond_green') {
            ctx.beginPath();
            ctx.moveTo(0, -15); ctx.lineTo(12, 0); ctx.lineTo(0, 15); ctx.lineTo(-12, 0);
            ctx.closePath(); ctx.fill();
        } else {
            ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
        }
        // Add a small shine
        ctx.fillStyle = "rgba(255,255,255,0.4)";
        ctx.beginPath(); ctx.arc(-5, -5, 5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    });

    // Draw Players
    playersList.forEach(p => {
      const img = p.characterType === 1 ? assets.current.p1 : assets.current.p2;
      ctx.save();
      ctx.shadowBlur = 20;
      ctx.shadowColor = p.characterType === 1 ? "#3b82f6" : "#eab308";
      if (isImageOk(img)) {
        ctx.drawImage(img, p.x, p.y, 60, 60);
      } else {
        ctx.fillStyle = p.characterType === 1 ? "#3b82f6" : "#eab308";
        ctx.beginPath();
        ctx.roundRect(p.x + 5, p.y + 5, 50, 50, 8);
        ctx.fill();
        // Eyes for fallback
        ctx.fillStyle = "white";
        ctx.beginPath();
        ctx.arc(p.x + 20, p.y + 20, 5, 0, Math.PI * 2);
        ctx.arc(p.x + 40, p.y + 20, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      
      // Draw Name tag
      ctx.fillStyle = "white";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText((p.id + (p.isNpc ? " (AI)" : "")).toUpperCase(), p.x + 30, p.y - 12);
    });

    // Draw Particles
    particles.current = particles.current.filter(p => p.life > 0);
    particles.current.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.life--;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.life / 40;
      ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Draw Explosion Rings
    explosionRings.current = explosionRings.current.filter(r => r.life > 0);
    explosionRings.current.forEach(r => {
        r.life--;
        r.r += 4;
        ctx.strokeStyle = `rgba(239, 68, 68, ${r.life / 20})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
    });

    requestRef.current = requestAnimationFrame(animate);
  }, [players, items]);

  useEffect(() => {
    requestRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(requestRef.current);
  }, [animate]);

  // Timer logic
  useEffect(() => {
    const timer = setInterval(() => {
      if (gameTimeInfo.start) {
        const elapsed = Date.now() - gameTimeInfo.start;
        const remaining = Math.max(0, Math.floor((gameTimeInfo.duration - elapsed) / 1000));
        setTimeLeft(remaining);
        if (remaining <= 0) {
          setGameState("ended");
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [gameTimeInfo]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-immersive-bg bg-[image:var(--background-image-immersive-gradient)] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-[800px] mb-6 flex flex-col gap-4">
        <div className="h-20 bg-slate-900/80 border-b-2 border-immersive-primary/30 backdrop-blur-md rounded-t-2xl flex items-center justify-between px-10 shadow-xl border-x-2 border-t-2">
            
            {/* Player 1 HUD */}
            {playersList.filter(p => p.characterType === 1).map(p => (
                <div key={p.socketId} className="flex items-center gap-4 bg-immersive-bg/60 border border-immersive-primary px-5 py-2 rounded-full shadow-[0_0_15px_rgba(79,70,230,0.2)]">
                <div className="w-3 h-3 rounded-full bg-immersive-accent-blue shadow-[0_0_10px_#60a5fa]" />
                <div className="flex flex-col">
                    <span className="text-[10px] font-black text-immersive-accent-blue uppercase tracking-widest leading-none mb-1">{p.id}</span>
                    <span className="text-xl font-mono font-bold leading-none text-immersive-score">{p.score.toLocaleString()}</span>
                </div>
                </div>
            ))}

            <div className="flex flex-col items-center">
                <div className="text-3xl font-black text-immersive-accent-red font-mono tracking-tighter drop-shadow-[0_0_8px_rgba(248,113,113,0.5)]">
                    {formatTime(timeLeft)}
                </div>
                <div className="text-[10px] font-black text-zinc-500 uppercase tracking-widest mt-1">Arena Timer</div>
            </div>

            {/* Player 2 HUD */}
            {playersList.filter(p => p.characterType === 2).map(p => (
                <div key={p.socketId} className="flex items-center gap-4 bg-immersive-bg/60 border border-immersive-primary px-5 py-2 rounded-full shadow-[0_0_15px_rgba(79,70,230,0.2)]">
                <div className="flex flex-col text-right">
                    <span className="text-[10px] font-black text-immersive-accent-pink uppercase tracking-widest leading-none mb-1">{p.id}</span>
                    <span className="text-xl font-mono font-bold leading-none text-immersive-score">{p.score.toLocaleString()}</span>
                </div>
                <div className="w-3 h-3 rounded-full bg-immersive-accent-pink shadow-[0_0_10px_#f472b6]" />
                </div>
            ))}
        </div>

        <div className="relative border-x-2 border-b-2 border-immersive-primary/30 rounded-b-2xl overflow-hidden shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)]">
            <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            className="bg-black"
            />

            <AnimatePresence>
                {lastPoints && (
                    <motion.div
                        key={lastPoints.id}
                        initial={{ opacity: 0, scale: 0.5, y: 0 }}
                        animate={{ opacity: 1, scale: 1.5, y: -80 }}
                        exit={{ opacity: 0 }}
                        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-5xl font-black pointer-events-none drop-shadow-[0_0_12px_rgba(255,255,255,0.4)] ${lastPoints.points > 0 ? 'text-immersive-accent-green' : 'text-immersive-accent-red'}`}
                    >
                        {lastPoints.points > 0 ? `+${lastPoints.points}!` : `${lastPoints.points}!`}
                    </motion.div>
                )}
            </AnimatePresence>

            {gameState === "ended" && (
            <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center backdrop-blur-md z-50">
                <motion.div
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-center"
                >
                    <Trophy className="w-24 h-24 text-yellow-500 mx-auto mb-6 drop-shadow-[0_0_20px_rgba(234,179,8,0.4)]" />
                    <h2 className="text-6xl font-black text-white mb-2 tracking-tighter uppercase italic">Round Over</h2>
                    <p className="text-zinc-500 font-bold uppercase tracking-[0.4em] mb-12">Final Standings</p>
                    
                    <div className="space-y-6 mb-16 max-w-sm mx-auto">
                    {[...playersList].sort((a,b) => b.score - a.score).map((p, i) => (
                        <div key={p.socketId} className={`flex items-center justify-between gap-12 p-6 rounded-2xl border ${i === 0 ? 'bg-immersive-primary/20 border-immersive-primary shadow-[0_0_20px_rgba(79,70,230,0.3)]' : 'bg-zinc-900 border-zinc-800'}`}>
                            <div className="flex items-center gap-4">
                                <span className={`text-2xl font-black ${i === 0 ? 'text-yellow-500' : 'text-zinc-600'}`}>#{i+1}</span>
                                <span className={`text-xl font-bold uppercase ${i === 0 ? 'text-white' : 'text-zinc-400'}`}>{p.id}</span>
                            </div>
                            <span className="text-3xl font-mono font-black text-immersive-score">{p.score.toLocaleString()}</span>
                        </div>
                    ))}
                    </div>
                    
                    <Button size="lg" onClick={onBack} className="h-16 px-16 bg-immersive-primary hover:bg-immersive-primary/90 text-white font-black text-2xl uppercase tracking-tighter rounded-xl shadow-2xl transition-all active:scale-95">
                    Back to Terminal
                    </Button>
                </motion.div>
            </div>
            )}
        </div>
      </div>

      <div className="flex gap-10 text-zinc-500 uppercase text-[10px] font-black tracking-[0.3em]">
        <div className="flex items-center gap-2 drop-shadow-sm"><div className="w-2 h-2 rounded-full bg-immersive-accent-green" /> 10 PTS</div>
        <div className="flex items-center gap-2 drop-shadow-sm"><div className="w-2 h-2 rounded-full bg-immersive-accent-yellow" /> 20 PTS</div>
        <div className="flex items-center gap-2 drop-shadow-sm"><div className="w-2 h-2 rounded-full bg-immersive-accent-pink" /> 50 PTS</div>
        <div className="flex items-center gap-2 drop-shadow-sm"><div className="w-2 h-2 rounded-full bg-immersive-accent-red" /> -50 PTS</div>
      </div>

      <Button variant="outline" onClick={onBack} className="mt-12 border-immersive-border/50 bg-immersive-bg/50 text-zinc-500 hover:text-white hover:bg-immersive-primary/20 transition-all rounded-lg uppercase text-xs font-black tracking-widest h-10 px-6">
        ESC | Exit Arena
      </Button>
    </div>
  );
}
