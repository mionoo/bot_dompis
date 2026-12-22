const { Groups } = require('../../models/group');

const normalize = value => String(value ?? '').trim().toUpperCase();
const zones = new Set(['Assist1', 'Assist2', 'Assist3', 'AssistSuramadu']);

function resolveScope(zone, mapping) {
  if (!zones.has(zone)) return null;
  const elsewhere = new Set(mapping.filter(group => group.ZONEBOT !== zone)
    .map(group => group.WORKZONE?.trim()).filter(Boolean));
  const groups = mapping.filter(group => group.ZONEBOT === zone &&
    group.WORKZONE?.trim() && !elsewhere.has(group.WORKZONE.trim()));
  if (!groups.length) return null;
  const workzones = [...new Set(groups.map(group => group.WORKZONE.trim()))];
  const branches = [...new Set(groups.map(group => normalize(group.BRANCH)).filter(Boolean))].sort();
  return { zone, workzones, label: branches.join(', ') || zone };
}

async function resolveZone(zone) {
  return resolveScope(zone, await Groups.find({}).select('ZONEBOT WORKZONE BRANCH').lean());
}

module.exports = { resolveZone, resolveScope, normalize };
