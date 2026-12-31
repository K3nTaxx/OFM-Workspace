import { Face } from "../../components/Face"
import { useWorkspace } from "../../data/workspace"
import { useModels } from "../../models/ModelsProvider"
import type { Model } from "../../models/types"

/** Sa photo de profil outreach, ou son initiale. */
export function ModelFace({ model }: { model: Model }) {
  const { data } = useModels()
  const { leads } = useWorkspace()
  const leadId = data.access.find((a) => a.modelId === model.id)?.leadId
  const lead = leadId && leads.find((l) => l.id === leadId)
  if (lead) return <Face lead={lead} />
  return (
    <span className="lead-face" data-color="green">
      {model.name.charAt(0).toUpperCase()}
    </span>
  )
}
