export type SupportedDocumentExt =
  | 'pdf'
  | 'doc'
  | 'docx'
  | 'ppt'
  | 'pptx'
  | 'csv'
  | 'xls'
  | 'xlsx';

export const DOCUMENT_ACCEPT_ATTR =
  '.pdf,.doc,.docx,.ppt,.pptx,.csv,.xls,.xlsx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const EXT_MIME_MAP: Record<SupportedDocumentExt, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv;charset=utf-8',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const EXT_LABELS: Record<SupportedDocumentExt, string> = {
  pdf: 'PDF',
  doc: 'DOC',
  docx: 'DOCX',
  ppt: 'PPT',
  pptx: 'PPTX',
  csv: 'CSV',
  xls: 'XLS',
  xlsx: 'XLSX',
};

export function getDocumentExtension(fileName?: string | null, mimeType?: string | null): string {
  const lowerName = (fileName || '').toLowerCase().trim();
  const dotIdx = lowerName.lastIndexOf('.');
  if (dotIdx !== -1 && dotIdx < lowerName.length - 1) {
    return lowerName.slice(dotIdx + 1);
  }
  const mt = (mimeType || '').toLowerCase();
  if (mt.includes('pdf')) return 'pdf';
  if (mt.includes('wordprocessingml')) return 'docx';
  if (mt.includes('msword')) return 'doc';
  if (mt.includes('presentationml')) return 'pptx';
  if (mt.includes('ms-powerpoint')) return 'ppt';
  if (mt.includes('spreadsheetml')) return 'xlsx';
  if (mt.includes('ms-excel')) return 'xls';
  if (mt.includes('csv')) return 'csv';
  return 'doc';
}

export function isSupportedDocumentFile(file: { name?: string; type?: string }): boolean {
  const ext = getDocumentExtension(file.name, file.type);
  return Object.prototype.hasOwnProperty.call(EXT_MIME_MAP, ext);
}

export function resolveDocumentMimeType(fileName?: string | null, mimeType?: string | null): string {
  if (mimeType && mimeType.trim().length > 0) return mimeType;
  const ext = getDocumentExtension(fileName, mimeType) as SupportedDocumentExt;
  return EXT_MIME_MAP[ext] || 'application/octet-stream';
}

export function getDocumentBadgeMeta(fileName?: string | null, mimeType?: string | null): {
  ext: string;
  label: string;
  badgeClass: string;
  canPreviewPdf: boolean;
  canPreviewCsv: boolean;
} {
  const ext = getDocumentExtension(fileName, mimeType);
  const label = EXT_LABELS[ext as SupportedDocumentExt] || ext.toUpperCase();

  let badgeClass =
    'bg-pink-100 text-[#9D174D] border-pink-200 dark:bg-pink-950/70 dark:text-pink-200 dark:border-pink-800';
  if (ext === 'pdf') {
    badgeClass =
      'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-800';
  } else if (ext === 'doc' || ext === 'docx') {
    badgeClass =
      'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-800';
  } else if (ext === 'ppt' || ext === 'pptx') {
    badgeClass =
      'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/70 dark:text-orange-200 dark:border-orange-800';
  } else if (ext === 'csv' || ext === 'xls' || ext === 'xlsx') {
    badgeClass =
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800';
  }

  return {
    ext,
    label,
    badgeClass,
    canPreviewPdf: ext === 'pdf',
    canPreviewCsv: ext === 'csv',
  };
}
