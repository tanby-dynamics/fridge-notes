// Entry point: load config, build the app (which migrates), then listen.
// SIGTERM (docker stop) and SIGINT drain in-flight requests, then exit 0.
import { buildApp } from './app.js'
import { ConfigError, loadConfig, type Config } from './config.js'
import { closeGracefully } from './shutdown.js'

function fail(message: string): never {
  // A JSON line on stdout like every other log line (pino's "fatal" level).
  process.stdout.write(`${JSON.stringify({ level: 60, time: Date.now(), msg: message })}\n`)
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

  let stopping = false
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      if (stopping) return
      stopping = true
      app.log.info({ signal }, 'received signal')
      closeGracefully(app).then(
        () => process.exit(0),
        (err: unknown) => {
          app.log.error({ err }, 'shutdown failed')
          process.exit(1)
        },
      )
    })
  }
} catch (err) {
  fail(`startup failed: ${err instanceof Error ? err.message : String(err)}`)
}
