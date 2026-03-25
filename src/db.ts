import { neon } from '@neondatabase/serverless'

let client: ReturnType<typeof neon>

export async function getClient() {
  const connectionString = process.env.NEON_DB || process.env.DATABASE_URL

  if (!connectionString) {
    return undefined
  }
  if (!client) {
    client = await neon(connectionString)
  }
  return client
}
