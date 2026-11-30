/** Render depths, back to front. */
export const DEPTH = {
  sky: 0,
  hills: 1,
  props: 2,
  afterimage: 4,
  fighter: 5,
  /** Ground and grass sit in front of the fighters, so feet sink into the grass. */
  foreground: 8,
  /** Blood that has landed. */
  stains: 9,
  /** Blood and sparks in the air. */
  particles: 10,
  /** The crescent a blade leaves: over everything, like light. */
  slash: 11,
} as const;
