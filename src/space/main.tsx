import { MotionConfig } from "framer-motion"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "../styles/espace.css"
import { Space } from "./Space"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <Space />
    </MotionConfig>
  </StrictMode>,
)
