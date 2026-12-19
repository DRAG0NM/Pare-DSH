import test from 'node:test'
import assert from 'node:assert/strict'

import { executeReason, previewText, sensitiveReason, size, toParameters } from './format.js'

test('core JSON Schemas become dsh-tools parameter maps', () => {
  const parameters = toParameters(JSON.stringify({
    type: 'object',
    properties: {
      path: { type: 'string', description: 'folder' },
      limit: { type: 'integer' },
      names: { type: 'array', items: { type: 'string' } },
    },
    required: ['path'],
  }))
  assert.deepEqual(parameters.path, { type: 'string', description: 'folder', required: true })
  assert.deepEqual(parameters.limit, { type: 'integer' })
  assert.deepEqual(parameters.names, { type: 'array', items: { type: 'string' } })
  assert.deepEqual(toParameters('{}'), {})
})

test('sizes use 1024-based units', () => {
  assert.equal(size(512), '512 B')
  assert.equal(size(1536), '1.5 KB')
  assert.equal(size(11.08 * 2 ** 30), '11.1 GB')
})

test('refused preview items are capped at 40 with a remaining count', () => {
  const items = Array.from({ length: 43 }, (_, i) => ({ path: `refused-${i}`, executable: false, reason: 'protected' }))
  const text = previewText({ id: 'p', runnable: false, items, actions: [] })
  assert.match(text, /refused-39/)
  assert.doesNotMatch(text, /refused-40/)
  assert.match(text, /  … and 3 more/)
})

test('approval identifies templates that need administrator privileges in both languages', () => {
  const reason = executeReason({ id: 'p', items: [], actions: [
    { steps: ['admin-command'], needsAdmin: true },
    { steps: ['regular-command'], needsAdmin: false },
  ] })
  assert.match(reason.en, /\[needs administrator\].*admin-command/)
  assert.match(reason.zh, /\[需要管理员权限\].*admin-command/)
  assert.doesNotMatch(reason.en.split('\n').at(-1), /administrator/)
  assert.equal(reason.zh, reason['zh-CN'])
})

test('sensitive-file prompts attribute the supplied reason to AI', () => {
  const reason = sensitiveReason('C:\\secret', 'investigation')
  assert.match(reason.en, /AI-stated reason: investigation/)
  assert.match(reason.zh, /AI 提供的理由：investigation/)
  assert.equal(reason.zh, reason['zh-CN'])
  assert.doesNotMatch(sensitiveReason('C:\\secret').en, /AI-stated reason/)
})
