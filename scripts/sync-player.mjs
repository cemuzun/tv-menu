import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const player = join(root, 'player')

function copyTree(dest) {
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dirname(dest), { recursive: true })
  cpSync(player, dest, { recursive: true })
}

copyTree(join(root, 'public/play'))
copyTree(join(root, 'android/app/src/main/assets/player'))
console.log('player synced to public/play and android assets')
