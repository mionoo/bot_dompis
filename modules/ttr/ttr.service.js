//ttr.service.js

const { analyzeTTR } = require("./ttr.analyzer");
const { buildTTRMessage } = require("./ttr.formatter");
const { findGrupOrder } = require("../group/group.service");
const { sendGlobal, delay} = require("../../core/globalSender");
const { dariSACariZONEBOT } = require("./ttr.db");
const { fetchTicketsByServiceAreas } = require("./ttr.mongo");

async function runTTR(ctx) {
  try {
    const groups = await findGrupOrder();

    if (!groups.length) {
      console.log("❌ Tidak ada grup");
      return;
    }

    // ambil semua SA unik
    const serviceAreas = [
      ...new Set(
        groups.map((g) =>
          (g.SERVICE_AREA || "").toUpperCase().trim()
        )
      ),
    ];

    console.log("SERVICE AREAS:", serviceAreas);

    // 🔥 ambil tiket dari Mongo
    const tickets =
      await fetchTicketsByServiceAreas(serviceAreas);

    console.log(`✅ Total tiket: ${tickets.length}`);

    const grouped = analyzeTTR(tickets);

    for (const group of groups) {
      const serviceArea =
        (group.SERVICE_AREA || "")
          .toUpperCase()
          .trim();

      const list = grouped[serviceArea];

      if (!list || !list.length) {
        console.log(
          `❌ Tidak ada tiket untuk ${serviceArea}`
        );
        continue;
      }

      const zone =
        await dariSACariZONEBOT(serviceArea);

      console.log(
        `✅ ${list.length} tiket untuk ${serviceArea}`
      );

      const message =
        buildTTRMessage(serviceArea, list);
	//console.log(message);
      await sendGlobal({
         zone: zone,
         chatId: group.ID_GRUP,
         message: message,
         topic: group.ID_TOPIC_GRUP,
       });
       await delay(500);
    }


  } catch (err) {
    console.error("❌ runTTR error:", err);
  }
}




module.exports = { runTTR };
