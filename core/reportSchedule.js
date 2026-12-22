function planReports(date, ffgEnabled, wohiEnabled = false, gaulEnabled = false) {
  const hour = (date.getUTCHours() + 7) % 24;
  const minute = date.getUTCMinutes();
  const operational = (hour >= 8 && hour < 22) || minute === 0;
  return { scheduledAt: new Date(date), operational,
    label: hour >= 8 && hour < 22 ? 'SIANG' : 'MALAM',
    remindDue: operational && minute % 15 === 0,
    includeTTR: operational, includeGamas: operational && minute === 0,
    ffgActive: ffgEnabled, ffgHourly: ffgEnabled && minute === 0,
    gaulDue: gaulEnabled && minute === 0,
    wohiDue: wohiEnabled && minute === 0 && hour % 2 === 0 };
}
function createReportScheduler(deps, queue, logger = console) {
  async function runSchedulerJob(job) {
    const scheduledAt = job.scheduledAt || new Date();
    let operationalReady = false;
    let segmentReady = false;
    if (job.operational !== false) {
      try {
        await deps.segment();
        segmentReady = true;
        if (job.includeTTR) await deps.ttr();
        await deps.officer();
        await deps.ploting();
        await deps.b2b();
        await deps.hd();
        if (job.includeGamas) await deps.gamas();
        operationalReady = true;
      } catch (_) { logger.error(`❌ Scheduler ${job.label}: proses operasional gagal; laporan terpisah tetap diperiksa`); }
    }
    if (job.gaulDue) {
      try { await deps.gaul(scheduledAt); }
      catch (_) { logger.error('❌ Laporan GAUL gagal; periksa koneksi sumber'); }
    }
    if (segmentReady && job.remindDue && deps.remind) {
      try { await deps.remind(scheduledAt); }
      catch (_) { logger.error('❌ Pengingat segmen gagal; laporan lain tetap berjalan'); }
    }
    if (operationalReady) {
      try {
        await deps.clearSegment();
      } catch (_) { logger.error('❌ Pembersihan data operasional gagal'); }
    }
    for (const mode of ['active', 'hourly']) {
      if (!(mode === 'active' ? job.ffgActive : job.ffgHourly)) continue;
      try { await deps.ffg(mode, scheduledAt, { checkedAt: new Date() }); }
      catch (_) { logger.error(`❌ FFG ${mode} gagal pada scheduler`); }
    }
    if (job.wohiDue) {
      try {
        const midnightWib = (scheduledAt.getUTCHours() + 7) % 24 === 0 && scheduledAt.getUTCMinutes() === 0;
        // Previous instant selects the prior WIB day, including month/year boundaries.
        const reportDate = midnightWib ? new Date(scheduledAt.getTime() - 1) : scheduledAt;
        await deps.wohi(scheduledAt, { reportDate });
      }
      catch (_) { logger.error('❌ Laporan WO HI gagal; periksa koneksi/konfigurasi sumber'); }
    }
  }
  function requestSchedulerJob(job) {
    const planned = { ...job, scheduledAt: job.scheduledAt || new Date() };
    return queue.enqueue(`schedule:${planned.scheduledAt.toISOString()}`,
      `${planned.label} ${planned.scheduledAt.toISOString()}`, () => runSchedulerJob(planned));
  }
  return { requestSchedulerJob, runSchedulerJob: requestSchedulerJob };
}
module.exports = { planReports, createReportScheduler };
