/**
 * The ASSIST MODE switches: the well-known pokes, for an easier game. All off by default, so the port behaves like the
 * original (and the reference tests see no difference).
 */
export const assist = {
  /** POKE 59375,0: the DEC A at $E7EF goes, so dying costs no life */
  lives: false,
  /** POKE 38042,33: the countdown at $949A is not stored, so gem power never runs out once a gem is picked up */
  gems: false,
  /** POKE 45018,201: $AFDA returns at once, so no creatures fly into the rooms (the guardians stay) */
  noEnemies: false,
};
