import { Toolbar } from "../components/Toolbar"
import { Thread } from "../models/Thread"
import { useMine } from "./Space"

export function SpaceMessages() {
  const { model, messages } = useMine()
  return (
    <>
      <Toolbar>
        <div className="toolbar-title">Messages</div>
      </Toolbar>
      <Thread modelId={model.id} me="model" messages={messages} empty="Écris à l'équipe quand tu veux" />
    </>
  )
}
