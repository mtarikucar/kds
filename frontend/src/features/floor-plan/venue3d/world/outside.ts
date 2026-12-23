import * as THREE from 'three';
import type { Figure } from '../life';
import { Street, planStreet, type Site, type StreetPlan } from './street';
import { Fleet, Traffic } from './traffic';

/**
 * The street with everything on it. It is an extra: built and lit on the quiet
 * while the venue is already there, it slides out from underneath the rooms,
 * lets trees and lamps come up and then people and cars pass by. It goes the
 * same way back when the device has no time to spare for it any more.
 */

const { cos, exp, max, min, sin } = Math;
const clip = (k: number) => min(1, max(0, k));
const smooth = (k: number) => clip(k) ** 2 * (3 - 2 * clip(k));

/** Seconds from the start: the ground lies there, somebody passes by, everything is as it stays. */
const LAID = 1.1;
const PASSERS = 1.8;
const THERE = 2.6;
/** It goes this many times as fast as it came. */
const HURRY = 4;
/** The plate is this flat at first: no thicker than what the rooms stand on. */
const FLAT = 0.44;
/** That much smaller than the building, metres on each side. */
const INSET = 0.1;

/** A little too tall at first, then it settles. */
const rise = (t: number) => (t <= 0 ? 0 : 1 - exp(-7 * t) * (cos(10 * t) + 0.7 * sin(10 * t)));

export class Outside {
  readonly group = new THREE.Group();
  /** May it be seen? It comes and goes accordingly. */
  wanted = true;
  /** Seconds since it began to come. */
  private t = 0;

  private constructor(readonly site: Site, readonly plan: StreetPlan, readonly street: Street, readonly fleet: Fleet, readonly traffic: Traffic) {
    this.group.add(street.group, traffic.group);
    traffic.here = 0;
    this.pose();
  }

  /** Everything takes a moment to build: one piece each time somebody asks, so that no frame waits for long, and at last all of it. */
  static *build(site: Site): Generator<undefined, Outside> {
    const plan = yield* planStreet(site);
    yield;
    const street = new Street(plan);
    yield;
    const fleet = yield* Fleet.make();
    yield;
    const traffic = new Traffic(plan, fleet);
    // Nobody waits for the first car.
    traffic.warm(25);
    return new Outside(site, plan, street, fleet, traffic);
  }

  /** Nothing of it is in sight. */
  get gone() {
    return this.t === 0;
  }
  /** Everything stands where it belongs. */
  get there() {
    return this.t === THERE;
  }
  /** How much of the ground lies there, 0..1. */
  get laid() {
    return smooth(this.t / LAID);
  }

  /** How far the last things have come, passers-by and the halos of the lamps, 0..1. */
  get lively() {
    return smooth((this.t - PASSERS) / (THERE - PASSERS));
  }

  /** Is this place of the plan on the pavement in front of the building? */
  covers(x: number, z: number) {
    const { foot } = this.site;
    return x < foot.x0 || x > foot.x1 || z < foot.z0 || z > foot.z1;
  }

  /** One step in time; true while it comes or goes. `alive`: people and cars pass by, otherwise all of it is there or gone at once. */
  step(dt: number, alive: boolean): boolean {
    const to = this.wanted ? THERE : 0;
    const was = this.t;
    this.t = !alive ? to : to > was ? min(to, was + dt) : max(to, was - dt * HURRY);
    const passers = alive ? this.lively : 0;
    this.traffic.group.visible = passers > 0;
    this.traffic.here = passers;
    if (passers) this.traffic.update(min(dt, 0.1));
    if (this.t !== was) this.pose();
    return this.t !== was;
  }

  /** Who passes by just now. */
  get passers(): readonly Figure[] {
    return this.traffic.here ? this.traffic.figures : [];
  }

  private pose() {
    const { t, laid, group, street, site: { foot }, plan: { edge, delays } } = this;
    group.visible = !this.gone;
    // It hides in what the rooms stand on.
    const put = (axis: 'x' | 'z', a0: number, a1: number, b0: number, b1: number) => {
      const least = (a1 - a0 - 2 * INSET) / (b1 - b0);
      const k = least + (1 - least) * laid;
      group.scale[axis] = k;
      group.position[axis] = (a0 + INSET - b0 * least) * (1 - laid);
    };
    put('x', foot.x0, foot.x1, edge.x0, edge.x1);
    put('z', foot.z0, foot.z1, edge.z0, edge.z1);
    group.scale.y = FLAT + (1 - FLAT) * laid;
    street.stands = laid;
    const grown = t - LAID * 0.8;
    street.bare = 1 - smooth(grown / 1.1);
    const { value: open } = street.material.uniforms.uOpen;
    delays.forEach((late, n) => (open[n] = n && !this.there ? rise(grown - late) : 1));
  }

  dispose() {
    this.group.removeFromParent();
    this.street.dispose();
    this.fleet.dispose();
  }
}
