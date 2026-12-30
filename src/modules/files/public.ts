// The files surface: the module, what the quotas module recounts with, and
// the orphan sweep.
// Everything else in this folder is private.

export { inUse, keyUnknown, notAFile } from "./files.errors";
export type { FilesMongo } from "./models";
export { filesMongo } from "./models";
export { filesModule } from "./module";
export {
  type ExtractionQueue,
  type FileScan,
  isBlockedScan,
  mayOpenScanned,
  type PdfText,
  type RenditionsQueue,
  renditionKindOf,
  type ScansQueue,
} from "./rules";
export type { AiAnnounce, AiQueue, AiSettingsOf } from "./rules/ai.rules";
export type {
  SweepBucket,
  SweepOptions,
  SweepReport,
} from "./services";
export {
  accounted,
  addFile,
  aiHandler,
  extractionHandler,
  fileReader,
  largestFiles,
  MAX_LARGEST,
  MAX_REQUEUES,
  markExtractionFailed,
  markRenditionsFailed,
  ORPHAN_MARGIN_MS,
  type RetentionOptions,
  type RetentionReport,
  recountStorage,
  releaseBlobs,
  renditionsHandler,
  requeueStuck,
  retainAll,
  retainVersions,
  SCAN_JOB_TIMEOUT_MS,
  type ScanWorkDeps,
  STUCK_AFTER_MS,
  scanHandler,
  sweepAll,
  sweepWorkspace,
} from "./services";
export { heldByKey } from "./services/access.service";
export { readInsights } from "./services/ai.store.service";
export { enqueueAi } from "./services/enqueue.service";
export {
  blockedKeys,
  enqueueScan,
  mayOpenBlob,
  rememberScan,
  scansOf,
} from "./services/scan.service";
export { readPassages } from "./services/texts.read.service";
export { fileOf, isQuotaExceeded, recordFileAdd } from "./utils";
export { readPdfText } from "./utils/pdf.utils";
export {
  insightHitsStage,
  passageOf,
  textHitsStage,
} from "./utils/text.search.utils";
