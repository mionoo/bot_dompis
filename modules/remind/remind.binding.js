const { Idgrups, idgrupKawal, Idgrupb2b, IdgrupHD } = require('../../models/idgrupTelegram');
const { Groups } = require('../../models/group');

const normalize = value => String(value ?? '').trim().toUpperCase();
const zones = new Set(['Assist1', 'Assist2', 'Assist3', 'AssistSuramadu']);

async function resolveBinding(chatId, topicId, mapping) {
  const query = { ID_GRUP: chatId, STATUS: 'ACTIVE',
    ID_TOPIC_GRUP: topicId || { $in: [null, '', '0'] } };
  const bindings = await Promise.all([
    Idgrups.find({ ...query, TIPE_GRUP: { $in: ['ORDER', 'REPORT'] } }).lean(),
    idgrupKawal.find(query).lean(),
    Idgrupb2b.find(query).lean(),
    IdgrupHD.find(query).lean(),
  ]);
  return resolveScope(bindings.flat(), mapping || await Groups.find({}).lean());
}

function resolveScope(bindings, mapping) {
  const scopes = new Map();
  for (const binding of bindings) {
    const branch = normalize(binding.BRANCH);
    const area = normalize(binding.SERVICE_AREA);
    const serviceArea = area === '-' ? '' : area;
    if ((!branch || branch === '-') && !serviceArea) return null;
    scopes.set(JSON.stringify([branch, serviceArea]), { branch, serviceArea });
  }
  if (scopes.size !== 1) return null;
  const scope = scopes.values().next().value;
  const groups = mapping.filter(group =>
    (!scope.branch || scope.branch === '-' || normalize(group.BRANCH) === scope.branch) &&
    (!scope.serviceArea || normalize(group.SERVICE_AREA) === scope.serviceArea));
  const candidates = new Set(groups.map(group => group.ZONEBOT));
  const zone = candidates.values().next().value;
  if (candidates.size !== 1 || !zones.has(zone)) return null;
  const workzones = [...new Set(groups.map(group => group.WORKZONE?.trim()).filter(Boolean))];
  if (!workzones.length) return null;
  return { ...scope, zone, workzones };
}

module.exports = { resolveBinding, resolveScope, normalize };
