const { Groups } = require('../../models/group');

const normalize = value => String(value ?? '').trim().toUpperCase();
const zones = new Set(['Assist1', 'Assist2', 'Assist3', 'AssistSuramadu']);

function resolveScope(zone, mapping, selection = {}) {
  if (!zones.has(zone)) return null;
  const elsewhere = new Set(mapping.filter(group => group.ZONEBOT !== zone)
    .map(group => group.WORKZONE?.trim()).filter(Boolean));
  const groups = mapping.filter(group => group.ZONEBOT === zone &&
    group.WORKZONE?.trim() && !elsewhere.has(group.WORKZONE.trim()) &&
    (!selection.branch || normalize(group.BRANCH) === selection.branch) &&
    (!selection.serviceArea || normalize(group.SERVICE_AREA) === selection.serviceArea));
  if (!groups.length) return null;
  const workzones = [...new Set(groups.map(group => group.WORKZONE.trim()))];
  const branches = [...new Set(groups.map(group => normalize(group.BRANCH)).filter(Boolean))].sort();
  return { zone, workzones, groups, branches, label: selection.serviceArea || branches.join(', ') || zone };
}

async function resolveZone(zone, selection) {
  return resolveScope(zone, await Groups.find({}).select('ZONEBOT WORKZONE BRANCH SERVICE_AREA').lean(), selection);
}

module.exports = { resolveZone, resolveScope, normalize };
