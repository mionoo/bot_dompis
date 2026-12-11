// // ploting.analyzer.js


const moment = require("moment-timezone");
const {
  SEGMENT_PRIORITY,
  SLA_MAP,
  SLA_MAPS
} = require("../branch/branch.data");


function parseDate(input) {
  if (!input) return null;

  const parsed = moment.utc(input);

  if (!parsed.isValid()) {
    return null;
  }

  return parsed;
}


// ======================================================
// ACTIVE SLA
// ======================================================

function getActiveSla(seg, elapsedHours) {

  const config =
    SLA_MAPS[seg] || 24;


  // SLA biasa
  if (!Array.isArray(config)) {

    return {
      sla: config,
      stage: 1,
    };

  }


  // SLA bertingkat
  let stage = 1;

  for (
    let i = 0;
    i < config.length - 1;
    i++
  ) {

    if (elapsedHours >= config[i]) {
      stage = i + 2;
    }

  }


  return {
    sla: config[stage - 1],
    stage,
  };
}


// ======================================================
// ANALYZE
// ======================================================

function analyzePloting(tickets) {

  const grouped = {};

  const now = new Date();


  tickets.forEach((t) => {

    if (!t.HSA) {
      return;
    }


    const reported =
      parseDate(
        t.REPORTED_DATE
      );


    if (
      !reported ||
      isNaN(reported)
    ) {
      return;
    }


    // ================================================
    // ELAPSED
    // ================================================

    const elapsed =
      (now - reported) /
      3600000;


    // ================================================
    // SLA
    // ================================================

    const {
      sla,
      stage: slaStage,
    } = getActiveSla(
      t.SEGMEN,
      elapsed
    );


    // ================================================
    // REMAINING
    // ================================================

    const remaining =
      sla - elapsed;


    // ================================================
    // STATUS
    // ================================================

    let status = "SAFE";

    if (remaining <= 0) {

      status = "OVER SLA";

    } else if (remaining <= 1) {

      status = "CRITICAL";

    } else if (remaining <= 1.5) {

      status = "WARNING";

    }


    // ================================================
    // GROUP HSA
    // ================================================

    if (!grouped[t.HSA]) {
      grouped[t.HSA] = [];
    }


    grouped[t.HSA].push({
      ...t,

      elapsed,
      sla,
      slaStage,
      remaining,
      status,
    });

  });


  return grouped;
}


module.exports = {
  analyzePloting,
  getActiveSla,
};
