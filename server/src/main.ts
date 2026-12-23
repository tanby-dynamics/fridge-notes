// Entry point: load config, build the app (which migrates), then listen.
import { buildApp } from './app.js'
import { ConfigError, loadConfig, type Config } from './config.js'

function fail(message: string): never {
  // Logged as JSON like everything else, but on stderr so it shows in `docker logs`.
  process.stderr.write(`${JSON.stringify({ level: 'fatal', msg: message })}\n`)
  process.exit(1)
}

let config: Config
try {
  config = loadConfig()
} catch (err) {
  if (err instanceof ConfigError) fail(`invalid configuration: ${err.message}`)
  throw err
}

try {
  const app = await buildApp(config)
  await app.listen({ port: config.port, host: config.host })
} catch (err) {
  fail(`startup failed: ${err instanceof Error ? err.message : String(err)}`)
}
