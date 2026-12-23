const { startManualReport } = require('../../core/manualReport');
const { resolveZone } = require('./remind.binding');
const { activeTickets, messages, settings, runRemind } = require('./remind.service');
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
  const command = toGroup ? 'tesremind' : 'testremind';
  if (ctx.chat?.type !== 'private') return ctx.reply(`Gunakan /${command} lewat japri bot.`);
  const args = (ctx.message?.text || '').trim().split(/\s+/).slice(1);
  if (toGroup) {
    if (args.length) return ctx.reply('Gunakan /tesremind tanpa ID.');
    const enqueue = dependencies.startManualReport || startManualReport;
    return enqueue(ctx, {
      command,
      message: 'Pengingat zona ini masuk antrean.',
      prepare: async () => {},
      run: async () => {
        const configs = await settings().find({ zone, 'segments.0': { $exists: true } }).toArray();
        if (!configs.length) return ctx.reply('Belum ada tujuan pengingat di zona ini.');
        const segment = dependencies.segment || require('../segmentasiTiket/segmentasi.start').jalanSegmentasi;
        const clear = dependencies.clear || require('../segmentasiTiket/segmentasi.clear').clearSegmentTickets;
        await segment();
        try {
          const { sent, failed } = await runRemind(new Date(), {
            configs, getBotByZone: async () => ({ telegram: ctx.telegram }),
          });
          await ctx.reply(`Pengingat selesai. Terkirim: ${sent}, gagal: ${failed}, dilewati: ${configs.length - sent - failed}.`);
        } finally {
          await clear();
        }
      },
    });
  }
  if (args.length > 2 || (args.length && !/^-[1-9]\d*$/.test(args[0])) ||
      (args[1] && !/^(0|[1-9]\d*)$/.test(args[1]))) {
    return ctx.reply(`Format: /${command} [ID grup] [ID topik]`);
  }
  const query = { zone, 'segments.0': { $exists: true } };
  if (args[0]) query.chat_id = args[0];
  if (args[1]) query.topic_id = args[1] === '0' ? null : args[1];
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
      `/${command} ${config.chat_id} ${config.topic_id || '0'}`);
    return ctx.reply(`Ada beberapa tujuan. Pilih pengaturan dengan ID grup/topik:\n${examples.join('\n')}`);
  }

  const config = allowed[0];
  const enqueue = dependencies.startManualReport || startManualReport;
  return enqueue(ctx, {
    command,
    message: 'Tes pengingat masuk antrean. Hasil dikirim ke japri ini.',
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
      for (const text of report) await ctx.reply(text, { parse_mode: 'HTML' });
    },
  });
}

module.exports = { testRemind };
