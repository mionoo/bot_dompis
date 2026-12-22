const { randomBytes } = require('node:crypto');
const { Markup } = require('telegraf');
const { tickets } = require('../piloting/source');
const { resolveBinding, normalize } = require('./remind.binding');
const { settings } = require('./remind.service');

const PAGE_SIZE = 8;
const TTL_MS = 15 * 60 * 1000;
const DEFAULT_SEGMENTS = ['HVC_DIAMOND', 'HVC_PLATINUM', 'HVC_GOLD', 'HVC_SILVER', 'INDIBIZ',
  'REGULER', 'DATIN', 'WIFI_ID', 'TOP_OLO', 'NODE_B', 'GAMAS'];

function topicOf(message) {
  return message?.message_thread_id ? String(message.message_thread_id) : null;
}

async function isAdmin(ctx) {
  const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
  return ['administrator', 'creator'].includes(member.status);
}

function menu(draft) {
  const start = draft.page * PAGE_SIZE;
  const button = (label, action) => Markup.button.callback(label, `remind:${draft.token}:${action}`);
  const rows = draft.options.slice(start, start + PAGE_SIZE).map((segment, index) => [
    button(`${draft.selected.has(segment) ? '✅' : '⬜'} ${segment}`, `toggle-${start + index}`),
  ]);
  const navigation = [];
  if (draft.page > 0) navigation.push(button('‹ Sebelumnya', 'previous'));
  if (start + PAGE_SIZE < draft.options.length) navigation.push(button('Berikutnya ›', 'next'));
  if (navigation.length) rows.push(navigation);
  rows.push([button('Kosongkan', 'clear'), button('Simpan', 'save')]);
  const text = `🔔 Pilih segmen pengingat\nWilayah: ${draft.scope.serviceArea || draft.scope.branch}\n` +
    `Terpilih: ${draft.selected.size}\nHalaman ${draft.page + 1}/${Math.ceil(draft.options.length / PAGE_SIZE)}`;
  return [text, Markup.inlineKeyboard(rows)];
}

async function openRemind(ctx) {
  if (!['group', 'supergroup'].includes(ctx.chat?.type)) {
    return ctx.reply('Jalankan /setremind di grup atau topik yang sudah memiliki binding.');
  }
  if (!await isAdmin(ctx)) return ctx.reply('Hanya admin grup yang bisa mengatur pengingat.');
  const chatId = String(ctx.chat.id);
  const topicId = topicOf(ctx.message);
  const scope = await resolveBinding(chatId, topicId);
  if (!scope) return ctx.reply('Binding wilayah atau ZONEBOT untuk tujuan ini belum jelas. Periksa binding grup atau topik.');
  const key = JSON.stringify([chatId, topicId]);
  const existing = await settings().findOne({ _id: key });
  const saved = existing?.segments || [];
  const customerTypes = await tickets().distinct('customer_type', {
    workzone: { $in: scope.workzones }, customer_segment: 'PL-TSEL', status_validasi: { $ne: 'ANOMALI' },
  });
  const options = [...new Set([...DEFAULT_SEGMENTS, ...customerTypes.map(normalize), ...saved]
    .filter(segment => /^[A-Z0-9_ -]{1,48}$/.test(segment)))].sort();
  const draft = {
    key, chatId, topicId, scope, options, selected: new Set(saved), page: 0,
    token: randomBytes(8).toString('hex'), expiresAt: Date.now() + TTL_MS,
  };
  const [text, keyboard] = menu(draft);
  const message = await ctx.reply(text, {
    ...keyboard, ...(topicId ? { message_thread_id: Number(topicId) } : {}),
  });
  draft.messageId = message.message_id;
  (ctx.session ||= {}).remind = draft;
}

async function handleRemindButton(ctx) {
  const [, token, action] = ctx.callbackQuery.data.split(':');
  const draft = ctx.session?.remind;
  const message = ctx.callbackQuery.message;
  if (!draft || draft.token !== token || draft.expiresAt <= Date.now() ||
      draft.messageId !== message?.message_id || draft.topicId !== topicOf(message) ||
      draft.chatId !== String(ctx.chat?.id)) {
    return ctx.answerCbQuery('Menu ini sudah kedaluwarsa atau milik admin lain.');
  }
  if (draft.busy) return ctx.answerCbQuery('Tunggu proses sebelumnya.');
  draft.busy = true;
  try {
    await ctx.answerCbQuery();
    if (action === 'save') {
      if (!await isAdmin(ctx)) return ctx.editMessageText('Hanya admin grup yang bisa menyimpan pengingat.');
      const current = await resolveBinding(draft.chatId, draft.topicId);
      if (!current || current.branch !== draft.scope.branch || current.serviceArea !== draft.scope.serviceArea) {
        delete ctx.session.remind;
        return ctx.editMessageText('Binding berubah. Buka ulang /setremind.');
      }
      const segments = [...draft.selected].sort();
      if (segments.length) {
        await settings().updateOne({ _id: draft.key }, { $set: {
          chat_id: draft.chatId, topic_id: draft.topicId, branch: current.branch, service_area: current.serviceArea,
          segments, updated_at: new Date(),
        } }, { upsert: true });
      } else {
        await settings().deleteOne({ _id: draft.key });
      }
      delete ctx.session.remind;
      return ctx.editMessageText(segments.length
        ? `✅ Pengingat tersimpan\nWilayah: ${current.serviceArea || current.branch}\n${segments.join(', ')}`
        : 'Pengingat untuk tujuan ini dihentikan.');
    }
    if (action === 'clear') draft.selected.clear();
    else if (action === 'previous') draft.page = Math.max(0, draft.page - 1);
    else if (action === 'next') draft.page = Math.min(Math.ceil(draft.options.length / PAGE_SIZE) - 1, draft.page + 1);
    else if (/^toggle-\d+$/.test(action)) {
      const segment = draft.options[Number(action.slice(7))];
      if (!segment) return;
      if (draft.selected.has(segment)) draft.selected.delete(segment);
      else draft.selected.add(segment);
    } else return;
    try { await ctx.editMessageText(...menu(draft)); }
    catch (error) {
      if (!error.response?.description?.startsWith('Bad Request: message is not modified')) throw error;
    }
  } finally {
    draft.busy = false;
  }
}

module.exports = { openRemind, handleRemindButton };
