import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { AlertCircle, Loader2 } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface LoginProps {
  onLogin: (user: { id: string }) => void;
}

export default function Login({ onLogin }: LoginProps) {
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginId, password }),
      });

      const data = await response.json();

      if (response.ok && data.success) {
        onLogin(data.user);
      } else {
        setError(data.message || "Invalid ID or Password");
      }
    } catch (err) {
      setError("Server connection failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[image:var(--background-image-immersive-gradient)] p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
      >
        <Card className="w-[400px] border-immersive-border bg-immersive-card text-zinc-100 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)] rounded-2xl overflow-hidden">
          <CardHeader className="space-y-1 pb-8 border-b border-immersive-border/50">
            <CardTitle className="text-3xl font-black tracking-tighter text-center uppercase">Player Login</CardTitle>
            <CardDescription className="text-zinc-400 text-center uppercase text-[10px] tracking-widest font-bold">
              Access the Battle Arena
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-6 pt-8">
              <AnimatePresence mode="wait">
                {error && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="flex items-center gap-2 p-4 text-sm text-red-400 bg-red-950/20 border border-red-900/40 rounded-xl"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span className="font-medium tracking-tight">{error}</span>
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="space-y-2">
                <Label htmlFor="id" className="text-xs font-black uppercase text-zinc-400 tracking-wider">Login ID</Label>
                <Input
                  id="id"
                  placeholder="Enter ID..."
                  className="h-12 bg-zinc-800/50 border-immersive-border hover:border-immersive-primary/50 focus:border-immersive-primary focus:ring-immersive-primary transition-all rounded-xl"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" title="Password" className="text-xs font-black uppercase text-zinc-400 tracking-wider">Password</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="Enter Password..."
                  className="h-12 bg-zinc-800/50 border-immersive-border hover:border-immersive-primary/50 focus:border-immersive-primary focus:ring-immersive-primary transition-all rounded-xl"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </CardContent>
            <CardFooter className="flex flex-col space-y-6 pb-8">
              <Button type="submit" className="w-full h-14 bg-immersive-primary hover:bg-immersive-primary/90 text-white font-black text-xl uppercase tracking-tighter transition-all shadow-lg active:scale-[0.98] rounded-xl" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  "Start Competition"
                )}
              </Button>
              <div className="pt-6 border-t border-immersive-border/50 w-full">
                <p className="text-[11px] text-zinc-500 text-center leading-relaxed italic">
                  ⚠ Attention: If you do not have an ID or password, please contact the System Administrator to create one.
                </p>
              </div>
            </CardFooter>
          </form>
        </Card>
      </motion.div>
    </div>
  );
}
