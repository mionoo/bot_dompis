// dompis.js
const mongoose = require("mongoose");



const SegmentTicketsSchema = new mongoose.Schema(
  {
    region: String,
    witel: String,
    summary: String,
    perangkat: String,
    device_name: String,
    incident_domain: String,
    description_actual_solution: String,
    worklog_summary: String,
    last_update_worklog: mongoose.Schema.Types.Mixed,

    incident: {
      type: String,
      unique: true,
    },

    BRANCH: String,

    SERVICE_AREA: String,

    booking_date: Date,

    guarantee_status: String,

    jenis_tiket: String,

    reported_date: Date,

    service_no: String,

    service_type: String,

    status: String,

    workzone: String,
  },
  {
    timestamps: true,
  },
);

const SegmentTickets = mongoose.model("segment_tickets", SegmentTicketsSchema);



// ALL TICKETS
// =========================

const allTicketsSchema =
  new mongoose.Schema(
    {},
    {
      strict: false,
      collection: "piloting_tickets",
      timestamps: true,
    }
  );

const AllTickets =
  mongoose.models.all_tickets ||
  mongoose.model(
    "all_tickets",
    allTicketsSchema
  );


module.exports = {
  SegmentTickets,
  AllTickets
};
