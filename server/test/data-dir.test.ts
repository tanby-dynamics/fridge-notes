import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startApp, tempDataDir } from './harness.js'

describe('a DATA_DIR the server cannot write to', () => {
  it('stops startup with a message naming DATA_DIR and how to fix ownership', async () => {
    const notADirectory = join(tempDataDir(), 'a-file')
    writeFileSync(notADirectory, '')

    await expect(startApp({ dataDir: notADirectory })).rejects.toThrow(
      /DATA_DIR .*a-file.* is not writable.*1000:1000/,
    )
  })
})
