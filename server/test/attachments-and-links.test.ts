// What the Attachments and links sheet reads: the Note itself carries its Links
// and every complete Attachment, referenced in the text or not.
import { attachmentToken } from '@fridge-notes/shared'
import { describe, expect, it } from 'vitest'
import { multipart, startApp } from './harness.js'

type App = Awaited<ReturnType<typeof startApp>>['app']

async function upload(app: App, noteId: number, kind: 'image' | 'file', filename: string) {
  const res = await app.inject({
    method: 'POST',
    url: `/api/notes/${noteId}/attachments?kind=${kind}`,
    ...multipart({ filename, type: kind === 'image' ? 'image/png' : 'text/plain', bytes: Buffer.from('bytes') }),
  })
  expect(res.statusCode).toBe(201)
  return res.json()
}

describe('a Note read, for the Attachments and links sheet', () => {
  it("carries the body's Links in text order with duplicates removed, never running into a token", async () => {
    const { app } = await startApp()
    const { id } = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()
    const file = await upload(app, id, 'file', 'manual.txt')
    const body = [
      `Manual https://example.com/manual${attachmentToken(file.id)}`,
      'Recipe https://example.org/recipe and again https://example.com/manual',
      'www.example.net',
    ].join('\n')

    const saved = await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: null, body } })

    const expected = ['https://example.com/manual', 'https://example.org/recipe', 'https://www.example.net']
    expect(saved.json().links).toEqual(expected)
    expect((await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json().links).toEqual(expected)
  })

  it('lists every complete Attachment, including one whose token was removed from the text', async () => {
    const { app } = await startApp()
    const { id } = (await app.inject({ method: 'GET', url: '/api/notes/latest' })).json()
    const image = await upload(app, id, 'image', 'fridge.png')
    const file = await upload(app, id, 'file', 'manual.txt')
    await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      payload: { title: null, body: `${attachmentToken(image.id)}\nsee ${attachmentToken(file.id)}` },
    })

    await app.inject({ method: 'PUT', url: `/api/notes/${id}`, payload: { title: null, body: 'tokens gone' } })

    const read = (await app.inject({ method: 'GET', url: `/api/notes/${id}` })).json()
    expect(read.attachments).toEqual([image, file])
    expect(read.links).toEqual([])
  })
})
