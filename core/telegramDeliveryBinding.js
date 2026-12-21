const { createHash } = require('node:crypto');

const MAX_FAILURES = 5;
const SEND_METHOD = /^(send(Message|Photo|Document|Video|Audio|Animation|Voice|VideoNote|Sticker|MediaGroup|Location|Venue|Contact|Poll|Dice)|forwardMessages?|copyMessages?)$/;

function permanentFailure(error, chatId) {
  const { error_code: code, description = '', parameters } = error?.response || {};
  if (code === 400 && chatId.startsWith('-') &&
      Number.isSafeInteger(parameters?.migrate_to_chat_id) &&
      parameters.migrate_to_chat_id < 0 && String(parameters.migrate_to_chat_id) !== chatId) {
    return 'GROUP_MIGRATED';
  }
  if (code !== 403) return null;
  if (chatId.startsWith('-') && /^forbidden: bot was kicked from (the )?(group|supergroup|channel) chat$/i.test(description)) {
    return 'BOT_KICKED';
  }
  if (!chatId.startsWith('-') && /^forbidden: bot was blocked by the user$/i.test(description)) {
    return 'BOT_BLOCKED';
  }
  return null;
}

function createDeliveryGuard(botId, getCollection) {
  const pending = new Map();
  const resets = new Set();
  const wrapped = new WeakSet();

  function wrap(telegram) {
    if (wrapped.has(telegram)) return;
    wrapped.add(telegram);
    const callApi = telegram.callApi.bind(telegram);
    telegram.callApi = async (method, payload, ...options) => {
      const chatId = String(payload?.chat_id ?? '');
      if (!SEND_METHOD.test(method) || !/^-?[1-9]\d*$/.test(chatId)) {
        return callApi(method, payload, ...options);
      }
      const id = createHash('sha256').update(JSON.stringify([botId, chatId])).digest('hex');
      const previous = pending.get(id);
      const current = (async () => {
        if (previous) await previous.catch(() => {});
        const bindings = getCollection();
        const selector = { _id: id };
        const state = await bindings.findOne(selector);
        if (state?.removed_at) {
          const error = new Error('Telegram delivery binding removed');
          error.code = 'TELEGRAM_BINDING_REMOVED';
          throw error;
        }
        if (resets.has(id)) {
          await bindings.deleteOne({ ...selector, removed_at: { $exists: false } });
          resets.delete(id);
        }

        let result;
        try {
          result = await callApi(method, payload, ...options);
        } catch (error) {
          const reason = permanentFailure(error, chatId);
          if (reason) {
            try {
              await bindings.updateOne(selector, [
                { $set: { failure_count: { $cond: [
                  { $ifNull: ['$removed_at', false] }, '$$REMOVE',
                  { $add: [{ $ifNull: ['$failure_count', 0] }, 1] },
                ] } } },
                { $set: {
                  removed_at: { $cond: [
                    { $gte: ['$failure_count', MAX_FAILURES] }, '$$NOW',
                    { $ifNull: ['$removed_at', '$$REMOVE'] },
                  ] },
                  reason: { $ifNull: ['$reason', reason] },
                  failure_count: { $cond: [
                    { $gte: ['$failure_count', MAX_FAILURES] }, '$$REMOVE', '$failure_count',
                  ] },
                } },
              ], { upsert: true });
            } catch {
              console.warn('Gagal menyimpan penghitung kegagalan Telegram');
            }
          }
          throw error;
        }

        if (state) {
          // Telegram already accepted this send. Do not retry it if MongoDB fails.
          resets.add(id);
          try {
            await bindings.deleteOne({ ...selector, removed_at: { $exists: false } });
            resets.delete(id);
          } catch {
            console.warn('Gagal mereset penghitung pengiriman Telegram');
          }
        }
        return result;
      })();
      pending.set(id, current);
      try {
        return await current;
      } finally {
        if (pending.get(id) === current) pending.delete(id);
      }
    };
  }

  return wrap;
}

module.exports = { createDeliveryGuard, permanentFailure };
