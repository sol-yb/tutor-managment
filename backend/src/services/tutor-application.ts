export const REQUIRED_TUTOR_TERM_TYPES = [
  'TERMS_AND_CONDITIONS',
  'TUTOR_TERMS_AND_REGULATIONS',
  'CODE_OF_CONDUCT',
] as const;

export function getMissingTutorTerms(documents: Array<{ type: string; accepted: boolean }>) {
  const acceptedTypes = new Set(documents.filter((document) => document.accepted).map((document) => document.type));
  return REQUIRED_TUTOR_TERM_TYPES.filter((type) => !acceptedTypes.has(type));
}
