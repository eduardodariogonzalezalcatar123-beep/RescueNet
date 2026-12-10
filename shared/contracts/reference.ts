// Contenido de consulta (docs/api/openapi.yaml: /reference/directory, SourceRef; CU-20).
import { z } from 'zod';

export const SourceRef = z.object({ title: z.string().min(1), url: z.url() });
export type SourceRef = z.infer<typeof SourceRef>;

export const DirectoryEntry = z.object({
  name: z.string().min(1),
  number: z.string().min(1),
  notes: z.string().optional(),
});
export type DirectoryEntry = z.infer<typeof DirectoryEntry>;

/** Directorio público: solo consulta, la app no ofrece marcar (RNF-10). */
export const Directory = z.object({
  items: z.array(DirectoryEntry),
  sources: z.array(SourceRef),
});
export type Directory = z.infer<typeof Directory>;
