const { database, tickets, nonAnomaly } = require('../piloting/source');
const { SegmentTickets } = require('../../models/dompis');
const { Groups } = require('../../models/group');
const { rank, sortSegments } = require('./remind.segments');
const { resolveScope } = require('./remind.binding');

const { analyzeTTR } = require('../ttr/ttr.analyzer');
const { buildTTRMessage } = require('../ttr/ttr.formatter');
const escape = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const ACTIVE_STATUS = ['OPEN', 'ANALYSIS', 'BACKEND', 'DRAFT', 'PENDING', 'RESOLVED'];
const settings = () => database().collection('remind_settings');

async function activeTickets(scope, segments) {
  const rows = await SegmentTickets.find({
    workzone: { $in: scope.workzones },
    jenis_tiket: { $in: segments },
    status: { $in: ACTIVE_STATUS },
  }).select('incident jenis_tiket status workzone reported_date booking_date guarantee_status service_no SERVICE_AREA').sort({ jenis_tiket: 1, incident: 1 }).lean();
  const confirmed = new Map();
  for (let start = 0; start < rows.length; start += 1000) {
    const current = await tickets().find({
      ...nonAnomaly,
      incident: { $in: rows.slice(start, start + 1000).map(row => row.incident) },
      workzone: { $in: scope.workzones },
      status: { $in: ACTIVE_STATUS },
      last_validation_error: { $ne: 'NOT_FOUND' },
    }, { projection: { incident: 1, status: 1, workzone: 1 } }).toArray();
    for (const ticket of current) confirmed.set(ticket.incident, ticket);
  }
  return rows.filter(row => confirmed.has(row.incident)).map(row => ({
    ...row, status: confirmed.get(row.incident).status, workzone: confirmed.get(row.incident).workzone,
  }));
}

function messages(scope, rows) {
  const areas = new Map((scope.groups || []).map(group => [group.WORKZONE.trim(), group.SERVICE_AREA]));
  const grouped = analyzeTTR([...rows].sort((a, b) => rank(a.jenis_tiket) - rank(b.jenis_tiket)).map(row => ({
    HSA: escape(areas.get(row.workzone) || row.SERVICE_AREA || row.workzone),
    SEGMEN: row.jenis_tiket, TIKET: escape(row.incident), STO: escape(row.workzone),
    REPORTED_DATE: row.reported_date, BOOKING_DATE: row.booking_date,
    STATUS_FFG: row.guarantee_status, ND: escape(row.service_no),
  })));
  const result = [];
  let chunk = '';
  for (const [hsa, entries] of Object.entries(grouped)) {
    const block = buildTTRMessage(hsa, entries).trimEnd();
    if (chunk && chunk.length + block.length + 2 <= 3800) {
      chunk += '\n' + block + '\n';
      continue;
    }
    if (chunk) {
      result.push(chunk.trimEnd());
      chunk = '';
    }
    for (const line of block.split('\n')) {
      if (chunk.length + line.length + 1 > 3800) {
        result.push(chunk.trimEnd());
        chunk = `📍 <b>HSA: ${hsa}</b> (lanjutan)\n`;
      }
      chunk += line + '\n';
    }
  }
  if (chunk.trim()) result.push(chunk.trimEnd());
  return result;
}

async function claimSlot(destination, scheduledAt) {
  try {
    const result = await database().collection('remind_delivery_slots').updateOne({
      _id: destination, scheduled_at: { $lt: scheduledAt },
    }, { $set: { scheduled_at: scheduledAt } }, { upsert: true });
    return Boolean(result.matchedCount || result.upsertedCount);
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
}

async function runRemind(scheduledAt, runtime = {}) {
  const configs = runtime.configs || await settings().find({ zone: { $exists: true }, 'segments.0': { $exists: true } }).toArray();
  const result = { sent: 0, failed: 0 };
  if (!configs.length) return result;
  const mapping = await Groups.find({}).select('ZONEBOT WORKZONE BRANCH SERVICE_AREA').lean();
  const getBot = runtime.getBotByZone || require('../../core/globalSender').getBotByZone;
  for (const config of configs) {
    try {
      const scope = resolveScope(config.zone, mapping, config);
      if (!scope) continue;
      const segments = sortSegments(config.segments);
      if (!segments.length) continue;
      const rows = await activeTickets(scope, segments);
      const report = messages(scope, rows);
      if (!report.length || (!runtime.configs && !await claimSlot(config._id, scheduledAt))) continue;
      const bot = await getBot(scope.zone);
      const options = { parse_mode: 'HTML', ...(config.topic_id ? { message_thread_id: Number(config.topic_id) } : {}) };
      for (const text of report) await bot.telegram.sendMessage(config.chat_id, text, options);
      result.sent++;
    } catch (error) {
      result.failed++;
      console.warn('Pengingat segmen gagal:', error.code || error.name);
    }
  }
  return result;
}

module.exports = { activeTickets, messages, runRemind, settings };
