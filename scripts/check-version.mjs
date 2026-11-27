// Тег выпуска (v0.2.0) должен совпадать с версией в package.json и Cargo.toml:
// по версии из package.json приложение решает, новее ли выпуск.
// Запуск: node scripts/check-version.mjs v0.2.0
import { readFileSync } from 'node:fs'

const tag = process.argv[2] ?? ''
const pkg = JSON.parse(readFileSync('package.json', 'utf8')).version
const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8').match(/^version = "([^"]+)"/m)?.[1]

if (tag !== `v${pkg}` || cargo !== pkg) {
  console.error(`Версии не совпадают: тег ${tag}, package.json ${pkg}, Cargo.toml ${cargo}`)
  process.exit(1)
}
console.log(`ok: ${tag}`)
