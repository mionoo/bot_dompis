const { database, tickets, nonAnomaly } = require('../piloting/source');
const { SegmentTickets } = require('../../models/dompis');
const { Groups } = require('../../models/group');
const { rank, sortSegments } = require('./remind.segments');
const { resolveScope } = require('./remind.binding');

const ACTIVE_STATUS = ['OPEN', 'ANALYSIS', 'BACKEND', 'DRAFT', 'PENDING', 'RESOLVED'];
const settings = () => database().collection('remind_settings');

async function activeTickets(scope, segments) {
  const rows = await SegmentTickets.find({
    workzone: { $in: scope.workzones },
    jenis_tiket: { $in: segments },
    status: { $in: ACTIVE_STATUS },
  }).select('incident jenis_tiket status workzone').sort({ jenis_tiket: 1, incident: 1 }).lean();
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
  const title = `🔔 PENGINGAT TIKET AKTIF\nWilayah: ${scope.label}\nTotal: ${rows.length} tiket`;
  const result = [];
  let chunk = title;
  let segment;
  const ordered = [...rows].sort((a, b) => rank(a.jenis_tiket) - rank(b.jenis_tiket));
  for (const row of ordered) {
    const line = `${row.incident} — ${row.status} | ${row.workzone}`;
    const section = `\n\n📌 ${row.jenis_tiket}\n${line}`;
    const addition = segment === row.jenis_tiket ? `\n${line}` : section;
    if (chunk.length + addition.length > 3800) {
      result.push(chunk);
      chunk = title + section;
    } else {
      chunk += addition;
    }
    segment = row.jenis_tiket;
  }
  result.push(chunk);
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
  const configs = await settings().find({ zone: { $exists: true }, 'segments.0': { $exists: true } }).toArray();
  if (!configs.length) return;
  const mapping = await Groups.find({}).select('ZONEBOT WORKZONE BRANCH').lean();
  const getBot = runtime.getBotByZone || require('../../core/globalSender').getBotByZone;
  for (const config of configs) {
    try {
      const scope = resolveScope(config.zone, mapping);
      if (!scope) continue;
      const segments = sortSegments(config.segments);
      if (!segments.length) continue;
      const rows = await activeTickets(scope, segments);
      if (!rows.length || !await claimSlot(config._id, scheduledAt)) continue;
      const bot = await getBot(scope.zone);
      const options = config.topic_id ? { message_thread_id: Number(config.topic_id) } : {};
      for (const text of messages(scope, rows)) await bot.telegram.sendMessage(config.chat_id, text, options);
    } catch (error) {
      console.warn('Pengingat segmen gagal:', error.code || error.name);
    }
  }
}

module.exports = { activeTickets, messages, runRemind, settings };
