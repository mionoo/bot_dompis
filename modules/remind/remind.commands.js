const { randomBytes } = require('node:crypto');
const { Markup } = require('telegraf');
const { resolveZone, normalize } = require('./remind.binding');
const { settings } = require('./remind.service');
const { segments, sortSegments } = require('./remind.segments');

const PAGE_SIZE = 8;
const TTL_MS = 15 * 60 * 1000;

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
  if (!draft.step) return ['Pilih cakupan pengingat', Markup.inlineKeyboard([
    [button('Per Branch', 'branch'), button('Per Service Area', 'area')],
  ])];
  const picking = draft.step !== 'segments';
  const rows = draft.options.slice(start, start + PAGE_SIZE).map((segment, index) => [
    picking ? button(segment, `pick-${start + index}`) : button(`${draft.selected.has(segment) ? '✅' : '⬜'} ${segment}`, `toggle-${start + index}`),
  ]);
  const navigation = [];
  if (draft.page > 0) navigation.push(button('‹ Sebelumnya', 'previous'));
  if (start + PAGE_SIZE < draft.options.length) navigation.push(button('Berikutnya ›', 'next'));
  if (navigation.length) rows.push(navigation);
  if (!picking) rows.push([button('Kosongkan', 'clear'), button('Simpan', 'save')]);
  rows.push([button('Mulai ulang', 'restart')]);
  if (picking) return [draft.step === 'branch' ? 'Pilih Branch' : 'Pilih Service Area', Markup.inlineKeyboard(rows)];
  const text = `🔔 Pilih segmen pengingat\nWilayah: ${draft.scope.label}\n` +
    `Terpilih: ${draft.selected.size}\nHalaman ${draft.page + 1}/${Math.ceil(draft.options.length / PAGE_SIZE)}`;
  return [text, Markup.inlineKeyboard(rows)];
}

async function openRemind(ctx, zone) {
  if (!['group', 'supergroup'].includes(ctx.chat?.type)) {
    return ctx.reply('Jalankan /setremind di grup atau topik tujuan pengingat.');
  }
  if (!await isAdmin(ctx)) return ctx.reply('Hanya admin grup yang bisa mengatur pengingat.');
  const chatId = String(ctx.chat.id);
  const topicId = topicOf(ctx.message);
  const scope = await resolveZone(zone);
  if (!scope) return ctx.reply('Belum ada workzone yang terpetakan ke ZONEBOT ini.');
  const key = JSON.stringify([zone, chatId, topicId]);
  const existing = await settings().findOne({ _id: key });
  const saved = sortSegments(existing?.segments || []);
  const draft = {
    key, chatId, topicId, scope, baseScope: scope, options: [], selection: {}, selected: new Set(saved), page: 0,
    token: randomBytes(8).toString('hex'), expiresAt: Date.now() + TTL_MS,
  };
  const [text, keyboard] = menu(draft);
  const message = await ctx.reply(text, {
    ...keyboard, ...(topicId ? { message_thread_id: Number(topicId) } : {}),
  });
  draft.messageId = message.message_id;
  (ctx.session ||= {}).remind = draft;
}

async function handleRemindButton(ctx, zone) {
  const [, token, action] = ctx.callbackQuery.data.split(':');
  const draft = ctx.session?.remind;
  const message = ctx.callbackQuery.message;
  if (!draft || draft.scope.zone !== zone || draft.token !== token || draft.expiresAt <= Date.now() ||
      draft.messageId !== message?.message_id || draft.topicId !== topicOf(message) ||
      draft.chatId !== String(ctx.chat?.id)) {
    return ctx.answerCbQuery('Menu ini sudah kedaluwarsa atau milik admin lain.');
  }
  if (draft.busy) return ctx.answerCbQuery('Tunggu proses sebelumnya.');
  draft.busy = true;
  try {
    await ctx.answerCbQuery();
    if (action === 'save' && draft.step === 'segments') {
      if (!await isAdmin(ctx)) return ctx.editMessageText('Hanya admin grup yang bisa menyimpan pengingat.');
      const current = await resolveZone(zone, draft.selection);
      if (!current) {
        delete ctx.session.remind;
        return ctx.editMessageText('Zona ini tidak memiliki workzone. Buka ulang /setremind setelah pemetaan diperbaiki.');
      }
      const segments = sortSegments([...draft.selected]);
      if (segments.length) {
        await settings().updateOne({ _id: draft.key }, { $set: {
          chat_id: draft.chatId, topic_id: draft.topicId, zone,
          ...draft.selection, segments, updated_at: new Date(),
        } }, { upsert: true });
      } else {
        await settings().deleteOne({ _id: draft.key });
      }
      delete ctx.session.remind;
      return ctx.editMessageText(segments.length
        ? `✅ Pengingat tersimpan\nWilayah: ${current.label}\n${segments.join(', ')}`
        : 'Pengingat untuk tujuan ini dihentikan.');
    }
    if (action === 'restart') {
      draft.step = null;
      draft.scope = draft.baseScope;
      draft.selection = {};
    } else if (!draft.step && ['branch', 'area'].includes(action)) {
      draft.mode = action;
      draft.step = 'branch';
      draft.options = draft.baseScope.branches;
      draft.page = 0;
    } else if (['branch', 'area'].includes(draft.step) && /^pick-\d+$/.test(action)) {
      const value = draft.options[Number(action.slice(5))];
      if (!value) return;
      if (draft.step === 'branch') {
        draft.selection = { branch: value, serviceArea: null };
        if (draft.mode === 'area') {
          draft.step = 'area';
          draft.options = [...new Set(draft.baseScope.groups
            .filter(group => normalize(group.BRANCH) === value)
            .map(group => normalize(group.SERVICE_AREA)).filter(area => area && area !== '-'))].sort();
        } else draft.step = 'segments';
      } else {
        draft.selection.serviceArea = value;
        draft.step = 'segments';
      }
      draft.page = 0;
      if (draft.step === 'segments') {
        draft.scope = await resolveZone(zone, draft.selection) || draft.baseScope;
        draft.options = segments;
      }
    } else if (action === 'clear' && draft.step === 'segments') draft.selected.clear();
    else if (action === 'previous') draft.page = Math.max(0, draft.page - 1);
    else if (action === 'next') draft.page = Math.min(Math.ceil(draft.options.length / PAGE_SIZE) - 1, draft.page + 1);
    else if (draft.step === 'segments' && /^toggle-\d+$/.test(action)) {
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
