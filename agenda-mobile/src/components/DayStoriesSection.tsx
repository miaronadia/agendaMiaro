import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  FileText,
  Film,
  Image as ImageIcon,
  MessageSquareText,
  Music,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  DOCUMENT_ACCEPT_ATTR,
  isSupportedDocumentFile,
  resolveDocumentMimeType,
} from '../services/documentService';
import {
  addStoryItem,
  deleteStoryItem,
  listStoriesByDate,
  updateStoryItem,
} from '../services/storyStore';
import { formatBytesFr } from '../services/soundService';
import type { AgendaStoryItem, StoryMediaKind } from '../types/agenda';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { DocumentBlobPreview } from './DocumentBlobPreview';
import { VoiceRecorderButton } from './VoiceRecorderButton';

interface DayStoriesSectionProps {
  dateIso: string;
  refreshToken?: number;
  onChanged?: () => void;
  onError?: (msg: string) => void;
  onStatus?: (msg: string) => void;
}

function BlobMediaPreview({ item }: { item: AgendaStoryItem }) {
  const [url, setUrl] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const blobRef = useRef<Blob | null | undefined>(item.blob);
  blobRef.current = item.blob;

  useEffect(() => {
    setMediaError(null);
    const rawBlob = blobRef.current;
    if (!rawBlob) {
      setUrl(null);
      return;
    }
    const playableBlob =
      !rawBlob.type && item.mime_type
        ? new Blob([rawBlob], { type: item.mime_type })
        : rawBlob;
    const objUrl = URL.createObjectURL(playableBlob);
    setUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [item.id, item.size_bytes, item.mime_type]);

  if (!url) return null;

  if (mediaError) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs font-semibold text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200 break-words">
        {mediaError}
      </div>
    );
  }

  if (item.kind === 'document') {
    return (
      <DocumentBlobPreview
        id={item.id}
        blob={item.blob}
        fileName={item.file_name}
        mimeType={item.mime_type}
        sizeBytes={item.size_bytes}
      />
    );
  }
  if (item.kind === 'image') {
    return (
      <img
        src={url}
        alt={item.caption || item.file_name || 'Image story'}
        onError={() => setMediaError("Impossible d'afficher cette image.")}
        className="max-h-96 w-full rounded-2xl object-contain bg-pink-50/70 dark:bg-[#160A11]"
      />
    );
  }
  if (item.kind === 'video') {
    return (
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        onError={() =>
          setMediaError("Format vidéo non pris en charge par ce navigateur.")
        }
        className="max-h-96 w-full rounded-2xl bg-black"
      />
    );
  }
  return (
    <audio
      src={url}
      controls
      preload="metadata"
      onError={() =>
        setMediaError("Format audio non pris en charge par ce navigateur.")
      }
      className="w-full max-w-full"
    />
  );
}

function kindLabel(kind: StoryMediaKind): string {
  switch (kind) {
    case 'text':
      return 'Texte';
    case 'image':
      return 'Image';
    case 'video':
      return 'Vidéo';
    case 'audio':
      return 'Chanson / Audio';
    case 'voice':
      return 'Message vocal';
    case 'document':
      return 'Document';
  }
}

