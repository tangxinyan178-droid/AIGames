/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from "react";
import Login from "./components/Login";
import Game from "./components/Game";

export default function App() {
  const [user, setUser] = useState<{ id: string } | null>(null);

  return (
    <div className="w-full h-screen">
      {!user ? (
        <Login onLogin={setUser} />
      ) : (
        <Game user={user} onBack={() => setUser(null)} />
      )}
    </div>
  );
}

