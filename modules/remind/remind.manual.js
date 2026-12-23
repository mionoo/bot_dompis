const { startManualReport } = require('../../core/manualReport');
const { resolveZone } = require('./remind.binding');
const { activeTickets, messages, settings } = require('./remind.service');
const { sortSegments } = require('./remind.segments');

async function canManage(ctx, chatId) {
  try {
    const member = await ctx.telegram.getChatMember(chatId, ctx.from.id);
    return ['administrator', 'creator'].includes(member.status);
  } catch {
    return false;
  }
}

async function testRemind(ctx, zone, dependencies = {}, toGroup = false) {
  if (toGroup && !['group', 'supergroup'].includes(ctx.chat?.type)) return ctx.reply('Jalankan /tesremind di grup atau topik tujuan.');
  if (!toGroup && ctx.chat?.type !== 'private') return ctx.reply('Gunakan /testremind lewat japri bot.');
  const args = (ctx.message?.text || '').trim().split(/\s+/).slice(1);
  if (args.length > 2 || (args.length && !/^-[1-9]\d*$/.test(args[0])) ||
      (args[1] && !/^(0|[1-9]\d*)$/.test(args[1]))) {
    return ctx.reply('Format: /testremind [ID grup] [ID topik]');
  }
  const query = { zone, 'segments.0': { $exists: true } };
  if (toGroup) {
    query.chat_id = String(ctx.chat.id);
    query.topic_id = ctx.message?.message_thread_id ? String(ctx.message.message_thread_id) : null;
  }
  if (!toGroup && args[0]) query.chat_id = args[0];
  if (!toGroup && args[1]) query.topic_id = args[1] === '0' ? null : args[1];
  const configs = await settings().find(query).toArray();
  const adminByChat = new Map();
  const allowed = [];
  for (const config of configs) {
    if (!adminByChat.has(config.chat_id)) {
      adminByChat.set(config.chat_id, await canManage(ctx, config.chat_id));
    }
    if (adminByChat.get(config.chat_id)) allowed.push(config);
  }
  if (!allowed.length) return ctx.reply('Tidak ada pengaturan pengingat di zona ini yang bisa kamu kelola.');
  if (allowed.length > 1) {
    const examples = allowed.slice(0, 12).map(config =>
      `/testremind ${config.chat_id} ${config.topic_id || '0'}`);
    return ctx.reply(`Ada beberapa tujuan. Pilih pengaturan dengan ID grup/topik:\n${examples.join('\n')}`);
  }

  const config = allowed[0];
  const enqueue = dependencies.startManualReport || startManualReport;
  return enqueue(ctx, {
    command: toGroup ? 'tesremind' : 'testremind',
    message: toGroup ? 'Pengingat masuk antrean untuk grup/topik ini.' : 'Tes pengingat masuk antrean. Hasil dikirim ke japri ini.',
    prepare: async () => {},
    run: async () => {
      // Verify authorization again if the report had to wait in the queue.
      if (!await canManage(ctx, config.chat_id)) return ctx.reply('Izin admin untuk tujuan ini sudah berubah.');
      const latest = await settings().findOne({ _id: config._id, zone });
      const selected = sortSegments(latest?.segments || []);
      if (!selected.length) return ctx.reply('Tidak ada segmen aktif dalam pengaturan ini.');
      const scope = await resolveZone(zone, latest);
      if (!scope) return ctx.reply('Belum ada workzone yang terpetakan ke ZONEBOT ini.');
      const segment = dependencies.segment || require('../segmentasiTiket/segmentasi.start').jalanSegmentasi;
      const clear = dependencies.clear || require('../segmentasiTiket/segmentasi.clear').clearSegmentTickets;
      await segment();
      let rows;
      try {
        rows = await activeTickets(scope, selected);
      } finally {
        await clear();
      }
      const report = messages(scope, rows);
      if (!report.length) return ctx.reply('Tidak ada tiket aktif yang cocok dengan pengaturan ini.');
      for (const text of report) {
        const options = { parse_mode: 'HTML' };
        if (toGroup && latest.topic_id) options.message_thread_id = Number(latest.topic_id);
        await ctx.reply(text, options);
      }
    },
  });
}

module.exports = { testRemind };
