const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function auth(findNaker) {
  const sandbox = { module: { exports: {} }, console: { log() {} }, require(name) {
    if (name === '../naker/naker.service') return { findNaker };
    if (name === 'telegraf') return { Markup: { inlineKeyboard: rows => ({ rows }) } };
    throw new Error(`Unexpected registration dependency: ${name}`);
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../modules/auth/auth.flow.js'), 'utf8'), sandbox);
  return sandbox.module.exports.handleAuthFlow;
}
function context(text) {
  return { session: { step: 'REGISTER_WAIT_NIK', register: {} }, message: { text },
    replies: [], async reply(text, options) { this.replies.push({ text, options }); } };
}

test('NIK registration advances to role selection without a legacy user store', async () => {
  const ctx = context('12345');
  await auth(async nik => { assert.equal(nik, 12345); return null; })(ctx);
  assert.equal(ctx.session.step, 'REGISTER_PICK_POSITION');
  assert.equal(ctx.session.register.nik, 12345);
  assert.equal(ctx.replies[0].options.rows.length, 6);
});

test('invalid NIK is rejected before database access; existing NIK directs user to binding', async () => {
  const invalid = context('invalid');
  await auth(() => assert.fail('invalid NIK must not query the database'))(invalid);
  assert.equal(invalid.session.step, 'REGISTER_WAIT_NIK');
  assert.match(invalid.replies[0].text, /angka positif/);
  const existing = context('12345');
  await auth(async () => ({ NIK: '12345' }))(existing);
  assert.equal(existing.session, null);
  assert.match(existing.replies[0].text, /\/start/);
});

test('TTR loads and sends MongoDB results without Google Sheets or credentials', async () => {
  const sent = [];
  const mocks = {
    './ttr.analyzer': { analyzeTTR: rows => ({ TEST_AREA: rows }) },
    './ttr.formatter': { buildTTRMessage: (area, rows) => `${area}:${rows[0].TIKET}` },
    '../group/group.service': { findGrupOrder: async () => [{ SERVICE_AREA: 'TEST_AREA', ID_GRUP: 'TEST_CHAT' }] },
    '../../core/globalSender': { sendGlobal: async payload => sent.push(payload), delay: async () => {} },
    './ttr.db': { dariSACariZONEBOT: async () => 'Assist1' },
    './ttr.mongo': { fetchTicketsByServiceAreas: async areas => {
      assert.deepEqual(Array.from(areas), ['TEST_AREA']);
      return [{ TIKET: 'INC_TEST' }];
    } },
  };
  const sandbox = { module: { exports: {} }, console: { log() {}, error: error => { throw error; } },
    require(name) { assert.ok(name in mocks, `Unexpected report dependency: ${name}`); return mocks[name]; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../modules/ttr/ttr.service.js'), 'utf8'), sandbox);
  await sandbox.module.exports.runTTR();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chatId, 'TEST_CHAT');
  assert.equal(sent[0].message, 'TEST_AREA:INC_TEST');
});
