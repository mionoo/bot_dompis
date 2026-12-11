const { cariGroups } = require('../../models/group')
const { Idgrups , cariidgroup, idgrupKawal} = require('../../models/idgrupTelegram')


async function findGroupByWorkzone(workzone) {
  return cariGroups({ WORKZONE: workzone })
}


async function findIdGroupBySA(serviceArea) {
  return cariidgroup({SERVICE_AREA: serviceArea})
}

async function findGrupOrder() {
  return await cariidgroup({
    TIPE_GRUP: 'ORDER',
    SERVICE_AREA: {
      $exists: true,
      $nin: ['', null]
    }
  });
}

async function findGrupReport() {
  return await cariidgroup({
    TIPE_GRUP: 'REPORT',
    SERVICE_AREA: {
      $exists: true,
      $nin: ['', null]
    }
  });
}



async function saveIdGroup(data) {
  return await Idgrups.findOneAndUpdate(
    {
      ID_GRUP: data.ID_GRUP,
      ID_TOPIC_GRUP: data.ID_TOPIC_GRUP
    },
    data,
    {
      upsert: true,
      new: true
    }
  )
}


async function saveIdGroupKAWAL(data) {
  return await idgrupKawal.findOneAndUpdate(
    {
      ID_GRUP: data.ID_GRUP,
      ID_TOPIC_GRUP: data.ID_TOPIC_GRUP
    },
    data,
    {
      upsert: true,
      new: true
    }
  )
}





module.exports = { 
  findGroupByWorkzone, 
  saveIdGroup, 
  findGrupOrder,
  findIdGroupBySA,
  // findGroupOrder,
  // findGroupReport,
  findGrupReport,
  saveIdGroupKAWAL,

}
