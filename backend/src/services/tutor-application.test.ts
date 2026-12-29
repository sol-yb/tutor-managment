import { describe, expect, it } from 'vitest';
import { getMissingTutorTerms, REQUIRED_TUTOR_TERM_TYPES } from './tutor-application.js';

describe('tutor application terms', () => {
  it('requires every current tutor policy to be accepted', () => {
    expect(getMissingTutorTerms([
      { type: 'TERMS_AND_CONDITIONS', accepted: true },
      { type: 'TUTOR_TERMS_AND_REGULATIONS', accepted: false },
      { type: 'CODE_OF_CONDUCT', accepted: true },
    ])).toEqual(['TUTOR_TERMS_AND_REGULATIONS']);
  });

  it('allows submission only when all required policies are accepted', () => {
    expect(getMissingTutorTerms(REQUIRED_TUTOR_TERM_TYPES.map((type) => ({ type, accepted: true })))).toEqual([]);
  });
});
