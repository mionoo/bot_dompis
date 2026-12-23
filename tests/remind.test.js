const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const { resolveScope } = require('../modules/remind/remind.binding');
const { openRemind, handleRemindButton } = require('../modules/remind/remind.commands');
const { testRemind } = require('../modules/remind/remind.manual');
const { SEGMENT_PRIORITY } = require('../modules/branch/branch.data');
const { runRemind, messages, settings } = require('../modules/remind/remind.service');
const { Groups } = require('../models/group');
const { SegmentTickets } = require('../models/dompis');

test('scope uses only mappings for the receiving bot and excludes overlapping workzones', () => {
  const mapping = [
    { BRANCH: 'SURABAYA', WORKZONE: 'IJK', ZONEBOT: 'AssistSuramadu' },
    { BRANCH: 'MALANG', WORKZONE: 'MLG', ZONEBOT: 'Assist2' },
    { BRANCH: 'SURABAYA', WORKZONE: 'KBL', ZONEBOT: 'AssistSuramadu' },
    { BRANCH: 'MALANG', WORKZONE: 'KBL', ZONEBOT: 'Assist2' },
  ];
  assert.deepEqual(resolveScope('AssistSuramadu', mapping).workzones, ['IJK']);
  assert.deepEqual(resolveScope('Assist2', mapping).workzones, ['MLG']);
  assert.equal(resolveScope('Assist1', mapping), null);
  assert.equal(resolveScope('unknown', mapping), null);
});

test('admin saves independent bot/topic selections without /set; reports stay in the bot zone', {
  skip: !process.env.PILOTING_TEST_URI,
}, async () => {
  await mongoose.connect(process.env.PILOTING_TEST_URI, { dbName: 'remind_' + randomUUID().replaceAll('-', '') });
  const db = mongoose.connection.db;
  const scope = { BRANCH: 'SURABAYA', SERVICE_AREA: 'INJOKO', WORKZONE: 'IJK', ZONEBOT: 'AssistSuramadu' };
  const topic = { message_id: 7, message_thread_id: 15 };
  const ctx = {
    chat: { type: 'supergroup', id: -100 }, from: { id: 13 }, message: topic, session: {},
    telegram: { getChatMember: async () => ({ status: 'administrator' }) },
    reply: async () => topic, answerCbQuery: async () => {}, editMessageText: async () => {},
  };
  try {
    await Groups.create([scope, { BRANCH: 'MALANG', WORKZONE: 'KBL', ZONEBOT: 'Assist2' }]);

    async function save(zone, context, segments, mode = 'branch') {
      await openRemind(context, zone);
      const draft = context.session.remind;
      const press = action => {
        context.callbackQuery = { data: `remind:${draft.token}:${action}`, message: context.message };
        return handleRemindButton(context, zone);
      };
      await press(mode);
      await press('pick-0');
      if (mode === 'area') await press('pick-0');
      assert.deepEqual(draft.options, Object.keys(SEGMENT_PRIORITY));
      for (const segment of segments) await press('toggle-' + draft.options.indexOf(segment));
      await press('save');
    }
    await save('AssistSuramadu', ctx, ['HVC_PLATINUM', 'INDIBIZ'], 'area');
    await save('Assist2', { ...ctx, session: {} }, ['INDIBIZ']);
    const otherTopic = { message_id: 8, message_thread_id: 16 };
    await save('AssistSuramadu', { ...ctx, session: {}, message: otherTopic, reply: async () => otherTopic }, ['REGULER']);
    assert.deepEqual((await settings().findOne({ zone: 'AssistSuramadu', topic_id: '15' })).segments,
      ['HVC_PLATINUM', 'INDIBIZ']);
    assert.equal(await settings().countDocuments({}), 3);
    await settings().insertOne({ _id: 'old', chat_id: '-200', topic_id: '5', segments: ['INDIBIZ'] });

    const rows = [
      { incident: 'INC_ACTIVE', jenis_tiket: 'INDIBIZ' },
      { incident: 'INC_MISSING', jenis_tiket: 'INDIBIZ' },
      { incident: 'INC_ANOMALI', jenis_tiket: 'HVC_PLATINUM' },
      { incident: 'INC_ARCHIVED', jenis_tiket: 'INDIBIZ' },
      { incident: 'INC_CLOSED', jenis_tiket: 'HVC_PLATINUM' },
      { incident: 'INC_OTHER_SEGMENT', jenis_tiket: 'REGULER' },
      { incident: 'INC_OTHER_AREA', jenis_tiket: 'INDIBIZ', workzone: 'KBL' },
    ].map(row => ({ status: 'OPEN', workzone: 'IJK', reported_date: new Date(), ...row }));
    await SegmentTickets.insertMany(rows);
    await db.collection('piloting_tickets').insertMany(rows.filter(row => row.incident !== 'INC_ARCHIVED').map(row => ({
      ...row,
      ...(row.incident === 'INC_MISSING' ? { last_validation_error: 'NOT_FOUND' } : {}),
      ...(row.incident === 'INC_ANOMALI' ? { status_validasi: 'ANOMALI' } : {}),
      ...(row.incident === 'INC_CLOSED' ? { status: 'CLOSED' } : {}),
    })));
    await db.collection('piloting_ticket_anomalies').insertOne({ incident: 'INC_ARCHIVED' });

    const sent = [];
    const runtime = { getBotByZone: async zone => ({
      telegram: { sendMessage: async (...args) => sent.push([zone, ...args]) },
    }) };
    const slot = new Date('2026-12-22T03:15:00Z');
    await runRemind(slot, runtime);
    await runRemind(slot, runtime);
    assert.equal(sent.length, 3);
    const first = sent.find(([zone, , , options]) => zone === 'AssistSuramadu' && options.message_thread_id === 15);
    assert.equal(first[1], '-100');
    assert.match(first[2], /INC_ACTIVE/);
    assert.doesNotMatch(first[2], /INC_(MISSING|ANOMALI|ARCHIVED|CLOSED|OTHER)/);
    const second = sent.find(([zone]) => zone === 'Assist2');
    assert.match(second[2], /INC_OTHER_AREA/);
    assert.doesNotMatch(second[2], /INC_ACTIVE/);
    assert.match(sent.find(([, , , options]) => options.message_thread_id === 16)[2], /INC_OTHER_SEGMENT/);
    const dm = [];
    const privateCtx = { ...ctx, chat: { id: 13, type: 'private' },
      message: { text: '/testremind -100 15' }, reply: async text => dm.push(text) };
    const dependencies = {
      segment: async () => {}, clear: async () => {},
      startManualReport: async (target, job) => {
        await job.run();
      },
    };
    const slots = await db.collection('remind_delivery_slots').countDocuments();
    await testRemind(privateCtx, 'AssistSuramadu', dependencies);
    assert.match(dm[0], /INC_ACTIVE/);
    assert.doesNotMatch(dm[0], /INC_(MISSING|ANOMALI|ARCHIVED|CLOSED|OTHER)/);
    assert.equal(await db.collection('remind_delivery_slots').countDocuments(), slots);
    await testRemind({ ...privateCtx, telegram: { getChatMember: async () => ({ status: 'member' }) } },
      'AssistSuramadu', dependencies);
    assert.match(dm[1], /Tidak ada pengaturan/);
    await testRemind({ ...privateCtx, chat: { type: 'group' } }, 'AssistSuramadu', dependencies);
    assert.match(dm[2], /japri/);
    const groupMessages = [];
    const trigger = { ...privateCtx, message: { text: '/tesremind' },
      telegram: { getChatMember: async () => assert.fail('No admin check for broadcast'), sendMessage: async (...args) => groupMessages.push(args) } };
    await testRemind(trigger, 'AssistSuramadu', dependencies, true);
    assert.equal(groupMessages[0][0], '-100');
    assert.match(groupMessages[0][1], /HSA: INJOKO/);
    assert.equal(groupMessages[0][2].message_thread_id, 15);
    await testRemind({ ...trigger, chat: { type: 'supergroup' } }, 'AssistSuramadu', dependencies, true);
    assert.deepEqual(groupMessages.map(call => call[2].message_thread_id).sort(), [15, 16]);
    assert.doesNotMatch(groupMessages.map(call => call[1]).join(' '), /INC_OTHER_AREA/);
    assert.equal(await db.collection('remind_delivery_slots').countDocuments(), slots);
    assert.equal(sent.length, 3);
    await Groups.deleteMany({});
    await runRemind(new Date(+slot + 900000), runtime);
    assert.equal(sent.length, 3);
  } finally {
    await db.dropDatabase();
    await mongoose.disconnect();
  }
});

