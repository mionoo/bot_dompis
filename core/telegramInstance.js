//telegramInstance.js

const { Telegraf } = require('telegraf');
const { database } = require('../modules/piloting/source');
const { createDeliveryGuard } = require('./telegramDeliveryBinding');

function createBot(token, zone) {
  const bot = new Telegraf(token);
  const botId = /^(\d+):/.exec(token || '')?.[1] || zone;
  const wrap = createDeliveryGuard(botId, () => database().collection('telegram_delivery_bindings'));
  wrap(bot.telegram);
  bot.use((ctx, next) => {
    // Observe Telegram's API response even when the incoming update is a webhook.
    ctx.telegram.webhookReply = false;
    wrap(ctx.telegram);
    return next();
  });
  return bot;
}

const Assist1 = createBot(process.env.Assist1_TOKEN, 'Assist1');
const Assist2 = createBot(process.env.Assist2_TOKEN, 'Assist2');
const Assist3 = createBot(process.env.Assist3_TOKEN, 'Assist3');
const AssistSuramadu = createBot(process.env.Assist_SuraMadu_TOKEN, 'AssistSuramadu');

module.exports = { Assist1, Assist2, Assist3, AssistSuramadu };
