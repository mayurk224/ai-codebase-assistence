import { expect, test } from '@playwright/test'
import { streamChatMessage } from '../lib/stream-chat'
import type { ChatMessage } from '../lib/api'

const user: ChatMessage = { id: 'u1', role: 'USER', content: 'Question', citations: [], createdAt: '2026-11-30T10:00:00Z' }
const assistant: ChatMessage = { ...user, id: 'a1', role: 'ASSISTANT', content: 'Answer café 🚀' }

async function withStream(bytes: Uint8Array[], run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = async input => {
    if (String(input).endsWith('/csrf')) return Response.json({ token: 'csrf', headerName: 'X-CSRF-TOKEN' })
    return new Response(new ReadableStream({ start(controller) { bytes.forEach(chunk => controller.enqueue(chunk)); controller.close() } }), { headers: { 'Content-Type': 'text/event-stream' } })
  }
  try { await run() } finally { globalThis.fetch = original }
}
const encode = (text: string) => new TextEncoder().encode(text)

for (const newline of ['\n', '\r\n']) {
  test(`SSE handles UTF-8, split ${JSON.stringify(newline)} framing, comments and multiline data`, async () => {
    const format = (name: string, data: string) => `: heartbeat${newline}event: ${name}${newline}data: ${data}${newline}${newline}`
    const text = format('user_message', JSON.stringify(user))
      + format('token', JSON.stringify('Answer café 🚀'))
      + format('assistant_message', JSON.stringify(assistant, null, 2).split('\n').join(`${newline}data: `))
      + `event: done${newline}data: [DONE]`
    const bytes = encode(text)
    const tokens: string[] = [], users: ChatMessage[] = [], replies: ChatMessage[] = []
    let done = 0
    await withStream(Array.from(bytes, byte => Uint8Array.of(byte)), async () => {
      await streamChatMessage('session', 'Question', { onToken: token => tokens.push(token), onUserMessage: message => users.push(message), onAssistantMessage: message => replies.push(message), onDone: () => done++ })
    })
    expect(tokens).toEqual(['Answer café 🚀'])
    expect(users).toEqual([user])
    expect(replies).toEqual([assistant])
    expect(done).toBe(1)
  })
}

test('SSE rejects a closed stream that has no completion event', async () => {
  await withStream([encode('event: token\ndata: "partial"\n\n')], async () => {
    await expect(streamChatMessage('s', 'q')).rejects.toThrow('interrupted')
  })
})

test('SSE rejects done without a persisted assistant response', async () => {
  await withStream([encode('event: done\ndata: [DONE]\n\n')], async () => {
    await expect(streamChatMessage('s', 'q')).rejects.toThrow('before it was saved')
  })
})

test('SSE surfaces a provider error without exposing its payload', async () => {
  await withStream([encode('event: error\ndata: secret provider details\n\n')], async () => {
    await expect(streamChatMessage('s', 'q')).rejects.toThrow('AI could not complete')
  })
})
