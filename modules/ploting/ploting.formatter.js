// // ploting.formatter.js


const moment = require("moment-timezone");

const {
  SEGMENT_PRIORITY,
} = require("../branch/branch.data");


// =========================
// FORMAT SISA WAKTU
// =========================

function formatRemainingTime(decimalHours) {
  const totalMinutes =
    Math.floor(decimalHours * 60);

  const sign =
    totalMinutes < 0 ? "-" : "";

  const absMinutes =
    Math.abs(totalMinutes);

  const hours =
    Math.floor(absMinutes / 60);

  const minutes =
    absMinutes % 60;

  return (
    sign +
    hours +
    ":" +
    (minutes < 10 ? "0" + minutes : minutes)
  );
}


// =========================
// FORMAT DATE
// =========================

function formatDate(date) {
  if (!date) return "-";

  return moment
    .utc(date)
    .tz("Asia/Jakarta")
    .format("DD/MM/YYYY HH:mm");
}


// =========================
// SEGMENT PRIORITY
// =========================

function getSegmentPriority(segment) {
  return SEGMENT_PRIORITY[segment] || 999;
}


// =========================
// BUILD MESSAGE
// =========================

function buildMessagePloting(hsa, list) {

  let msg =
    `📍 <b>HSA: ${hsa}</b>\n` +
    `Total Tiket Belum Terplot: <b>${list.length}</b>\n\n`;


  // =========================
  // GROUP SEGMENT
  // =========================

  const grouped = {};

  list.forEach((t) => {

    const seg = t.SEGMEN;

    if (!grouped[seg]) {
      grouped[seg] = [];
    }

    grouped[seg].push(t);
  });


  // =========================
  // SORT SEGMENT
  // =========================

  Object.keys(grouped)
    .sort(
      (a, b) =>
        getSegmentPriority(a) -
        getSegmentPriority(b)
    )
    .forEach((seg) => {

      const tickets = grouped[seg];


      // =========================
      // SORT SISA SLA
      // =========================

      tickets.sort(
        (a, b) =>
          a.remaining - b.remaining
      );


      // =========================
      // SLA
      // =========================

      const sla =
        tickets[0]?.sla || "-";

      const slaStage =
        tickets[0]?.slaStage || 1;


      msg +=
        `📌 <b>${seg}</b> (` +
        `${tickets.length} Tiket | ` +
        `SLA ${sla}H`;

      if (slaStage > 1) {
        msg += ` | STAGE ${slaStage}`;
      }

      msg += `)\n`;


      // =========================
      // TICKET
      // =========================

      tickets.forEach((t, i) => {

        let icon = "🟢";

        if (t.status === "WARNING") {
          icon = "🟡";
        }

        if (t.status === "CRITICAL") {
          icon = "🟠";
        }

        if (t.status === "OVER SLA") {
          icon = "🔴";
        }


        let extra = "";


        // BOOKING DATE

        if (t.BOOKING_DATE) {
          extra +=
            ` | ${formatDate(t.BOOKING_DATE)}`;
        }


        // FFG

        if (t.STATUS_FFG === "GUARANTEE") {
          extra += " | FFG";
        }


        // DEADLINE

        if (t.deadline) {
          extra +=
            ` | ${t.deadline}`;
        }


        msg +=
          `${icon} ${i + 1}. ` +
          `<code>${t.TIKET}</code> | ` +
          `Sisa: ` +
          `${formatRemainingTime(t.remaining)} | ` +
          `${t.STO}` +
          `${extra}\n`;
      });


      msg += "\n";
    });


  msg +=
    "━━━━━━━━━━━━━━━━━━\n";

  msg +=
    "⚠️ Segera lakukan ploting teknisi.\n\n";

  return msg;
}


module.exports = {
  buildMessagePloting,
};
