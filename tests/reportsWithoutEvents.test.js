const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { analyzePloting } = require('../modules/ploting/ploting.analyzer');
const { buildMessagePloting } = require('../modules/ploting/ploting.formatter');
const { buildTTRMessage } = require('../modules/ttr/ttr.formatter');

for (const domain of ['ttr', 'ploting']) {
  test(`${domain} reads segment tickets without an event store and preserves report fields`, async () => {
    let query;
    const ticket = { incident: 'INC_TEST', service_no: '00123', workzone: 'DMO',
      SERVICE_AREA: 'TEST_AREA', BRANCH: 'SURABAYA', jenis_tiket: 'DATIN',
      reported_date: new Date(Date.now() - 3600000), status: 'ANALYSIS' };
    const models = new Proxy({ SegmentTickets: { find(filter) {
      query = filter;
      return { lean: async () => [ticket] };
    } } }, { get(target, key) {
      assert.equal(key, 'SegmentTickets', 'report must not depend on event models');
      return target[key];
    } });
    const sandbox = { module: { exports: {} }, console,
      require(name) { assert.equal(name, '../../models/dompis'); return models; } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,
      `../modules/${domain}/${domain}.mongo.js`), 'utf8'), sandbox);
    const fetch = sandbox.module.exports.fetchTicketsByServiceAreas;
    assert.equal((await fetch([])).length, 0);
    const rows = await fetch(['TEST_AREA']);
    assert.deepEqual(Array.from(query.SERVICE_AREA.$in), ['TEST_AREA']);
    assert.ok(query.status.$in.includes('ANALYSIS'));
    assert.equal(rows[0].TIKET, ticket.incident);
    assert.equal(rows[0].ND, '00123');
    assert.equal(rows[0].SEGMEN, 'DATIN');
    assert.equal(rows[0].HSA, 'TEST_AREA');
    assert.equal('FLAGGING_TEKNISI' in rows[0], false);
    assert.equal('FLAGGING_PICKUP' in rows[0], false);
  });
}

test('Ploting includes tickets carrying legacy technician flags; report text ignores them', () => {
  const row = { TIKET: 'INC_TEST', HSA: 'TEST_AREA', SEGMEN: 'DATIN',
    REPORTED_DATE: new Date(Date.now() - 3600000), ND: '00123', STO: 'DMO',
    FLAGGING_TEKNISI: 'LEGACY_TECHNICIAN' };
  const grouped = analyzePloting([row]);
  assert.equal(grouped.TEST_AREA.length, 1);
  assert.ok(Number.isFinite(grouped.TEST_AREA[0].remaining));
  for (const format of [buildMessagePloting, buildTTRMessage]) {
    const message = format('TEST_AREA', grouped.TEST_AREA);
    assert.ok(message.includes('INC_TEST'));
    assert.ok(message.includes('DATIN'));
    assert.equal(message.includes('LEGACY_TECHNICIAN'), false);
  }
});

test('remaining HTTP route works and removed DOMPIS endpoint falls through without a handler', () => {
  const router = require('../routers/webhook');
  const response = { json(body) { this.body = body; } };
  router.handle({ method: 'POST', url: '/aplikasilain', body: {} }, response,
    () => assert.fail('remaining route was removed'));
  assert.deepEqual(response.body, { ok: true });
  let fallthrough = false;
  router.handle({ method: 'POST', url: '/dompis', body: {} }, {}, () => { fallthrough = true; });
  assert.equal(fallthrough, true);
});
