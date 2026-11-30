import { useEffect, useState } from "react";

type Health = { status: string; message: string };

function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("http://localhost:8000/api/health")
      .then((res) => res.json())
      .then((data: Health) => setHealth(data))
      .catch(() => setError("Backend se connect nahi ho paya 😕"));
  }, []);

  return (
    <main style={{ fontFamily: "sans-serif", textAlign: "center", marginTop: "20vh" }}>
      <h1>✨ Aura</h1>
      <p>Your mood. Your music.</p>
      {health && <p style={{ color: "limegreen" }}>✅ {health.message}</p>}
      {error && <p style={{ color: "tomato" }}>{error}</p>}
      {!health && !error && <p>Connecting to backend...</p>}
    </main>
  );
}

export default App;