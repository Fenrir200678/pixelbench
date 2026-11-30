// The mask helper in Inpaint: SAM3 finds objects by text, BiRefNet separates the subject from the background.
// Both give a binary mask at the image size, which replaces, extends or cuts the painted mask.
export type MaskMode = 'replace' | 'add' | 'subtract'
// subject: BiRefNet's foreground. background: the same, inverted. terms: SAM3 text terms such as "face".
export type MaskTarget = { kind: 'subject' } | { kind: 'background' } | { kind: 'terms'; terms: string }

// Quick choices. SAM3 knows concepts, not "the main subject", so subject and background run through BiRefNet.
export const maskPresets = [
  { id: 'subject', label: 'Motiv', target: { kind: 'subject' } },
  { id: 'background', label: 'Hintergrund', target: { kind: 'background' } },
  { id: 'person', label: 'Personen', target: { kind: 'terms', terms: 'person' } },
  { id: 'face', label: 'Gesichter', target: { kind: 'terms', terms: 'face' } },
  { id: 'hair', label: 'Haare', target: { kind: 'terms', terms: 'hair' } },
  { id: 'clothing', label: 'Kleidung', target: { kind: 'terms', terms: 'clothing' } },
  { id: 'sky', label: 'Himmel', target: { kind: 'terms', terms: 'sky' } }
] as const satisfies readonly { id: string; label: string; target: MaskTarget }[]

export const growRange = [0, 64] as const
