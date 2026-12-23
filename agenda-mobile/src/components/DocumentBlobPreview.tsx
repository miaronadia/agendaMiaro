import { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Presentation,
} from 'lucide-react';
import { getDocumentBadgeMeta, resolveDocumentMimeType } from '../services/documentService';
import { formatBytesFr } from '../services/soundService';

interface DocumentBlobPreviewProps {
  id: string;
  blob?: Blob | null;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
}

export function DocumentBlobPreview({
  id,
  blob,
  fileName,
  mimeType,
  sizeBytes,
}: DocumentBlobPreviewProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [csvPreview, setCsvPreview] = useState<string | null>(null);
  const blobRef = useRef<Blob | null | undefined>(blob);
  blobRef.current = blob;

  const meta = getDocumentBadgeMeta(fileName, mimeType);
  const resolvedMime = resolveDocumentMimeType(fileName, mimeType);
  const displayName = fileName || `document.${meta.ext}`;

  useEffect(() => {
    const raw = blobRef.current;
    if (!raw) {
      setUrl(null);
      return;
    }
    const typedBlob = !raw.type ? new Blob([raw], { type: resolvedMime }) : raw;
    const objUrl = URL.createObjectURL(typedBlob);
    setUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [id, sizeBytes, resolvedMime]);

  useEffect(() => {
    if (!showPreview || !meta.canPreviewCsv || !blobRef.current) return;
    let cancelled = false;
    blobRef.current
      .text()
      .then((txt) => {
        if (cancelled) return;
        const lines = txt.split(/\r?\n/).slice(0, 40);
        setCsvPreview(lines.join('\n'));
      })
      .catch(() => {
        if (!cancelled) setCsvPreview('Aperçu CSV indisponible.');
      });
    return () => {
      cancelled = true;
    };
  }, [showPreview, meta.canPreviewCsv, id]);

  if (!url) return null;

  const Icon =
    meta.ext === 'csv' || meta.ext === 'xls' || meta.ext === 'xlsx'
      ? FileSpreadsheet
      : meta.ext === 'ppt' || meta.ext === 'pptx'
        ? Presentation
        : FileText;

  return (
    <div className="space-y-2 rounded-2xl border border-pink-100/90 bg-white/95 p-3 dark:border-pink-900/40 dark:bg-[#1B0D15]">
      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${meta.badgeClass}`}
          >
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}
              >
                {meta.label}
              </span>
              {sizeBytes !== undefined && (
                <span className="text-[10px] font-semibold text-[#8B6B79] dark:text-pink-200/70">
                  {formatBytesFr(sizeBytes)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs font-bold text-[#3D1828] dark:text-pink-50 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {displayName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(meta.canPreviewPdf || meta.canPreviewCsv) && (
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-pink-200 bg-[#FFF8FB] px-3 py-1 text-[11px] font-bold text-[#831843] hover:bg-pink-50 dark:border-pink-800 dark:bg-[#2C1623] dark:text-pink-200"
            >
              {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showPreview ? 'Masquer' : 'Aperçu'}
            </button>
          )}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-pink-200 bg-white px-3 py-1 text-[11px] font-bold text-[#6E2346] hover:bg-pink-50 dark:border-pink-800 dark:bg-[#2C1623] dark:text-pink-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Ouvrir
          </a>
          <a
            href={url}
            download={displayName}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-3 py-1 text-[11px] font-bold text-white shadow-sm hover:brightness-105"
          >
            <Download className="h-3.5 w-3.5" />
            Télécharger
          </a>
        </div>
      </div>

      {showPreview && meta.canPreviewPdf && (
        <iframe
          src={url}
          title={displayName}
          className="h-96 w-full rounded-xl border border-pink-100 bg-white dark:border-pink-900"
        />
      )}

      {showPreview && meta.canPreviewCsv && csvPreview !== null && (
        <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 text-[11px] font-mono text-[#1E293B] dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
          {csvPreview || '(Fichier CSV vide)'}
        </pre>
      )}
    </div>
  );
}
