import { createFileRoute } from '@tanstack/react-router'
import BuilderStudio from '../components/BuilderStudio'

export const Route = createFileRoute('/builder')({
  component: BuilderPage,
})

function BuilderPage() {
  return <BuilderStudio />
}
