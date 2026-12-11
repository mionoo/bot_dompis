// modules/segmentasiTiket/segmentasi.clear.js

const {
  SegmentTickets,
} = require("../../models/dompis");

// =========================
// CLEAR SEGMENT TICKETS
// =========================

async function clearSegmentTickets() {
  try {
    const result =
      await SegmentTickets.deleteMany({});

    console.log(
      `🗑️ ${result.deletedCount} data segment_tickets dihapus`
    );
  } catch (err) {
    console.log(
      "❌ Gagal hapus segment_tickets:",
      err.message
    );
  }
}

// Ticket source is permanent. Only derived report data may be cleared.
module.exports = { clearSegmentTickets };
