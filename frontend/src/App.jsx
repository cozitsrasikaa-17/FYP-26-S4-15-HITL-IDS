import { ShieldCheck } from "lucide-react"

function App() {
  return (
    <div className="flex items-center gap-3">
      <ShieldCheck className="h-10 w-10 text-cyan-400" />

      <div>
        <h1 className="text-xl font-bold">HITL IDS Dashboard</h1>
        <p className="text-sm text-gray-400">
          Human-in-the-Loop
        </p>
      </div>
    </div>
  )
}

export default App