test('reminder report orders segments by SEGMENT_PRIORITY instead of alphabetically', () => {
  const row = { incident: 'INC1', status: 'OPEN', workzone: 'IJK', reported_date: new Date() };
  const [message] = messages({ label: 'SURABAYA' }, [
    { ...row, jenis_tiket: 'DATIN' },
    { ...row, jenis_tiket: 'NODE_B_PREMIUM' },
  ]);
  assert.ok(message.indexOf('📌 <b>NODE_B_PREMIUM</b>') < message.indexOf('📌 <b>DATIN</b>'));
});

test('branch packs multiple HSA blocks and splits long reports at ticket lines', () => {
  const ticket = (index, area) => ({
    incident: `INC${100000 + index}`, status: 'OPEN', workzone: 'KBL',
    SERVICE_AREA: area, jenis_tiket: 'INDIBIZ', reported_date: new Date(),
  });
  const short = messages({}, [ticket(1, 'KEBALEN'), ticket(2, 'MANYAR')]);
  assert.equal(short.length, 1);
  assert.match(short[0], /HSA: KEBALEN/);
  assert.match(short[0], /HSA: MANYAR/);
  const long = messages({}, Array.from({ length: 250 }, (_, i) => ticket(i, 'KEBALEN')));
  assert.ok(long.length > 1);
  assert.ok(long.every(chunk => chunk.length <= 3800 && chunk.includes('HSA: KEBALEN')));
  assert.equal(long.join('\n').match(/<code>INC\d+<\/code>/g).length, 250);
});
