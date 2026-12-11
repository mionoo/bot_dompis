// //ploting.db.js

const { Nakers } = require("../../models/users");

const { Groups } = require("../../models/group");

const { Idgrups } = require("../../models/idgrupTelegram");

// ======================================================
// NIK → NAKER
// ======================================================

async function cariNakerDariNIK(nik) {
  return await Nakers.findOne({ NIK: nik }).lean();
}

// ======================================================
// WORKZONE → SA
// ======================================================

async function dariWorkZoneCariSA(workzone) {
  return await Groups.findOne({ WORKZONE: workzone }).lean();
}

// ======================================================
// SA → GRUP
// ======================================================

async function dariSAcariIdGrup(sa) {
  return await Idgrups.findOne({
    SERVICE_AREA: sa,
  }).lean();
}

// ======================================================
// SA → BOT
// ======================================================

async function dariSACariZONEBOT(SA) {
  const data = await Groups.findOne({
    SERVICE_AREA: SA,
  }).lean();

  return data ? data.ZONEBOT : null;
}

// ======================================================
// SA → MULTIPLE GROUP
// ======================================================

async function cariGrupDariSA(sa, type) {
  return await Idgrups.find({
    SERVICE_AREA: sa,
    TIPE_GRUP: type,
    STATUS: "ACTIVE",
  }).lean();
}

module.exports = {
  cariNakerDariNIK,
  dariWorkZoneCariSA,
  dariSAcariIdGrup,
  cariGrupDariSA,
  dariSACariZONEBOT,
};
