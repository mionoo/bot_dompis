// ploting.mongo.js

const { SegmentTickets } = require("../../models/dompis");

async function fetchTicketsByServiceAreas(serviceAreas = []) {
  try {
    if (!serviceAreas.length) return [];

    // Ambil semua tiket
    const tickets = await SegmentTickets.find({
      SERVICE_AREA: {
        $in: serviceAreas,
      },
      status: {
        $in: ["OPEN", "ANALYSIS", "BACKEND", "DRAFT", "PENDING", "RESOLVED"],
      },
    }).lean();

    console.log("TOTAL TICKETS:", tickets.length);

    if (!tickets.length) return [];

    return tickets.map((t) => {
      return {
        TIKET: t.incident || "-",

        REPORTED_DATE: t.reported_date || null,

        STO: t.workzone || "-",

        ND: t.service_no || "-",

        SERVICE_TYPE: t.jenis_tiket || "-",

        BOOKING_DATE: t.booking_date || null,

        UMUR: "",

        SEGMEN: mappingSegmen(t),

        STATUS_FFG: t.guarantee_status || "",

        DURASI: "",

        HSA: (t.SERVICE_AREA || "").toUpperCase(),

        branchArea: t.BRANCH || "",
      };
    });

    
  } catch (err) {
    console.error("❌ fetchTicketsByServiceAreas:", err);
    return [];
  }
}

function mappingSegmen(t) {
  return t.jenis_tiket || "-";
}

module.exports = {
  fetchTicketsByServiceAreas,
};
