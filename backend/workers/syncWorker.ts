import { store } from '../core/store.ts';

export function getActiveSyncJobCount(): number {
  let count = 0;
  for (const job of store.mirahSyncJobs.values()) {
    if (job.running) count += 1;
  }
  return count;
}

export function stopAllSyncWorkers(): void {
  for (const timer of store.mirahSyncTimers.values()) {
    clearInterval(timer);
  }
  store.mirahSyncTimers.clear();
  for (const job of store.mirahSyncJobs.values()) {
    job.running = false;
  }
}
