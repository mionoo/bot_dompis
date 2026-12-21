const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const { createSource } = require('../modules/ffg/ffg.source');
const { createWohiSource } = require('../modules/wohi/wohi.source');
const { sourceDate } = require('../modules/ffg/ffg.logic');

test('BSON UTC dates remain UTC when used by FFG and GAUL', () => {
  const date = new Date('2026-11-14T02:00:00.000Z');
  assert.equal(sourceDate(date).toISOString(), date.toISOString());
  assert.equal(sourceDate(new Date('invalid')), null);
});

test('BSON source dates export to Excel in WIB without JSON quotes or a second offset', async () => {
  const ExcelJS = require('exceljs');
  const { buildWohiExcel } = require('../modules/wohi/wohi.excel');
  const { buildExcel } = require('../modules/ffg/ffg.excel');
  const { snapshot } = require('../modules/ffg/ffg.logic');
  const row = { incident: 'INC_EXCEL', service_no: '00123', status: 'ANALYSIS',
    reported_date: new Date('2026-11-14T02:00:00Z'), source_ticket: 'CUSTOMER',
    customer_segment: 'DES', service_type: 'ASTINET' };
  for (const [bytes, sheetName] of [[await buildWohiExcel([row]), 'Semua Tiket'],
    [await buildExcel([snapshot(row)]), 'Tiket FFG']]) {
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(bytes);
    const sheet = workbook.getWorksheet(sheetName);
    const column = sheet.getRow(1).values.indexOf('reported_date');
    assert.equal(sheet.getRow(2).getCell(column).value, '2026-11-14 09:00:00');
  }
});

test('MongoDB piloting integration', { skip: !process.env.PILOTING_TEST_URI }, async t => {
  const database = 'codex_node_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(process.env.PILOTING_TEST_URI, { dbName: database });
  const db = mongoose.connection.db;
  const { Groups } = require('../models/group');
  const { AllTickets, SegmentTickets } = require('../models/dompis');
  const processTickets = require('../modules/segmentasiTiket/segmentasi.process.Ticket');
  try {
    await Promise.all([AllTickets.init(), SegmentTickets.init(), Groups.init()]);
    const row = { incident: 'OPEN1', status: 'ANALYSIS', status_validasi: 'OPEN',
      service_no: '00123', source_ticket: 'CUSTOMER', classification_flag: 'TECHNICAL',
      workzone: 'DMO', customer_segment: 'DES', service_type: 'ASTINET',
      reported_date: new Date('2026-11-14T02:00:00Z'), updated_at: new Date() };
    await db.collection('piloting_tickets').insertMany([row,
      { ...row, incident: 'CLOSED1', status: 'CLOSED' },
      { ...row, incident: 'SQM1', source_ticket: 'PROACTIVE' }]);
    await Groups.create({ WORKZONE: 'DMO', SERVICE_AREA: 'TEST_AREA', BRANCH: 'SURABAYA' });

    await t.test('WO HI reads all statuses and sources for a complete WIB day', async () => {
      const rows = await createWohiSource().fetchToday(new Date('2026-11-14T04:00:00Z'));
      assert.equal(rows.length, 3);
      assert.equal(rows.find(r => r.incident === 'OPEN1').service_no, '00123');
      assert.ok(rows[0].reported_date instanceof Date);
    });
    await t.test('FFG workers use mutually exclusive leases with safe ownership release', async () => {
      const a = createSource(), b = createSource();
      await a.lock();
      await assert.rejects(b.lock(), /Another FFG worker/);
      assert.equal((await a.byIncidents(['CLOSED1']))[0].status, 'CLOSED');
      await a.close();
      await b.lock();
      await a.close(); // An old owner must not release the replacement owner.
      assert.equal((await b.byIncidents(['OPEN1'])).length, 1);
      await b.close();
    });
    await t.test('segment rebuild replaces stale derived rows and preserves the primary source', async () => {
      await SegmentTickets.create({ incident: 'STALE', status: 'OPEN' });
      await processTickets();
      assert.deepEqual((await SegmentTickets.find({}).lean()).map(r => r.incident), ['OPEN1']);
      assert.equal((await SegmentTickets.findOne({ incident: 'OPEN1' }).lean()).SERVICE_AREA, 'TEST_AREA');
      assert.equal(await AllTickets.countDocuments(), 3);
    });
    await t.test('failed rebuild rolls back instead of exposing an empty report snapshot', async () => {
      const original = SegmentTickets.bulkWrite;
      SegmentTickets.bulkWrite = async () => { throw new Error('test write failure'); };
      try { await assert.rejects(processTickets(), /test write failure/); }
      finally { SegmentTickets.bulkWrite = original; }
      assert.equal(await SegmentTickets.countDocuments(), 1);
      assert.equal(await AllTickets.countDocuments(), 3);
    });
    await t.test('ANOMALI is excluded even while the segment snapshot still contains it', async () => {
      await AllTickets.updateOne({ incident: 'OPEN1' }, { $set: { status_validasi: 'ANOMALI' } });
      assert.equal(await SegmentTickets.countDocuments(), 1);
      assert.deepEqual(await SegmentTickets.find({}).lean(), []);
      const rows = await createWohiSource().fetchToday(new Date('2026-11-14T04:00:00Z'));
      assert.ok(!rows.some(row => row.incident === 'OPEN1'));
      await processTickets();
      assert.equal(await SegmentTickets.countDocuments(), 0);
      assert.equal(await AllTickets.countDocuments(), 3);
    });
    await t.test('archived incidents stay excluded even if a snapshot still contains them', async () => {
      const { excludeAnomalies } = require('../modules/piloting/source');
      await db.collection('piloting_ticket_anomalies').insertOne({ incident: 'OPEN1' });
      await AllTickets.deleteOne({ incident: 'OPEN1' });
      await SegmentTickets.create({ incident: 'OPEN1', status: 'ANALYSIS' });
      assert.equal(await SegmentTickets.countDocuments(), 1);
      assert.deepEqual(await SegmentTickets.find({}).lean(), []);
      assert.deepEqual(await excludeAnomalies([{ incident: 'OPEN1' }, { incident: 'SQM1' }]),
        [{ incident: 'SQM1' }]);
    });
  } finally {
    await db.dropDatabase(); // Only this randomly named database on the explicit test server.
    await mongoose.disconnect();
  }
});
