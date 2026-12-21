const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;
const { createDeliveryGuard, permanentFailure } = require('../core/telegramDeliveryBinding');

const failure = (error_code, description, parameters) => Object.assign(new Error(description), {
  response: { error_code, description, parameters },
});
const blocked = failure(403, 'Forbidden: bot was blocked by the user');
const rateLimit = failure(429, 'Too many requests');

test('only confirmed kicks, blocks and migrations count', () => {
  assert.equal(permanentFailure(blocked, '42'), 'BOT_BLOCKED');
  assert.equal(permanentFailure(failure(403, 'Forbidden: bot was kicked from the supergroup chat'), '-100'), 'BOT_KICKED');
  assert.equal(permanentFailure(failure(400, 'group migrated', { migrate_to_chat_id: -100123 }), '-10'), 'GROUP_MIGRATED');
  for (const error of [failure(400, 'Bad Request: chat not found'), rateLimit, new Error('timeout')]) {
    assert.equal(permanentFailure(error, '-10'), null);
  }
});

test('fifth permanent failure removes the binding, success resets and other bots stay active', {
  skip: !process.env.PILOTING_TEST_URI,
}, async () => {
  const client = new MongoClient(process.env.PILOTING_TEST_URI);
  const db = client.db('test_telegram_binding_' + randomUUID().replaceAll('-', ''));
  const bindings = db.collection('telegram_delivery_bindings');
  let result = blocked;
  let calls = 0;
  const makeClient = bot => {
    const telegram = { callApi: async () => {
      calls++;
      if (result instanceof Error) throw result;
      return result;
    } };
    createDeliveryGuard(bot, () => bindings)(telegram);
    return telegram;
  };
  try {
    const first = makeClient('123');
    const send = (telegram = first, chat = 42) => telegram.callApi('sendMessage', { chat_id: chat });
    for (let i = 0; i < 4; i++) await assert.rejects(send(), blocked);
    result = rateLimit;
    await assert.rejects(send(), rateLimit);
    assert.equal((await bindings.findOne({})).failure_count, 4);

    result = { message_id: 1 };
    assert.deepEqual(await send(), result);
    assert.equal(await bindings.countDocuments(), 0);
    result = blocked;
    for (let i = 0; i < 5; i++) await assert.rejects(send(), blocked);
    const removed = await bindings.findOne({});
    assert.ok(removed.removed_at instanceof Date);
    assert.equal('failure_count' in removed, false);
    const before = calls;
    await assert.rejects(send(makeClient('123')), { code: 'TELEGRAM_BINDING_REMOVED' });
    assert.equal(calls, before);
    result = { message_id: 2 };
    assert.deepEqual(await send(makeClient('456')), result);
    assert.deepEqual(await send(first, 43), result);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