export function DayStoriesSection({
  dateIso,
  refreshToken = 0,
  onChanged,
  onError,
  onStatus,
}: DayStoriesSectionProps) {
  const [items, setItems] = useState<AgendaStoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newText, setNewText] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editCaptionDraft, setEditCaptionDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const onErrorRef = useRef(onError);
  const onStatusRef = useRef(onStatus);
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onErrorRef.current = onError;
    onStatusRef.current = onStatus;
    onChangedRef.current = onChanged;
  });

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  const loadStories = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const list = await listStoriesByDate(dateIso);
      setItems((prev) => {
        const prevById = new Map(prev.map((p) => [p.id, p]));
        return list.map((nextItem) => {
          const old = prevById.get(nextItem.id);
          // Conserver la même référence Blob si la taille et le MIME n'ont pas changé
          // afin de ne pas interrompre la lecture audio/vidéo en cours
          if (
            old &&
            old.blob &&
            nextItem.blob &&
            old.size_bytes === nextItem.size_bytes &&
            old.mime_type === nextItem.mime_type
          ) {
            return { ...nextItem, blob: old.blob };
          }
          return nextItem;
        });
      });
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Erreur chargement stories.');
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [dateIso]);

  useEffect(() => {
    void loadStories(true);
    setEditingId(null);
    setConfirmDeleteId(null);
  }, [loadStories, refreshToken]);

  const handleAddTextStory = async () => {
    const clean = newText.trim();
    if (!clean) return;
    setSaving(true);
    try {
      await addStoryItem({ date: dateIso, kind: 'text', text: clean });
      setNewText('');
      await loadStories(false);
      onChangedRef.current?.();
      onStatusRef.current?.('Story texte ajoutée et enregistrée hors ligne.');
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Impossible d’ajouter cette story.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadMedia = async (
    kind: 'image' | 'video' | 'audio' | 'document',
    file: File | undefined,
  ) => {
    if (!file) return;
    if (kind === 'document' && !isSupportedDocumentFile(file)) {
      onErrorRef.current?.(
        'Format non pris en charge. Utilise un fichier PDF, DOC, DOCX, PPT, PPTX, CSV, XLS ou XLSX.',
      );
      return;
    }
    setSaving(true);
    try {
      const mimeType =
        kind === 'document' ? resolveDocumentMimeType(file.name, file.type) : file.type;
      await addStoryItem({
        date: dateIso,
        kind,
        blob: file,
        file_name: file.name,
        mime_type: mimeType,
        caption: file.name.replace(/\.[^.]+$/, ''),
      });
      await loadStories(false);
      onChangedRef.current?.();
      onStatusRef.current?.(`${kindLabel(kind)} ajouté(e) à la story du jour.`);
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Erreur ajout média.');
    } finally {
      setSaving(false);
    }
  };

  const handleVoiceRecorded = async (blob: Blob, durationSec: number, mimeType: string) => {
    setSaving(true);
    try {
      const stamp = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      await addStoryItem({
        date: dateIso,
        kind: 'voice',
        blob,
        mime_type: mimeType,
        duration_sec: durationSec,
        caption: `Message vocal (${stamp})`,
      });
      await loadStories(false);
      onChangedRef.current?.();
      onStatusRef.current?.('Message vocal enregistré dans la story.');
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Erreur sauvegarde vocal.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (item: AgendaStoryItem) => {
    try {
      if (item.kind === 'text') {
        await updateStoryItem(item.id, { text: editDraft });
      } else {
        await updateStoryItem(item.id, { caption: editCaptionDraft, text: editDraft });
      }
      setEditingId(null);
      await loadStories(false);
      onChangedRef.current?.();
      onStatusRef.current?.('Story mise à jour.');
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Erreur modification story.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteStoryItem(id);
      setConfirmDeleteId(null);
      await loadStories(false);
      onChangedRef.current?.();
      onStatusRef.current?.('Story supprimée.');
    } catch (err) {
      onErrorRef.current?.(err instanceof Error ? err.message : 'Erreur suppression story.');
    }
  };

  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-extrabold uppercase tracking-wider text-[#BE185D] dark:text-pink-300">
          Story du jour ({items.length})
        </p>
        <span className="text-[11px] font-semibold text-[#8B6B79] dark:text-pink-200/70">
          Texte, images, vidéos, audio, vocaux &amp; documents
        </span>
      </div>

      {/* Inputs fichiers cachés */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleUploadMedia('image', f);
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleUploadMedia('video', f);
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleUploadMedia('audio', f);
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        accept={DOCUMENT_ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleUploadMedia('document', f);
        }}
      />

      {/* Zone de création */}
      <div className="agenda-subcard p-3 space-y-2.5">
        <AutoResizeTextarea
          minRows={2}
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="Ajouter un moment, une pensée ou une légende à ta story..."
          className="w-full rounded-2xl border border-pink-200/80 bg-white/95 px-3 py-2 text-xs font-medium text-[#3D1828] placeholder:text-[#A38492] focus:border-pink-500 focus:outline-none dark:border-pink-900/50 dark:bg-[#1B0D15] dark:text-pink-50"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving || !newText.trim()}
            onClick={handleAddTextStory}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-gradient-to-r from-[#FF639B] to-[#DB2777] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Ajouter texte
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200 bg-white px-3 py-1.5 text-xs font-bold text-[#6E2346] hover:bg-pink-50 dark:border-pink-800 dark:bg-[#24111C] dark:text-pink-100"
          >
            <ImageIcon className="h-3.5 w-3.5 text-pink-600" />
            Image
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => videoInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200 bg-white px-3 py-1.5 text-xs font-bold text-[#6E2346] hover:bg-pink-50 dark:border-pink-800 dark:bg-[#24111C] dark:text-pink-100"
          >
            <Film className="h-3.5 w-3.5 text-violet-600" />
            Vidéo
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => audioInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200 bg-white px-3 py-1.5 text-xs font-bold text-[#6E2346] hover:bg-pink-50 dark:border-pink-800 dark:bg-[#24111C] dark:text-pink-100"
          >
            <Music className="h-3.5 w-3.5 text-amber-600" />
            Chanson / Audio
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => docInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-pink-200 bg-white px-3 py-1.5 text-xs font-bold text-[#6E2346] hover:bg-pink-50 dark:border-pink-800 dark:bg-[#24111C] dark:text-pink-100"
            title="Ajouter un PDF, DOC, DOCX, PPTX, CSV ou XLSX"
          >
            <FileText className="h-3.5 w-3.5 text-sky-600" />
            Document
          </button>
          <VoiceRecorderButton onRecorded={handleVoiceRecorded} compact label="Vocal micro" />
        </div>
      </div>

      {/* Liste des stories de la date */}
      {loading ? (
        <p className="text-xs text-[#8B6B79] dark:text-pink-200/70">Chargement des stories...</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-[#8B6B79] dark:text-pink-200/70">
          Aucune story enregistrée pour ce jour.
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const isEditing = editingId === item.id;
            const timeStr = new Date(item.created_at).toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <div
                key={item.id}
                className="agenda-subcard p-3 space-y-2 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-full bg-[#FFE4F0] px-2.5 py-0.5 font-extrabold text-[#9D174D] dark:bg-pink-950/70 dark:text-pink-200">
                      {kindLabel(item.kind)}
                    </span>
                    <span className="font-semibold text-[#8B6B79] dark:text-pink-200/70">
                      {timeStr}
                      {item.size_bytes ? ` • ${formatBytesFr(item.size_bytes)}` : ''}
                      {item.duration_sec ? ` • ${item.duration_sec}s` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditDraft(item.text || '');
                          setEditCaptionDraft(item.caption || '');
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#831843] hover:bg-pink-100 dark:text-pink-200 dark:hover:bg-pink-950"
                        title="Modifier"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {confirmDeleteId === item.id ? (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white"
                        >
                          Supprimer
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-full border border-pink-200 px-2 py-1 text-[10px] font-bold text-[#6E2346] dark:border-pink-800 dark:text-pink-200"
                        >
                          Non
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#9D7888] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                        title="Supprimer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {item.kind !== 'text' && <BlobMediaPreview item={item} />}

                {isEditing ? (
                  <div className="space-y-2">
                    {item.kind !== 'text' && (
                      <AutoResizeTextarea
                        minRows={1}
                        value={editCaptionDraft}
                        onChange={(e) => setEditCaptionDraft(e.target.value)}
                        placeholder="Titre / légende..."
                        className="w-full rounded-xl border border-pink-200 bg-white px-3 py-1.5 text-xs font-bold text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                      />
                    )}
                    <AutoResizeTextarea
                      minRows={2}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      placeholder={item.kind === 'text' ? 'Contenu de la story...' : 'Note associée...'}
                      className="w-full rounded-xl border border-pink-200 bg-white px-3 py-1.5 text-xs font-medium text-[#3D1828] focus:border-pink-500 focus:outline-none dark:border-pink-900 dark:bg-[#1B0D15] dark:text-pink-50"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-pink-200 px-3 py-1 text-[11px] font-bold text-[#6E2346] dark:border-pink-800 dark:text-pink-200"
                      >
                        <X className="h-3 w-3" /> Annuler
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(item)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white"
                      >
                        <Check className="h-3 w-3" /> Enregistrer
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1 min-w-0">
                    {item.caption && item.kind !== 'text' && (
                      <p className="text-xs font-extrabold text-[#3D1828] dark:text-pink-50 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {item.caption}
                      </p>
                    )}
                    {item.text && (
                      <p className="text-xs font-medium leading-relaxed text-[#4A192C] dark:text-pink-100 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {item.text}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
