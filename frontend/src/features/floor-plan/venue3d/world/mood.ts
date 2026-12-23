import * as THREE from 'three';

/** Colours and strengths of the light, shared by everything that is drawn. */

const linear = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k);

/** A level spot in the open gets this much from the big lamp. */
const SUN = linear('#fff4ec', 2.04);
const SKY = linear('#f3e6de', 0.2);
/** What the table of the studio is painted with. */
export const TABLE = linear('#ddd1cc');
const NIGHT_SKY = linear('#a5a2c0', 0.25);
/** What polished things mirror, by day and in the evening: a floor and walls in the light. */
const ROOM = [new THREE.Color(1.32, 1.02, 0.82), new THREE.Color(0.62, 0.46, 0.32)] as const;

export const mood = {
  uSun: { value: SUN },
  /** What comes from above where nothing is, and from below, from the table: by day and in the evening. */
  uSkyDay: { value: SKY },
  uSkyDusk: { value: NIGHT_SKY },
  uTableDay: { value: SUN.clone().add(SKY).multiply(TABLE) },
  uRoom: { value: ROOM[0].clone() },
  uTableDusk: { value: NIGHT_SKY.clone().multiply(TABLE) },
  uLampTint: { value: linear('#ffd6ab') },
  uWindow: { value: linear('#fff4e6') },
  /** Behind a window pane. */
  uPaneDay: { value: linear('#fffaf3', 14) },
  uPaneDusk: { value: linear('#6a78a6', 0.42) },
  /** Lamp shades, by day and in the evening. */
  uShineDay: { value: linear('#fff3df', 1.7) },
  uShineDusk: { value: linear('#ffd796', 5) },
  /** 0 daylight … 1 lamps on. */
  uDusk: { value: 0 },
  /** Each venue has its own; see `loadSurfaces`. */
  uSurfaces: { value: null as THREE.DataArrayTexture | null },
  uToSun: { value: new THREE.Vector3(8, 7, -1).normalize() },
  /** Seconds, for leaves in the wind. */
  uTime: { value: 0 },
};

/** `evening`: 0 daylight … 1 lamps on. */
export function setMood(evening: number) {
  mood.uDusk.value = evening;
  mood.uRoom.value.lerpColors(...ROOM, evening);
}
