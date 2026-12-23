import * as THREE from 'three';
import type { LightOrder } from '../../floor-plan/venue3d/world/stage';
import type { TownFile } from './map';
import type { Shot } from './path';
import { CITY_CARE, Town } from './town';

/** Without a map of it a place still has its spot on the table: as wide and as thick as most of them. */
const USUAL = { radius: 600, under: 24 };

/**
 * One end of a flight: the town around a venue on its way into the picture.
 * Its map has to come, then it is built a little in every frame, then its
 * pictures go to the graphics chip, and at last its light is worked out.
 */
export class Quarter {
  town: Town | null = null;
  /** Nobody has a map of it. */
  missing = false;
  /** Where the ground under the venue is in the world. */
  readonly stand = new THREE.Vector3();
  /** How the camera of the venue sees it, as soon as there is a venue. */
  goal: Shot | null = null;
  /** Seconds since it began to grow out of the table; below 0: not yet. */
  age = -1;
  private file: TownFile | null = null;
  private steps: Generator<undefined, Town> | null = null;
  private paint: THREE.Texture[] = [];
  private light: 'no' | 'soon' | 'yes' = 'no';
  private gone = false;

  constructor(file: Promise<TownFile | null>, private scene: THREE.Scene, private fine: boolean) {
    file.then((f) => {
      this.file = f;
      this.missing = !f;
    }, () => (this.missing = true));
  }

  /** Its map is there. */
  get mapped() {
    return !!this.file;
  }
  /** All of it can be shown. */
  get ready() {
    return !!this.town && !this.paint.length && this.light === 'yes';
  }
  /** Nothing more is to be expected. */
  get settled() {
    return this.ready || this.missing || this.gone;
  }
  /** Its light is being worked out just now. */
  get waits() {
    return this.light === 'soon' && !this.gone;
  }
  get radius() {
    return this.town?.map.radius ?? USUAL.radius;
  }
  get under() {
    return this.town?.under ?? USUAL.under;
  }
  /** Where the pin of the venue points at. */
  get tip() {
    return this.stand.clone().setY(this.stand.y + (this.town?.roof ?? 0) + 1.5);
  }
  /** The middle of the disc from the venue. */
  get middle() {
    return this.town?.middle ?? new THREE.Vector3();
  }

  /** Puts the ground under the venue there. */
  place(at: THREE.Vector3) {
    if (this.stand.equals(at)) return;
    this.stand.copy(at);
    this.town?.stand(at);
  }

  /** The next piece of the work on it, for about `ms` milliseconds. */
  build(gl: THREE.WebGLRenderer, ms: number) {
    const { file } = this;
    if (!file || this.gone) return;
    if (!this.town) {
      this.steps ??= Town.build(file, { fine: this.fine });
      for (const began = performance.now(); performance.now() - began < ms;) {
        const { done, value } = this.steps.next();
        if (!done) continue;
        this.town = value;
        value.stand(this.stand);
        value.group.visible = false;
        this.scene.add(value.group);
        this.paint = value.paint;
        break;
      }
      return;
    }
    // One in a frame: each is a few megabytes.
    const next = this.paint.pop();
    if (next) gl.initTexture(next);
  }

  /** What has to be done for its light, once. */
  order(): LightOrder | null {
    const { town } = this;
    if (!town || this.light !== 'no') return null;
    this.light = 'soon';
    return {
      job: (surfaces) => town.job(surfaces), care: CITY_CARE,
      holds: () => !this.gone,
      done: () => {
        town.shine();
        this.light = 'yes';
      },
    };
  }

  dispose() {
    this.gone = true;
    if (!this.town) return;
    this.scene.remove(this.town.group);
    this.town.dispose();
    this.town = null;
  }
}
