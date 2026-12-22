const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const { resolveScope } = require('../modules/remind/remind.binding');
const { openRemind, handleRemindButton } = require('../modules/remind/remind.commands');
const { runRemind, settings } = require('../modules/remind/remind.service');
const { Groups } = require('../models/group');
const { Idgrups } = require('../models/idgrupTelegram');
const { SegmentTickets } = require('../models/dompis');

test('scope follows a single existing area/branch and rejects ambiguous routing', () => {
  const mapping = [
    { BRANCH: 'SURABAYA', SERVICE_AREA: 'INJOKO', WORKZONE: 'IJK', ZONEBOT: 'AssistSuramadu' },
    { BRANCH: 'SURABAYA', SERVICE_AREA: 'KEBALEN', WORKZONE: 'KBL', ZONEBOT: 'AssistSuramadu' },
  ];
  assert.deepEqual(resolveScope([mapping[0]], mapping).workzones, ['IJK']);
  assert.deepEqual(resolveScope([{ BRANCH: 'SURABAYA' }], mapping).workzones, ['IJK', 'KBL']);
  assert.equal(resolveScope(mapping, mapping), null);
  assert.equal(resolveScope([{ BRANCH: 'SURABAYA' }], [
    mapping[0], { ...mapping[1], ZONEBOT: 'Assist2' },
  ]), null);
});

test('admin can save several segments and reminders respect binding and latest ticket status', {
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
    await Groups.create(scope);
    await Idgrups.create({ ...scope, ID_GRUP: '-100', ID_TOPIC_GRUP: '15', TIPE_GRUP: 'REPORT', STATUS: 'ACTIVE' });
    await openRemind(ctx);
    const draft = ctx.session.remind;
    const press = action => {
      ctx.callbackQuery = { data: `remind:${draft.token}:${action}`, message: topic };
      return handleRemindButton(ctx);
    };
    await press('toggle-' + draft.options.indexOf('HVC_PLATINUM'));
    await press('next');
    await press('toggle-' + draft.options.indexOf('INDIBIZ'));
    await press('save');
    assert.deepEqual((await settings().findOne({})).segments, ['HVC_PLATINUM', 'INDIBIZ']);

    const rows = [
      { incident: 'INC_ACTIVE', jenis_tiket: 'INDIBIZ' },
      { incident: 'INC_MISSING', jenis_tiket: 'INDIBIZ' },
      { incident: 'INC_ANOMALI', jenis_tiket: 'HVC_PLATINUM' },
      { incident: 'INC_ARCHIVED', jenis_tiket: 'INDIBIZ' },
      { incident: 'INC_CLOSED', jenis_tiket: 'HVC_PLATINUM' },
      { incident: 'INC_OTHER_SEGMENT', jenis_tiket: 'REGULER' },
      { incident: 'INC_OTHER_AREA', jenis_tiket: 'INDIBIZ', workzone: 'KBL' },
    ].map(row => ({ status: 'OPEN', workzone: 'IJK', ...row }));
    await SegmentTickets.insertMany(rows);
    await db.collection('piloting_tickets').insertMany(rows.filter(row => row.incident !== 'INC_ARCHIVED').map(row => ({
      ...row,
      ...(row.incident === 'INC_MISSING' ? { last_validation_error: 'NOT_FOUND' } : {}),
      ...(row.incident === 'INC_ANOMALI' ? { status_validasi: 'ANOMALI' } : {}),
      ...(row.incident === 'INC_CLOSED' ? { status: 'CLOSED' } : {}),
    })));
    await db.collection('piloting_ticket_anomalies').insertOne({ incident: 'INC_ARCHIVED' });

    const sent = [];
    const runtime = { getBotByZone: async zone => {
      assert.equal(zone, 'AssistSuramadu');
      return { telegram: { sendMessage: async (...args) => sent.push(args) } };
    } };
    const slot = new Date('2026-12-22T03:15:00Z');
    await runRemind(slot, runtime);
    await runRemind(slot, runtime);
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], '-100');
    assert.match(sent[0][1], /INC_ACTIVE/);
    assert.doesNotMatch(sent[0][1], /INC_(MISSING|ANOMALI|ARCHIVED|CLOSED|OTHER)/);
    assert.deepEqual(sent[0][2], { message_thread_id: 15 });
    await Idgrups.deleteMany({});
    await runRemind(new Date(+slot + 900000), runtime);
    assert.equal(sent.length, 1);
  } finally {
    await db.dropDatabase();
    await mongoose.disconnect();
  }
});
