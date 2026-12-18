import { z } from 'zod';

/** All annotation geometry is in ORIGINAL image pixel coordinates. */
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const num = z.number().finite();
const id = z.string().min(1).max(64);

export const RectAnnotationSchema = z.object({
  id,
  type: z.enum(['rect', 'ellipse']),
  x: num,
  y: num,
  width: num.nonnegative(),
  height: num.nonnegative(),
  stroke: color,
  strokeWidth: num.positive().max(200),
  fill: color.nullable(),
});

export const LineAnnotationSchema = z.object({
  id,
  type: z.enum(['line', 'arrow']),
  x1: num,
  y1: num,
  x2: num,
  y2: num,
  stroke: color,
  strokeWidth: num.positive().max(200),
});

export const TextAnnotationSchema = z.object({
  id,
  type: z.literal('text'),
  x: num,
  y: num,
  text: z.string().max(2000),
  fontSize: num.positive().max(1000),
  color,
  bold: z.boolean(),
});

export const BlurAnnotationSchema = z.object({
  id,
  type: z.literal('blur'),
  x: num,
  y: num,
  width: num.nonnegative(),
  height: num.nonnegative(),
  mode: z.enum(['blur', 'pixelate']),
  /** Blur: gaussian sigma in image px. Pixelate: block size in image px. */
  strength: num.positive().max(200),
});

export const AnnotationSchema = z.discriminatedUnion('type', [
  RectAnnotationSchema.extend({ type: z.literal('rect') }),
  RectAnnotationSchema.extend({ type: z.literal('ellipse') }),
  LineAnnotationSchema.extend({ type: z.literal('line') }),
  LineAnnotationSchema.extend({ type: z.literal('arrow') }),
  TextAnnotationSchema,
  BlurAnnotationSchema,
]);

export const CropSchema = z.object({
  x: num.nonnegative(),
  y: num.nonnegative(),
  width: num.positive(),
  height: num.positive(),
});

export const ImageEditSchema = z.object({
  crop: CropSchema.nullable(),
  annotations: z.array(AnnotationSchema).max(500),
});

export type Annotation = z.infer<typeof AnnotationSchema>;
export type AnnotationType = Annotation['type'];
export type RectAnnotation = Extract<Annotation, { type: 'rect' | 'ellipse' }>;
export type LineAnnotation = Extract<Annotation, { type: 'line' | 'arrow' }>;
export type TextAnnotation = Extract<Annotation, { type: 'text' }>;
export type BlurAnnotation = Extract<Annotation, { type: 'blur' }>;
export type Crop = z.infer<typeof CropSchema>;
export type ImageEdit = z.infer<typeof ImageEditSchema>;

export const EMPTY_EDIT: ImageEdit = Object.freeze({ crop: null, annotations: [] }) as ImageEdit;

// ---------------------------------------------------------------------------
// Documents

export const DocumentSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  revision: z.number().int(),
  updatedAt: z.string(),
  excerpt: z.string(),
});
export type DocumentSummary = z.infer<typeof DocumentSummarySchema>;

export const DocumentDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  titleIsCustom: z.boolean(),
  markdown: z.string(),
  revision: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentDetail = z.infer<typeof DocumentDetailSchema>;

export const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024;

export const SaveDocumentSchema = z.object({
  markdown: z.string().max(MAX_MARKDOWN_BYTES),
  baseRevision: z.number().int().nonnegative(),
});
export type SaveDocumentRequest = z.infer<typeof SaveDocumentSchema>;

export const RenameDocumentSchema = z.object({ title: z.string().trim().min(1).max(200) });

export const CreateDocumentSchema = z.object({
  title: z.string().trim().max(200).optional(),
  markdown: z.string().max(MAX_MARKDOWN_BYTES).optional(),
});

// ---------------------------------------------------------------------------
// Images

export const ImageRecordSchema = z.object({
  id: z.string(),
  /** Document the placement was created in (copies get their own placement). */
  documentId: z.string().nullable(),
  assetUrl: z.string(),
  mime: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  edit: ImageEditSchema,
  editRev: z.number().int().nonnegative(),
});
export type ImageRecord = z.infer<typeof ImageRecordSchema>;

/** Where a saved image state came from. */
export const ImageHistorySourceSchema = z.enum([
  'upload',
  'copy',
  'edit',
  'version-restore',
  'backfill',
]);
export type ImageHistorySource = z.infer<typeof ImageHistorySourceSchema>;

/** One saved state of an image placement (`GET /api/images/:id/history`). */
export const ImageHistoryEntrySchema = z.object({
  editRev: z.number().int().nonnegative(),
  edit: ImageEditSchema,
  /** Human summary of the change from the previous saved state. */
  changes: z.array(z.string()),
  source: ImageHistorySourceSchema,
  createdAt: z.string(),
});
export type ImageHistoryEntry = z.infer<typeof ImageHistoryEntrySchema>;

export const SaveImageEditSchema = z.object({
  edit: ImageEditSchema,
  baseEditRev: z.number().int().nonnegative(),
});

// ---------------------------------------------------------------------------
// Export jobs

export const ExportStatusSchema = z.enum(['queued', 'running', 'done', 'failed']);
export type ExportStatus = z.infer<typeof ExportStatusSchema>;

export const ExportJobSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  documentTitle: z.string(),
  revision: z.number().int(),
  status: ExportStatusSchema,
  progress: z.number().min(0).max(1),
  error: z.string().nullable(),
  fromCache: z.boolean(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  queuePosition: z.number().int().nullable(),
});
export type ExportJob = z.infer<typeof ExportJobSchema>;

// ---------------------------------------------------------------------------
// Versions

export const VersionReasonSchema = z.enum([
  'auto',
  'manual',
  'image-edit',
  'before-restore',
  'restore',
  'conflict',
  'import',
]);
export type VersionReason = z.infer<typeof VersionReasonSchema>;

export const VersionSummarySchema = z.object({
  wordsAdded: z.number().int(),
  wordsRemoved: z.number().int(),
  imagesAdded: z.number().int(),
  imagesRemoved: z.number().int(),
  imagesEdited: z.number().int(),
  /** Images whose edit changed since the previous version (for preview highlighting). */
  changedImageIds: z.array(z.string()),
});
export type VersionChangeSummary = z.infer<typeof VersionSummarySchema>;

export const VersionSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  createdAt: z.string(),
  label: z.string().nullable(),
  reason: VersionReasonSchema,
  title: z.string(),
  wordCount: z.number().int(),
  imageCount: z.number().int(),
  summary: VersionSummarySchema,
});
export type Version = z.infer<typeof VersionSchema>;

export const CreateVersionSchema = z.object({
  label: z.string().trim().max(120).optional(),
  /**
   * Snapshot this markdown instead of the stored document (used to keep the
   * losing side of an editing conflict). Image edits are taken as they are now.
   */
  markdown: z.string().max(MAX_MARKDOWN_BYTES).optional(),
});
