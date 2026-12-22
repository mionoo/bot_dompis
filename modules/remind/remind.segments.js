const { SEGMENT_PRIORITY } = require('../branch/branch.data');

const segments = Object.keys(SEGMENT_PRIORITY).sort(
  (a, b) => SEGMENT_PRIORITY[a] - SEGMENT_PRIORITY[b],
);
const ranks = new Map(segments.map((segment, index) => [segment, index]));
const rank = segment => ranks.get(segment) ?? Number.MAX_SAFE_INTEGER;
const sortSegments = selected => segments.filter(segment => selected.includes(segment));

module.exports = { segments, rank, sortSegments };
