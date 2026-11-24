export type StudioToolId =
  | "media-converter"
  | "image-converter"
  | "bg-remover"
  | "pdf-editor"
  | "gif-studio";

export type QueueStatus =
  | "queued"
  | "processing"
  | "completed"
  | "cancelled"
  | "error";

export interface QueueItem<TMeta = Record<string, unknown>> {
  id: string;
  file: File;
  inputUrl?: string;
  inputSize: number;
  sourceFormat: string;
  targetFormat: string;
  status: QueueStatus;
  progress: number; // 0 to 100
  statusText?: string;
  outputBlob?: Blob;
  outputUrl?: string;
  outputSize?: number;
  outputFilename?: string;
  errorMessage?: string;
  meta?: TMeta;
}

export interface ToolNavMeta {
  id: StudioToolId;
  name: string;
  shortName: string;
  tagline: string;
  badge: string;
  shortcut: string;
  accentFrom: string;
  accentTo: string;
}
