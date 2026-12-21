const moment = require('moment-timezone');
const { tickets, nonAnomaly } = require('../piloting/source');
const { dayBounds } = require('./wohi.logic');
function createWohiSource(collection) {
  return { async fetchToday(now) {
    const bounds = dayBounds(now);
    const date = text => moment.tz(text, 'YYYY-MM-DD HH:mm:ss', true, 'Asia/Jakarta').toDate();
    return (collection || tickets()).find({ ...nonAnomaly, reported_date: { $gte: date(bounds.start), $lt: date(bounds.end) } })
      .sort({ reported_date: 1, incident: 1 }).maxTimeMS(30000).toArray();
  } };
}
module.exports = { createWohiSource };
