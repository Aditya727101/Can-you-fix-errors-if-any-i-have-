import { SafeZoneState } from '../types/protocol';

export interface ZonePhaseSpec {
  phase: number;
  label: string;
  waitSeconds: number;
  shrinkSeconds: number;
  targetRadius: number;
  damagePerSecond: number;
}

// Tuned for exciting 6-9 minute Battle Royale matches
export const ZONE_PHASES: ZonePhaseSpec[] = [
  { phase: 0, label: 'Phase 1', waitSeconds: 45, shrinkSeconds: 45, targetRadius: 270, damagePerSecond: 2 },
  { phase: 1, label: 'Phase 2', waitSeconds: 38, shrinkSeconds: 42, targetRadius: 165, damagePerSecond: 4 },
  { phase: 2, label: 'Phase 3', waitSeconds: 32, shrinkSeconds: 38, targetRadius: 92, damagePerSecond: 8 },
  { phase: 3, label: 'Phase 4', waitSeconds: 26, shrinkSeconds: 32, targetRadius: 42, damagePerSecond: 14 },
  { phase: 4, label: 'Final Circle', waitSeconds: 20, shrinkSeconds: 30, targetRadius: 12, damagePerSecond: 22 },
];

export class SafeZoneController {
  public state: SafeZoneState;
  private startX = 0;
  private startZ = 0;
  private startRadius = 460;
  private phaseElapsed = 0;
  private rng: () => number;

  constructor(seed = Date.now()) {
    let s = seed >>> 0;
    this.rng = () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    const first = ZONE_PHASES[0];
    const nextCenter = this.pickNextCenter(0, 0, 460, first.targetRadius);
    this.state = {
      phase: 0,
      phaseLabel: first.label,
      isShrinking: false,
      timeRemaining: first.waitSeconds,
      currentX: 0,
      currentZ: 0,
      currentRadius: 460,
      targetX: nextCenter.x,
      targetZ: nextCenter.z,
      targetRadius: first.targetRadius,
      damagePerSecond: first.damagePerSecond,
    };
  }

  private pickNextCenter(
    currX: number,
    currZ: number,
    currR: number,
    nextR: number
  ): { x: number; z: number } {
    const maxOffset = Math.max(0, (currR - nextR) * 0.55);
    const angle = this.rng() * Math.PI * 2;
    const dist = Math.sqrt(this.rng()) * maxOffset;
    const x = Math.max(-240, Math.min(240, currX + Math.cos(angle) * dist));
    const z = Math.max(-240, Math.min(240, currZ + Math.sin(angle) * dist));
    return { x, z };
  }

  public update(dt: number): void {
    const spec = ZONE_PHASES[Math.min(this.state.phase, ZONE_PHASES.length - 1)];
    this.phaseElapsed += dt;

    if (!this.state.isShrinking) {
      const rem = spec.waitSeconds - this.phaseElapsed;
      if (rem <= 0) {
        this.state.isShrinking = true;
        this.phaseElapsed = 0;
        this.startX = this.state.currentX;
        this.startZ = this.state.currentZ;
        this.startRadius = this.state.currentRadius;
        this.state.timeRemaining = spec.shrinkSeconds;
      } else {
        this.state.timeRemaining = rem;
      }
    } else {
      const t = Math.min(1, this.phaseElapsed / Math.max(1, spec.shrinkSeconds));
      this.state.currentX = this.startX + (this.state.targetX - this.startX) * t;
      this.state.currentZ = this.startZ + (this.state.targetZ - this.startZ) * t;
      this.state.currentRadius = this.startRadius + (this.state.targetRadius - this.startRadius) * t;
      this.state.timeRemaining = Math.max(0, spec.shrinkSeconds - this.phaseElapsed);

      if (t >= 1) {
        if (this.state.phase < ZONE_PHASES.length - 1) {
          this.state.phase += 1;
          const nextSpec = ZONE_PHASES[this.state.phase];
          const nextCenter = this.pickNextCenter(
            this.state.currentX,
            this.state.currentZ,
            this.state.currentRadius,
            nextSpec.targetRadius
          );
          this.state.phaseLabel = nextSpec.label;
          this.state.isShrinking = false;
          this.phaseElapsed = 0;
          this.state.timeRemaining = nextSpec.waitSeconds;
          this.state.targetX = nextCenter.x;
          this.state.targetZ = nextCenter.z;
          this.state.targetRadius = nextSpec.targetRadius;
          this.state.damagePerSecond = nextSpec.damagePerSecond;
        } else {
          // Final circle remains active and lethal outside
          this.state.isShrinking = false;
          this.state.timeRemaining = 0;
        }
      }
    }
  }

  public isOutsideZone(x: number, z: number): boolean {
    const dist = Math.hypot(x - this.state.currentX, z - this.state.currentZ);
    return dist > this.state.currentRadius;
  }
}
