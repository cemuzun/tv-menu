import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { configFromEnv, loadDotEnv } from './config.js'
import { openNodeDb } from './db-node.js'
import { FileMedia } from './media-fs.js'
import { nodeAssets } from './node-assets.js'

if (existsSync('.env')) {
  const parsed = loadDotEnv(readFileSync('.env', 'utf8'))
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) process.env[key] = value
  }
}

const dataDir = process.env.DATA_DIR || join(process.cwd(), 'data')
mkdirSync(join(dataDir, 'media'), { recursive: true })

const config = configFromEnv(process.env)
if (config.jwtSecret.length < 24 || config.jwtSecret.includes('change-this') || config.jwtSecret.includes('dev-only')) {
  console.log(
    JSON.stringify({
      level: 'warn',
      msg: 'JWT_SECRET looks like a development value. Replace it before a public deploy.',
    }),
  )
}

const app = createApp({
  db: openNodeDb(join(dataDir, 'vitrin.sqlite')),
  media: new FileMedia(join(dataDir, 'media')),
  config,
  serveAsset: nodeAssets(join(process.cwd(), 'public')),
})

const port = Number(process.env.PORT || 8080)
serve({ fetch: app.fetch, hostname: '0.0.0.0', port }, (info) => {
  console.log(JSON.stringify({ level: 'info', msg: 'Vitrin listening', port: info.port }))
})
