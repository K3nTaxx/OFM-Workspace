import { MotionConfig } from "framer-motion"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import App from "./App"
import "./styles/logiciel.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* « Réduire les animations » du téléphone ou de l'ordinateur : plus de glissements, juste des fondus */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
)
